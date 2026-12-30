import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
  type ButtonInteraction, type ChatInputCommandInteraction, type Client, type Guild, type GuildMember,
} from 'discord.js';
import { defaultColor } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import { denied, FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { fetchAvatar } from '../../core/image.ts';
import { log, logFailure, named } from '../../core/log.ts';
import { erase } from '../../core/messages.ts';
import type { Context } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import type { Store } from '../../core/store.ts';
import { HOUR } from '../../core/time.ts';
import { inTurn } from '../../core/turns.ts';
import { drawParty } from './card.ts';
import { parties, type Party } from './data.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;
type Shown = Pick<Party, 'id' | 'name' | 'size' | 'members'>;

const GONE = "This party is no longer open.";

function requireMay({ settings }: Desk, member: GuildMember) {
  if (!isAllowed(settings, member)) throw denied('start or join parties');
}

/** A party as it is posted. Once it's full, there is nothing left to press. */
export async function build({ store }: Desk, guild: Guild, party: Shown) {
  const members = await Promise.all(party.members.map(async (id) => {
    const member = await guild.members.fetch(id).catch(() => null);
    return { name: member?.displayName ?? 'Left the Server', avatar: member && (await fetchAvatar(member.user)) };
  }));
  const png = await drawParty({ name: party.name, size: party.size, accent: defaultColor(store, guild.id), members });
  // For people who can't see the picture.
  const description = `Looking for Group: ${party.name}. ${members.length} of ${party.size}: ${members.map((m) => m.name).join(', ')}`.slice(0, 1000);
  const button = (action: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(`lfg:${action}:${party.id}`).setLabel(label).setStyle(style);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button('join', 'Join Party', ButtonStyle.Success), button('leave', 'Leave Party', ButtonStyle.Secondary));
  return { files: [new AttachmentBuilder(png, { name: 'party.png', description })], components: members.length < party.size ? [row] : [] };
}

export const readyMessage = ({ settings }: Desk, guild: Guild, { name, size, members }: Shown) => ({
  content: fill(settings.readyMessage, { members: members.map((id) => `<@${id}>`).join(' '), party: name, size: String(size), server: guild.name }),
  allowedMentions: { users: members },
});

export async function start(desk: Desk, interaction: ChatInputCommandInteraction<'cached'>) {
  const { settings, store } = desk;
  const { guild, member, options } = interaction;
  requireMay(desk, member);
  const typed = options.getString('name', true);
  // A picture can't show mentions or a server's own emoji.
  const name = named(guild, typed).replace(/<a?(:\w+:)\d+>/g, '$1').trim();
  if (!name) throw new FormError('Enter a name for your party.', 'Check Your Entry');
  const channelId = settings.channel ?? interaction.channelId;
  const refused = store.refusal(member, channelId, typed);
  if (refused) throw new FormError(refused, 'Blocked by Auto Mod');
  const channel = channelId === interaction.channelId ? null : guild.channels.cache.get(channelId);
  if (channel !== null && !channel?.isSendable()) throw new FormError('The party channel was deleted. Contact an administrator.', 'Channel Missing');

  await interaction.deferReply(channel ? { flags: MessageFlags.Ephemeral } : {});
  const data = parties(store);
  const party = data.add(guild.id, name, options.getInteger('size', true), member.id);
  try {
    const message = await build(desk, guild, party);
    const sent = await (channel ? channel.send(message) : interaction.editReply(message));
    data.posted(party.id, channelId, sent.id);
    log(store, guild, 'lfg', { title: 'Party Started', action: `${name}, ${party.size} members`, who: member, channelId });
    if (channel) await interaction.editReply(success('Party Posted', `[View your party](${sent.url})`));
  } catch (error) {
    data.drop(party.id);
    logFailure(store, guild, 'lfg', error, { channelId });
    throw new FormError("Discord didn't accept the post. Contact an administrator.", 'Party Not Posted');
  }
}

export async function press(desk: Desk, interaction: ButtonInteraction<'cached'>, action: string, id: number) {
  const { store } = desk;
  const { guild, member } = interaction;
  const data = parties(store);
  if (action === 'join') requireMay(desk, member);
  // Nothing may be awaited until the change is saved, or two people could take the same place.
  const party = data.get(guild.id, id);
  if (!party) throw new FormError(GONE, 'Party Closed');
  const isIn = party.members.includes(member.id);
  if (action === 'join' ? isIn : !isIn) throw new FormError(isIn ? "You're already in this party." : "You aren't in this party.", isIn ? 'Already Joined' : 'Not in This Party');
  party.members = isIn ? party.members.filter((m) => m !== member.id) : [...party.members, member.id];
  const isReady = party.members.length >= party.size;
  if (isReady || !party.members.length) data.drop(id);
  else data.fill(id, party.members);

  const known = interaction.deferUpdate();
  known.catch(() => {});
  // One at a time, so that an older picture never replaces a newer one.
  await inTurn(`lfg ${id}`, async () => {
    await known;
    if (!party.members.length) {
      await erase(guild, interaction.channelId, [interaction.message.id]);
      await interaction.followUp({ ...success('Party Closed', 'The party was closed because no members are left.'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (isReady) {
      await interaction.followUp(readyMessage(desk, guild, party));
      log(store, guild, 'lfg', { title: 'Party Ready', action: `${party.name}, ${party.size} members`, who: member, channelId: interaction.channelId });
    }
    const now = isReady ? party : data.get(guild.id, id);
    if (now) await interaction.editReply({ ...(await build(desk, guild, now)), attachments: [] });
  });
}

/** Deletes parties that didn't fill up in time. Also while the module is off, or its last ones would stay forever. */
export async function closeOld(client: Client<true>, store: Store, hoursIn: (guildId: string) => number, now = Date.now()) {
  const data = parties(store);
  for (const { id, guild_id, channel_id, message_id, created_at } of data.all()) {
    const guild = client.guilds.cache.get(guild_id);
    // An outage hides the server for a while.
    if (!guild?.available || now - created_at < hoursIn(guild_id) * HOUR) continue;
    data.drop(id);
    if (channel_id && message_id) await erase(guild, channel_id, [message_id], { now }).catch((error) => logFailure(store, guild, 'lfg', error, { channelId: channel_id }));
  }
}
