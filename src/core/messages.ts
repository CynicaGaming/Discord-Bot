// What Auto Purge and Auto Mod share: recognizing messages and removing them.
import type { Channel, Guild, Message, PermissionsString } from 'discord.js';
import { spaced } from './form.ts';
import type { Fields, Values } from './module.ts';

/** Kinds of messages that can be told apart one at a time. */
export const kinds = [
  { value: 'words', label: 'Contains Words' },
  { value: 'links', label: 'Contains a Link' },
  { value: 'invites', label: 'Contains a Server Invite' },
  { value: 'files', label: 'Has an Attachment' },
  { value: 'caps', label: 'Mostly Capital Letters' },
  { value: 'emoji', label: 'Too Many Emoji' },
  { value: 'mentions', label: 'Too Many Mentions' },
  { value: 'lines', label: 'Too Many Lines' },
  { value: 'length', label: 'Too Long' },
];

export const byBot = { value: 'bots', label: 'Sent by a Bot' };

/** Written on the website by someone who answers a ticket. A webhook of this bot posts it, with their name. */
export const isReply = (message: Message) => !!message.webhookId && message.webhookId !== message.client?.user.id && !!message.applicationId && message.applicationId === message.client?.application?.id;

/** The settings that go with those kinds, for a form with a field called kind. */
export const kindFields = {
  words: {
    type: 'text',
    label: 'Words, One per Line',
    help: 'Matches whole words and phrases, ignoring case. Add * for partial matches: scam* also matches scammer.',
    default: '',
    maxLength: 4000,
    multiline: true,
    showIf: { field: 'kind', is: ['words'] },
  },
  sites: {
    type: 'text',
    label: 'Allowed Websites, One per Line',
    help: 'Such as youtube.com. Subdomains are included.',
    default: '',
    maxLength: 2000,
    multiline: true,
    optional: true,
    showIf: { field: 'kind', is: ['links'] },
  },
  percent: { type: 'number', label: 'Capital Letters', help: 'Ignores messages with fewer than 8 letters.', unit: '% or more', default: 70, min: 1, max: 100, showIf: { field: 'kind', is: ['caps'] } },
  limit: { type: 'number', label: 'More Than', default: 5, min: 0, max: 500, showIf: { field: 'kind', is: ['emoji', 'mentions', 'lines'] } },
  characters: { type: 'number', label: 'More Than', unit: 'characters', default: 1000, min: 1, max: 4000, showIf: { field: 'kind', is: ['length'] } },
} as const satisfies Fields;

export type Kind = Values<typeof kindFields> & { kind: string };

/** Turns a single rule on or off. */
export const ruleSwitch = { type: 'toggle', entry: true, label: 'Rule On', default: true } as const;

/** What picks messages in Auto Purge. */
export const filters = {
  filters: {
    type: 'list',
    item: 'Filter',
    titleKey: 'kind',
    label: 'Filters',
    help: 'Only matching messages are deleted. All messages if empty.',
    max: 10,
    fields: {
      kind: { type: 'choice', label: 'Filter', default: 'words', options: [...kinds, byBot] },
      ...kindFields,
      not: { type: 'toggle', label: 'Reverse This Filter', help: "Selects messages that don't match.", default: false },
    },
  },
  matchAll: {
    type: 'choice',
    label: 'Match',
    default: 'all',
    options: [
      { value: 'all', label: 'All Filters' },
      { value: 'any', label: 'Any Filter' },
    ],
  },
} as const satisfies Fields;

const linesOf = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
/** Evens out capitals, accents, look-alike letters and invisible characters, which people use to slip past a filter. */
const plain = (text: string) => text.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase();
const hasLetters = (text: string) => /[\p{L}\p{N}]/u.test(text);
const isLetter = (character: string | undefined) => !!character && /[\p{L}\p{N}]/u.test(character);

/** Whether a text has one of the words: anywhere, at the start, or with nothing else but punctuation. Searches by hand, so no list an admin writes can make it slow. */
export function hasWords(text: string, words: string, where: 'anywhere' | 'start' | 'all' = 'anywhere') {
  const inside = plain(text);
  return linesOf(plain(words)).some((entry) => {
    const word = entry.replace(/^\*+|\*+$/g, '').trim();
    if (!word) return false;
    for (let at = inside.indexOf(word); at >= 0; at = inside.indexOf(word, at + 1)) {
      const starts = entry.startsWith('*') || !isLetter(inside[at - 1]);
      // Later ones aren't at the start either.
      if (where !== 'anywhere' && !entry.startsWith('*') && hasLetters(inside.slice(0, at))) break;
      if (where === 'all' && !entry.endsWith('*') && hasLetters(inside.slice(at + word.length))) continue;
      if (starts && (entry.endsWith('*') || !isLetter(inside[at + word.length]))) return true;
    }
    return false;
  });
}

