// What the bot did: kept for the Logs page, and posted in the server's log channel if it has one.
import { embedLength, EmbedBuilder, escapeMarkdown, type Guild, type SendableChannels } from 'discord.js';
import type { AnyModule, Fields, Values } from './module.ts';
import type { Store } from './store.ts';

/** How a server's logs are kept. Part of the dashboard's settings. */
export const logSettings = {
  logDays: {
    type: 'number',
    label: 'Keep Logs For',
    help: 'Older entries are deleted, with everything in them. Discord may ask a public bot to explain keeping messages for more than 30 days.',
    section: 'Logs',
    unit: 'days',
    default: 30,
    min: 1,
    max: 365,
  },
  log: {
    type: 'channel',
    optional: true,
    label: 'Log Channel',
    help: 'What every module does is posted here, and every change on this website. That includes deleted messages, so pick a channel that only staff can see. Level-ups and used custom commands are left out, because there are so many. The Logs page has everything.',
  },
} as const satisfies Fields;

/** The dashboard's settings, as far as they are about logs. */
const keeper = { id: 'dashboard', settings: logSettings } as unknown as AnyModule;
const settingsOf = (store: Store, guildId: string) => store.get(guildId, keeper).settings as unknown as Values<typeof logSettings>;

const DAY = 86_400_000;

/** How serious an entry is, from routine to a feature that isn't working at all. */
const LEVELS = { info: 1, warning: 2, error: 3, fatal: 4 };
const COLORS = { info: 0x5b7b88, warning: 0xf2b84b, error: 0xf07a6a, fatal: 0xb3261e };

type Person = { id: string; displayName: string };
export type Entry = {
  title: string;
  /** info, unless something else is said. */
  level?: keyof typeof LEVELS;
  /** Happens too often to post. It is only on the Logs page. */
  quiet?: true;
  /** What was done about it. May mention roles, channels and people by their codes. */
  action?: string;
  /** Whom it is about, or who did it. An id is enough. */
  who?: Person | string | null;
  channelId?: string;
  /** Where the title leads in Discord, such as to the message. */
  url?: string;
  /** What someone wrote, such as a message that was deleted. */
  text?: string;
};

