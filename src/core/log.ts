// What the bot did: kept for the Logs page, and posted in the server's log channel if it has one.
import { ActionRowBuilder, embedLength, EmbedBuilder, escapeMarkdown, type ButtonBuilder, type Guild, type SendableChannels } from 'discord.js';
import type { AnyModule, Fields, Values } from './module.ts';
import type { Store } from './store.ts';

/** How a server's logs are kept. Part of the dashboard's settings. */
export const logSettings = {
  logDays: {
    type: 'number',
    label: 'Keep Logs For',
    help: 'Older entries are permanently deleted. Discord may ask public bots to justify keeping messages for more than 30 days.',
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
    help: 'Receives module activity and website changes, including deleted messages, so use a private channel. Level-ups and custom command use only appear on the Logs page.',
  },
} as const satisfies Fields;

/** The dashboard's settings, as far as they are about logs. */
const keeper = { id: 'dashboard', settings: logSettings } as unknown as AnyModule;
const settingsOf = (store: Store, guildId: string) => store.get(guildId, keeper).settings as unknown as Values<typeof logSettings>;

const DAY = 86_400_000;

/** How serious an entry is, from routine to a feature that isn't working at all. */
const LEVELS = { info: 1, warning: 2, error: 3, fatal: 4 };
/** What the pages that aren't modules are called in the log. */
const NAMES: Record<string, string> = { dashboard: 'Dashboard', bot: 'Customize Bot' };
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
  /** What administrators can do about it from the log channel. */
  buttons?: ButtonBuilder[];
  /** Roles to notify there. */
  notify?: string[];
};

export const hasLogChannel = (store: Store, guildId: string) => !!settingsOf(store, guildId).log;

/** Discord's codes as names, for a page that outlives the roles and channels. */
export const named = (guild: Guild, text: string) =>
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