/** Also what a forwarded message says. */
export const textOf = (message: Message) => [message.content, ...(message.messageSnapshots?.map((m) => m.content) ?? [])].filter(Boolean).join('\n');

/** What a message said, for the log, with the names of its files. */
export const recordOf = (message: Message) => [textOf(message), ...message.attachments.map((file) => `[File: ${file.name}]`)].filter(Boolean).join('\n');

export function matches(kind: Kind, message: Message): boolean {
  const text = textOf(message);
  switch (kind.kind) {
    case 'words':
      return hasWords(text, kind.words);
    case 'links': {
      const allowed = linesOf(kind.sites.toLowerCase()).map((site) => site.replace(/^https?:\/\//, '').replace(/^www\.|\/.*$/g, ''));
      return [...text.matchAll(/https?:\/\/[^\s<>]+/gi)].some(([link]) => {
        if (!URL.canParse(link)) return true;
        const { hostname } = new URL(link);
        return !allowed.some((site) => hostname === site || hostname.endsWith(`.${site}`));
      });
    }
    case 'invites':
      return /(discord(app)?\.com\/invite|discord\.gg)\/[\w-]/i.test(text);
    case 'files':
      return message.attachments.size > 0;
    case 'caps': {
      const upper = text.match(/\p{Lu}/gu)?.length ?? 0;
      const all = upper + (text.match(/\p{Ll}/gu)?.length ?? 0);
      return all >= 8 && upper / all >= kind.percent / 100;
    }
    case 'emoji':
      return (text.match(/<a?:\w+:\d+>|\p{RGI_Emoji}/gv)?.length ?? 0) > kind.limit;
    case 'mentions':
      return message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 1 : 0) > kind.limit;
    case 'lines':
      return text.split('\n').length > kind.limit;
    case 'length':
      return text.length > kind.characters;
    case 'any':
      return true;
    case 'bots':
      return message.author.bot;
    default:
      return false;
  }
}

/** Whether a message fits the filters of a rule. */
export function picks(rule: Values<typeof filters>, message: Message) {
  const fits = (filter: (typeof rule.filters)[number]) => matches(filter, message) !== filter.not;
  return rule.matchAll === 'any' && rule.filters.length ? rule.filters.some(fits) : rule.filters.every(fits);
}

export const LENGTHS = { seconds: 1000, minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
export const units = [
  { value: 'seconds', label: 'Seconds' },
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
];
export const lengthOf = (amount: number, unit: string) => amount * LENGTHS[unit as keyof typeof LENGTHS];

/** Discord deletes up to 100 at once, but only while they are younger than two weeks. Older ones go one by one. */
const BULK_AGE = 14 * LENGTHS.days - LENGTHS.minutes;
const sentAt = (id: string) => Number(BigInt(id) >> 22n) + 1_420_070_400_000;

/** Messages the bot is deleting itself. True if the module has written down what it said, so that Activity Logs won't. */
export const ours = new Map<string, boolean>();

/** `logged`: the one whose text is in the module's own entry. */
export async function erase(guild: Guild, channelId: string, ids: string[], { now = Date.now(), logged = [] as string[] } = {}) {
  for (const id of ids) ours.set(id, logged.includes(id));
  setTimeout(() => ids.forEach((id) => ours.delete(id)), 60_000).unref();
  const channel = guild.channels.cache.get(channelId);
  if (!channel?.isTextBased()) return;
  // Already gone is as good as deleted.
  const gone = (error: any) => {
    if (error?.code !== 10008) throw error;
  };
  const recent = ids.filter((id) => now - sentAt(id) < BULK_AGE);
  for (let i = 0; i < recent.length; i += 100) await channel.bulkDelete(recent.slice(i, i + 100)).catch(gone);
  const isRecent = new Set(recent);
  for (const id of ids) if (!isRecent.has(id)) await channel.messages.delete(id).catch(gone);
}

/** The channel, or the one a thread is in: settings about a channel include its threads. */
export const placeOf = (channel: Channel) => (channel.isThread() && channel.parentId) || channel.id;

/** A warning for the admin when the bot lacks what a feature needs. */
export function lacking(guild: Guild, needed: PermissionsString[]) {
  const missing = needed.filter((p) => !guild.members.me?.permissions.has(p));
  if (missing.length) return `Saved, but the bot is missing permissions: ${spaced(missing)}.`;
}
