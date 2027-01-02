import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, type EmbedBuilder, type Guild, type MessageCreateOptions, type MessageMentionOptions, type TextChannel } from 'discord.js';
import { buildMessage } from '../../core/embed.ts';
import { isLink } from '../../core/fill.ts';
import type { Store } from '../../core/store.ts';
import { DAY } from '../../core/time.ts';
import type { Event, Position, SignUp } from './data.ts';
import { repeatOf, type EventSettings } from './settings.ts';

export interface Desk {
  settings: EventSettings;
  store: Store;
  guild: Guild;
}

/** Who has which place. Those over the limit wait, in the order they signed up. */
export interface Lineup {
  spots: (Position & { going: string[]; waiting: string[] })[];
  maybe: string[];
  no: string[];
}
export function lineupOf(e: Pick<Event, 'positions' | 'limited'>, signUps: SignUp[]): Lineup {
  const of = (answer: string) => signUps.filter((s) => s.answer === answer);
  const isIn = new Set<string>();
  const taken = new Map<string, number>();
  for (const { user_id, position } of of('yes')) {
    const used = taken.get(position) ?? 0;
    const own = e.positions.find((p) => p.name === position)?.limit;
    if ((own && used >= own) || (e.limited && isIn.size >= e.limited)) continue;
    taken.set(position, used + 1);
    isIn.add(user_id);
  }
  const spots = e.positions.length ? e.positions : [{ name: 'Going', limit: e.limited }];
  return {
    spots: spots.map((spot) => {
      const ids = of('yes').filter((s) => !e.positions.length || s.position === spot.name).map((s) => s.user_id);
      return { ...spot, going: ids.filter((id) => isIn.has(id)), waiting: ids.filter((id) => !isIn.has(id)) };
    }),
    maybe: of('maybe').map((s) => s.user_id),
    no: of('no').map((s) => s.user_id),
  };
}
export const goingTo = ({ spots }: Lineup) => spots.flatMap((s) => s.going);

const stamp = (at: number, style: string) => `<t:${Math.floor(at / 1000)}:${style}>`;
/** From when to when, in each reader's own time zone. */
export const timeOf = ({ starts_at, ends_at }: Pick<Event, 'starts_at' | 'ends_at'>) => `${stamp(starts_at, 'F')} to ${stamp(ends_at, ends_at - starts_at < DAY ? 't' : 'F')}\n${stamp(starts_at, 'R')}`;

const button = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`events:${id}`).setLabel(label).setStyle(style);

/** As many mentions as fit in `room`. */
function listed(ids: string[], room: number) {
  const fits = ids.slice(0, Math.max(1, Math.floor((room - 20) / 23)));
  return `${fits.map((id) => `<@${id}>`).join(' ')}${ids.length > fits.length ? ` and ${ids.length - fits.length} more` : ''}`;
}

/** An event as it is posted, and as it looks later on. */
export function announcement({ settings, store, guild }: Desk, e: Event, lineup: Lineup) {
  const { content, embeds = [] } = buildMessage({ settings, store }, guild.id, 'post', {
    event: e.name, description: e.description, location: e.location, time: stamp(e.starts_at, 'F'), host: `<@${e.host_id}>`, server: guild.name,
  });
  const isOpen = e.status === 'open';
  const room = Math.min(1000, Math.floor(3000 / (lineup.spots.length + 2)));
  const waiting = lineup.spots.flatMap((s) => s.waiting);
  const total = goingTo(lineup).length;
  const list = (name: string, ids: string[], limit = 0) => ({ name: `${name} (${ids.length}${limit ? `/${limit}` : ''})`, value: ids.length ? listed(ids, room) : '-' });
  const more = [
    ...(isOpen ? [] : [{ name: 'Status', value: e.status === 'cancelled' ? 'Cancelled' : 'Ended' }]),
    { name: 'Time', value: timeOf(e) },
    ...(e.location ? [{ name: 'Location', value: e.location }] : []),
    ...(isOpen && e.repeats !== 'never' ? [{ name: 'Repeats', value: repeatOf(e.repeats) }] : []),
    ...(e.positions.length && e.limited ? [{ name: 'Signed Up', value: `${total}/${e.limited}` }] : []),
    ...lineup.spots.map((s) => ({ ...list(s.name, s.going, s.limit), ...(e.positions.length && { inline: true }) })),
    ...(waiting.length ? [list('Waitlist', waiting)] : []),
    ...(lineup.maybe.length ? [list('Maybe', lineup.maybe)] : []),
    ...(lineup.no.length ? [list("Can't Go", lineup.no)] : []),
  ];
  const embed = embeds[0] as EmbedBuilder | undefined;
  embed?.addFields(more);
  if (isLink(e.image)) embed?.setImage(e.image);
  const text = [content?.trim(), ...(embed ? [] : [more.map(({ name, value }) => `**${name}**\n${value}`).join('\n'), isLink(e.image) && e.image])].filter(Boolean).join('\n\n');
  const menu = new StringSelectMenuBuilder().setCustomId(`events:as:${e.number}`).setPlaceholder('Sign Up As').addOptions(e.positions.map((p, i) => ({ label: p.name, value: String(i) })));
  const others = [button(`maybe:${e.number}`, 'Maybe'), button(`no:${e.number}`, "Can't Go")];
  return {
    content: [settings.notify.map((id) => `<@&${id}>`).join(' '), text].filter(Boolean).join('\n').slice(0, 2000), embeds,
    components: !isOpen ? [] : e.positions.length
      ? [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(others)]
      : [new ActionRowBuilder<ButtonBuilder>().addComponents(button(`yes:${e.number}`, 'Going', ButtonStyle.Success), ...others)],
    allowedMentions: { roles: [...settings.notify] } as MessageMentionOptions,
  };
}

/** How many people one message mentions. Discord notifies up to 100. */
const AT_ONCE = 50;
/** A message that notifies these people, and more messages if they don't fit in one. */
export function calling(ids: string[], message: Pick<MessageCreateOptions, 'content' | 'embeds'>) {
  return Array.from({ length: Math.ceil(ids.length / AT_ONCE) }, (_, i) => {
    const these = ids.slice(i * AT_ONCE, (i + 1) * AT_ONCE);
    const who = these.map((id) => `<@${id}>`).join(' ');
    return { ...(i ? {} : message), content: [who, !i && message.content].filter(Boolean).join('\n').slice(0, 2000), allowedMentions: { users: these } };
  });
}
export const reminder = ({ settings, store, guild }: Desk, e: Pick<Event, 'name' | 'location' | 'starts_at'>) =>
  buildMessage({ settings, store }, guild.id, 'reminder', { event: e.name, location: e.location, time: stamp(e.starts_at, 'R'), server: guild.name });

export const textChannel = (guild: Guild, id: string) => {
  const channel = guild.channels.cache.get(id);
  return channel?.isTextBased() ? (channel as TextChannel) : undefined;
};
