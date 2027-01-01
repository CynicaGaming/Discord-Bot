import { GatewayIntentBits, type GuildMember, type Message, type MessageMentionOptions, type PermissionsString } from 'discord.js';
import { notice } from '../../core/embed.ts';
import { emojiOf } from '../../core/emoji.ts';
import { fill } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import { logFailure } from '../../core/log.ts';
import { hasWords, lacking, placeOf } from '../../core/messages.ts';
import { defineModule, type Context } from '../../core/module.ts';
import type { Store } from '../../core/store.ts';
import { settings, type Response } from './settings.ts';

type Desk = Context<typeof settings>;
const NEEDED: PermissionsString[] = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory', 'AddReactions'];

function build(store: Store, member: GuildMember, { text, embed }: Response) {
  const filled = fill(text, { user: `<@${member.id}>`, username: member.displayName, server: member.guild.name, count: member.guild.memberCount.toLocaleString('en-US') });
  // Nobody else is ever notified, or members could make the bot do it.
  const allowedMentions: MessageMentionOptions = { users: text.includes('{user}') ? [member.id] : [], repliedUser: false };
  return { ...(embed ? notice(store, member.guild.id, filled) : { content: filled }), allowedMentions };
}

/** When each response may be used again in a channel. Forgotten at a restart, which only means one early use. */
const ready = new Map<string, number>();

export async function respond({ settings, store }: Desk, message: Message, now = Date.now()) {
  const { member, guild, author, channel } = message;
  if (!guild || !member || author.bot || message.webhookId || message.system || !message.content) return;
  const place = placeOf(channel);
  if (settings.ignoredChannels.includes(place) || settings.ignoredRoles.some((id) => member.roles.cache.has(id))) return;
  const response = settings.responses.find((r) => r.enabled && (!r.channels.length || r.channels.includes(place)) && hasWords(message.content, r.words, r.match as 'anywhere'));
  if (!response) return;
  const key = `${channel.id} ${response.id}`;
  // Auto Mod is about to delete a message that it blocks.
  if (now < (ready.get(key) ?? 0) || store.refusal(member, place, message.content)) return;
  ready.set(key, now + response.cooldown * 1000);

  const failed = (error: any) => {
    // The message was deleted in the meantime.
    if (error?.code !== 10008) logFailure(store, guild, 'responder', error, { channelId: channel.id });
  };
  const emoji = response.emoji && emojiOf(guild, response.emoji);
  if (emoji) await message.react(emoji).catch(failed);
  if (!response.text || !channel.isSendable()) return;
  const answer = build(store, member, response);
  await (response.quote ? message.reply({ ...answer, failIfNotExists: false }) : channel.send(answer)).catch(failed);
}

export default defineModule({
  id: 'responder',
  name: 'Auto Responder',
  description: 'Responds when a message contains certain words.',
  look: {
    hue: 235,
    icon: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z', 'M13 6l-3 4h4l-3 4'],
    sample: { content: 'The server address is **play.example.com**.' },
  },
  intents: [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  permissions: NEEDED,
  settings,
  noTest: true,
  check({ responses }) {
    responses.forEach((r, i) => {
      if (!r.text && !r.emoji) throw new FormError(`Response ${i + 1}: Enter a message, or select a reaction.`);
    });
  },
  events: { messageCreate: (desk, message) => respond(desk, message) },
  async tick() {
    const now = Date.now();
    for (const [key, at] of ready) if (at <= now) ready.delete(key);
  },
  saved: async ({ enabled }, guild) => (enabled ? lacking(guild, NEEDED) : undefined),
  async messages({ settings, store }, member, focus = 0) {
    const response = settings.responses[focus] ?? settings.responses[0];
    if (!response) return [];
    const said = response.words.split('\n')[0].replaceAll('*', '').trim();
    return [
      ...(response.text ? [{ label: 'Response', channel: '', message: build(store, member, response) }] : []),
      ...(response.emoji ? [{ label: 'Reaction', channel: '', message: { content: said }, as: member, reactions: [response.emoji] }] : []),
    ];
  },
});