/** Discord's codes as names, for a page that outlives the roles and channels. */
const named = (guild: Guild, text: string) =>
  text.replace(/<(@&|@!?|#)(\d+)>/g, (_, kind: string, id: string) =>
    kind === '#' ? `#${guild.channels.cache.get(id)?.name ?? 'deleted-channel'}`
    : kind === '@&' ? `@${guild.roles.cache.get(id)?.name ?? 'Deleted Role'}`
    : `@${guild.members.cache?.get(id)?.displayName ?? guild.client?.users?.cache.get(id)?.displayName ?? id}`);

/** Throws out what has been kept long enough. */
export function prune(store: Store, now = Date.now()) {
  for (const { id } of store.db.prepare('SELECT DISTINCT guild_id AS id FROM log_entry').all() as { id: string }[]) {
    store.db.prepare('DELETE FROM log_entry WHERE guild_id = ? AND at < ?').run(id, now - settingsOf(store, id).logDays * DAY);
  }
}

/** Entries on their way to a log channel. */
const waiting = new Map<string, EmbedBuilder[]>();
const MOST_WAITING = 200;

/** Posts at once. What comes in while Discord is busy goes out together, or a raid would leave the bot posting for an hour. */
async function post(channel: SendableChannels, embed: EmbedBuilder) {
  const line = waiting.get(channel.id);
  // Beyond this, the Logs page still has them all.
  if (line) return void (line.length < MOST_WAITING && line.push(embed));
  const queue = [embed];
  waiting.set(channel.id, queue);
  while (queue.length) {
    // Discord takes 10 embeds and 6000 characters per message.
    let [size, length] = [0, 0];
    while (size < Math.min(queue.length, 10) && (length += embedLength(queue[size].data)) <= 6000) size++;
    try {
      await channel.send({ embeds: queue.splice(0, size || 1) });
    } catch (error) {
      console.error(`Posting in log channel ${channel.id} failed:`, error);
    }
  }
  waiting.delete(channel.id);
}

export function log(store: Store, guild: Guild, moduleId: string, { title, level = 'info', quiet, action = '', who, channelId, url, text }: Entry) {
  const person = typeof who === 'string' ? { id: who, displayName: guild.members.cache?.get(who)?.displayName ?? who } : who;
  store.db
    .prepare('INSERT INTO log_entry (guild_id, at, module_id, title, action, user_id, user_name, channel_name, level, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(guild.id, Date.now(), moduleId, title, named(guild, action), person?.id ?? null, person?.displayName ?? null, channelId ? (guild.channels.cache.get(channelId)?.name ?? 'deleted-channel') : null, LEVELS[level], text ? store.seal(text.slice(0, 4000)) : null);

  const channel = guild.channels.cache.get((!quiet && settingsOf(store, guild.id).log) || '');
  if (!channel?.isSendable()) return;
  const embed = new EmbedBuilder().setAuthor({ name: moduleId === keeper.id ? 'Dashboard' : (store.names[moduleId] ?? moduleId) }).setTitle(title.slice(0, 256)).setColor(COLORS[level]).setTimestamp();
  if (url) embed.setURL(url);
  if (text) embed.setDescription(text.slice(0, 4000));
  if (person) embed.addFields({ name: 'Member', value: `<@${person.id}> (${escapeMarkdown(person.displayName)}, ${person.id})` });
  if (channelId) embed.addFields({ name: 'Channel', value: `<#${channelId}>`, inline: true });
  if (action) embed.addFields({ name: 'Action', value: action.slice(0, 1024), inline: true });
  void post(channel, embed);
}

/** The same fault over and over is written down once in ten minutes. */
const told = new Map<string, number>();

/** Something that didn't work. The details stay in the bot's own log. */
export function logFailure(store: Store, guild: Guild, moduleId: string, error: unknown, more: Partial<Entry> = {}) {
  console.error(`${moduleId} failed in ${guild.id}:`, error);
  const action = error instanceof Error ? error.message : String(error);
  const key = `${guild.id} ${moduleId} ${action}`;
  const now = Date.now();
  for (const [old, at] of told) if (now - at > 600_000) told.delete(old);
  if (told.has(key)) return;
  told.set(key, now);
  log(store, guild, moduleId, { title: 'Something Went Wrong', level: 'error', action, ...more });
}

const PAGE = 50;

/** What the page can be sorted by. Entries without a member or channel come last either way. */
const SORTS: Record<string, (direction: string) => string> = {
  time: (d) => `id ${d}`,
  level: (d) => `level ${d}`,
  // By the name people see, which isn't always like the id.
  module: (d) => `COALESCE(json_extract(?8, '$.' || module_id), module_id) COLLATE NOCASE ${d}`,
  member: (d) => `user_name IS NULL, user_name COLLATE NOCASE ${d}`,
  channel: (d) => `channel_name IS NULL, channel_name COLLATE NOCASE ${d}`,
};

/**
 * One page of entries. For the next page, pass how many are shown as `skip`, and the `upTo` of the first one: entries
 * that came in since would push others onto a page that was already read.
 */
export function readLog(
  store: Store,
  guildId: string,
  { moduleId = '', search = '', level = 0, sort = 'time', ascending = false, skip = 0, upTo = 0, names = {} as Record<string, string> },
) {
  const { db } = store;
  const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  const last = upTo || (db.prepare('SELECT MAX(id) AS id FROM log_entry WHERE guild_id = ?').get(guildId)!.id as number | null) || 0;
  const order = (SORTS[sort] ?? SORTS.time)(ascending ? 'ASC' : 'DESC');
  const rows = db
    .prepare(
      `SELECT id, at, level, module_id AS moduleId, title, action, user_id AS userId, user_name AS userName, channel_name AS channel, unseal(text) AS text FROM log_entry
       WHERE guild_id = ?1 AND at > ?2 AND id <= ?4 AND (?3 = '' OR module_id = ?3) AND (?7 = 0 OR level = ?7)
         AND (title LIKE ?5 ESCAPE '\\' OR action LIKE ?5 ESCAPE '\\' OR user_name LIKE ?5 ESCAPE '\\' OR user_id = ?6 OR channel_name LIKE ?5 ESCAPE '\\'
           OR (?5 <> '%%' AND text IS NOT NULL AND unseal(text) LIKE ?5 ESCAPE '\\'))
         -- Every parameter has to be used, whatever the order.
         AND ?8 IS NOT NULL
       ORDER BY ${order}, id DESC LIMIT ${PAGE + 1} OFFSET ?9`,
    )
    .all(guildId, Date.now() - settingsOf(store, guildId).logDays * DAY, moduleId, last, like, search, level, JSON.stringify(names), Math.max(0, Math.trunc(skip)));
  return { entries: rows.slice(0, PAGE), more: rows.length > PAGE, upTo: last };
}