export function log(store: Store, guild: Guild, moduleId: string, { title, level = 'info', quiet, action = '', who, channelId, url, text, buttons = [], notify = [] }: Entry) {
  const person = typeof who === 'string' ? { id: who, displayName: guild.members.cache?.get(who)?.displayName ?? who } : who;
  store.db
    .prepare('INSERT INTO log_entry (guild_id, at, module_id, title, action, user_id, user_name, channel_name, level, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(guild.id, Date.now(), moduleId, title, named(guild, action), person?.id ?? null, person?.displayName ?? null, channelId ? (guild.channels.cache.get(channelId)?.name ?? 'deleted-channel') : null, LEVELS[level], text ? store.seal(text.slice(0, 4000)) : null);

  const channel = guild.channels.cache.get((!quiet && settingsOf(store, guild.id).log) || '');
  if (!channel?.isSendable()) return;
  const embed = new EmbedBuilder().setAuthor({ name: NAMES[moduleId] ?? store.names[moduleId] ?? moduleId }).setTitle(title.slice(0, 256)).setColor(COLORS[level]).setTimestamp();
  if (url) embed.setURL(url);
  if (text) embed.setDescription(text.slice(0, 4000));
  if (person) embed.addFields({ name: 'Member', value: `<@${person.id}> (${escapeMarkdown(person.displayName)}, ${person.id})` });
  if (channelId) embed.addFields({ name: 'Channel', value: `<#${channelId}>`, inline: true });
  if (action) embed.addFields({ name: 'Action', value: action.slice(0, 1024), inline: true });
  if (!buttons.length && !notify.length) return void post(channel, embed);
  // On its own and past the queue: it is urgent, and buttons belong to a whole message.
  channel
    .send({
      content: notify.map((id) => `<@&${id}>`).join(' '),
      embeds: [embed],
      components: buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [],
      allowedMentions: { roles: notify },
    })
    .catch((error) => console.error(`Posting in log channel ${channel.id} failed:`, error));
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

/** The most entries that can be asked for at once. */
const MOST = 100;

/** What the page can be sorted by. Entries without a member or channel come last either way. */
const SORTS: Record<string, (direction: string) => string> = {
  time: (d) => `id ${d}`,
  level: (d) => `level ${d}`,
  // By the name people see, which isn't always like the id.
  module: (d) => `COALESCE(json_extract(?9, '$.' || module_id), module_id) COLLATE NOCASE ${d}`,
  member: (d) => `user_name IS NULL, user_name COLLATE NOCASE ${d}`,
  channel: (d) => `channel_name IS NULL, channel_name COLLATE NOCASE ${d}`,
};

const oldest = (store: Store, guildId: string, days = Infinity) => Date.now() - Math.min(days, settingsOf(store, guildId).logDays) * DAY;
const pattern = (search: string) => `%${search.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * Some of the entries that fit. Lists that are empty leave nothing out, and `users` are ids. The first answer also says
 * how many there are in `total`. For more, pass where to go on as `skip`, and the `upTo` of the first answer: entries that
 * came in since would push others to a place that was already read.
 */
export function readLog(
  store: Store,
  guildId: string,
  { modules = [] as string[], levels = [] as number[], users = [] as string[], days = Infinity, search = '', sort = 'time', ascending = false, skip = 0, take = 50, upTo = 0, names = {} as Record<string, string> },
) {
  const { db } = store;
  const last = upTo || (db.prepare('SELECT MAX(id) AS id FROM log_entry WHERE guild_id = ?').get(guildId)!.id as number | null) || 0;
  const order = (SORTS[sort] ?? SORTS.time)(ascending ? 'ASC' : 'DESC');
  const found = `
    FROM log_entry
    WHERE guild_id = ?1 AND at > ?2 AND id <= ?4
      AND (?3 = '[]' OR module_id IN (SELECT value FROM json_each(?3)))
      AND (?7 = '[]' OR level IN (SELECT value FROM json_each(?7)))
      AND (?8 = '[]' OR user_id IN (SELECT value FROM json_each(?8)))
      AND (?5 = '%%' OR title LIKE ?5 ESCAPE '\\' OR action LIKE ?5 ESCAPE '\\' OR user_name LIKE ?5 ESCAPE '\\' OR user_id = ?6 OR channel_name LIKE ?5 ESCAPE '\\'
        OR (text IS NOT NULL AND unseal(text) LIKE ?5 ESCAPE '\\'))
      -- Every parameter has to be used, whatever the order.
      AND ?9 IS NOT NULL`;
  const what = [guildId, oldest(store, guildId, days), JSON.stringify(modules), last, pattern(search), search, JSON.stringify(levels), JSON.stringify(users), JSON.stringify(names)] as const;
  const entries = db
    .prepare(
      `SELECT id, at, level, module_id AS moduleId, title, action, user_id AS userId, user_name AS userName, channel_name AS channel, unseal(text) AS text
       ${found} ORDER BY ${order}, id DESC LIMIT ?10 OFFSET ?11`,
    )
    .all(...what, Math.min(MOST, Math.max(1, Math.trunc(take))), Math.max(0, Math.trunc(skip)));
  return { entries, total: upTo ? null : (db.prepare(`SELECT COUNT(*) AS n ${found}`).get(...what)!.n as number), upTo: last };
}

/** How much happened between each of these times and the next. Whoever asks decides when a day starts. */
export function countLog(store: Store, guildId: string, times: number[]) {
  const count = store.db.prepare('SELECT COUNT(*) AS n FROM log_entry WHERE guild_id = ? AND at >= ? AND at < ?');
  const first = oldest(store, guildId);
  return times.slice(1).map((end, i) => count.get(guildId, Math.max(first, times[i]), end)!.n as number);
}

/** People in the log whose name has this in it, also those who left. */
export const findInLog = (store: Store, guildId: string, search: string) =>
  store.db
    .prepare(
      `SELECT user_id AS id, user_name AS name, MAX(id) AS last FROM log_entry
       WHERE guild_id = ? AND at > ? AND user_id IS NOT NULL AND user_name LIKE ? ESCAPE '\\' GROUP BY user_id ORDER BY last DESC LIMIT 6`,
    )
    .all(guildId, oldest(store, guildId), pattern(search))
    .map(({ id, name }) => ({ id: id as string, name: name as string }));
