import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, type EmbedBuilder, type Guild, type TextChannel } from 'discord.js';
import { buildMessage } from '../../core/embed.ts';
import type { Store } from '../../core/store.ts';
import type { Poll, Tally } from './data.ts';
import type { PollSettings } from './settings.ts';

export interface Desk {
  settings: PollSettings;
  store: Store;
  guild: Guild;
}
export type Shown = Pick<Poll, 'number' | 'question' | 'description' | 'choices' | 'multiple' | 'anonymous' | 'hidden' | 'allowedRoles' | 'ignoredRoles' | 'host_id' | 'status' | 'ends_at'>;

export const row = (...parts: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(parts);
export const button = (id: string, label: string) => new ButtonBuilder().setCustomId(`polls:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary);
export const counted = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'vote' : 'votes'}`;
/** Whether members can see the results now. */
export const isShown = ({ hidden, status }: Pick<Poll, 'hidden' | 'status'>) => !hidden || status === 'done';

/** Of those who voted, so with several choices each these add up to more than 1. */
export const shareOf = ({ voters, counts }: Tally, i: number) => (voters ? counts[i] / voters : 0);
const bar = (share: number) => '▰'.repeat(Math.round(share * 10)).padEnd(10, '▱');
const percent = (share: number) => `${Math.round(share * 100)}%`;

/** A choice in the menu, where an emoji needs a place of its own. */
function option(text: string, i: number) {
  const [start, emoji] = /^(<a?:\w+:\d+>|\p{RGI_Emoji})\s*(?=\S)/v.exec(text) ?? ['', ''];
  return { label: text.slice(start.length), value: String(i), ...(emoji && { emoji }) };
}

/** A poll as it is posted, and as it looks later on. */
export function announcement({ settings, store, guild }: Desk, p: Shown, tally: Tally) {
  const { content, embeds = [] } = buildMessage({ settings, store }, guild.id, 'post', {
    question: p.question, description: p.description, votes: tally.voters.toLocaleString('en-US'), server: guild.name, host: `<@${p.host_id}>`,
    ends: p.ends_at ? `<t:${Math.floor(p.ends_at / 1000)}:R>` : p.status === 'open' ? 'When an administrator ends it' : 'Ended',
  });
  const isOpen = p.status === 'open';
  const isSeen = isShown(p);
  const best = Math.max(...tally.counts);
  const roles = (ids: string[]) => ids.map((id) => `<@&${id}>`).join(' ').slice(0, 1024);
  const more = [
    ...p.choices.map((name, i) => {
      const share = shareOf(tally, i);
      return { name: `${name}${!isOpen && best && tally.counts[i] === best ? ' 🏆' : ''}`, value: isSeen ? `${bar(share)} ${percent(share)} (${counted(tally.counts[i])})` : bar(0) };
    }),
    ...(isSeen ? [] : [{ name: 'Results', value: 'Shown when the poll ends' }]),
    ...(isOpen && p.allowedRoles.length ? [{ name: 'Allowed Roles', value: roles(p.allowedRoles) }] : []),
    ...(isOpen && p.ignoredRoles.length ? [{ name: 'Ignored Roles', value: roles(p.ignoredRoles) }] : []),
  ];
  const embed = embeds[0] as EmbedBuilder | undefined;
  // Without a description there would be a gap at the top.
  embed?.setDescription(embed.data.description?.trim() || '\u200b').addFields(more);
  const text = [content?.trim(), ...(embed ? [] : [more.map(({ name, value }) => `**${name}**\n${value}`).join('\n')])].filter(Boolean).join('\n\n');
  const menu = new StringSelectMenuBuilder().setCustomId(`polls:vote:${p.number}`).setMaxValues(p.multiple ? p.choices.length : 1).addOptions(p.choices.map(option))
    // Said before anyone votes, however the message is worded.
    .setPlaceholder(`${p.multiple ? 'Select One or More' : 'Select One'} (${p.anonymous ? 'Anonymous' : 'Votes Are Public'})`);
  return {
    content: [settings.notify.map((id) => `<@&${id}>`).join(' '), text].filter(Boolean).join('\n').slice(0, 2000), embeds,
    components: [
      ...(isOpen ? [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)] : []),
      ...(isSeen && !p.anonymous ? [row(button(`voters:${p.number}`, 'View Votes'))] : []),
    ],
    allowedMentions: { roles: [...settings.notify] },
  };
}

export function resultOf({ choices }: Pick<Poll, 'choices'>, tally: Tally) {
  const best = Math.max(...tally.counts);
  if (!best) return 'Nobody voted.';
  const first = choices.filter((_, i) => tally.counts[i] === best).map((name) => `**${name}**`);
  const much = `${counted(best)} (${percent(best / tally.voters)})`;
  return first.length === 1 ? `${first[0]} won with ${much}.` : `It's a tie between ${first.slice(0, -1).join(', ')} and ${first.at(-1)}, with ${much} each.`;
}
export const results = ({ settings, store, guild }: Desk, p: Pick<Poll, 'question' | 'choices'>, tally: Tally) => ({
  ...buildMessage({ settings, store }, guild.id, 'result', { question: p.question, result: resultOf(p, tally), votes: tally.voters.toLocaleString('en-US'), server: guild.name }),
  allowedMentions: { parse: [] },
});

export const textChannel = (guild: Guild, id: string) => {
  const channel = guild.channels.cache.get(id);
  return channel?.isTextBased() ? (channel as TextChannel) : undefined;
};
/** For something that may already have been deleted. */
export const unlessGone = (error: any) => {
  if (error?.code !== 10008 && error?.code !== 10003) throw error;
};
