// What the bot did: kept for the Logs page, and posted in a feature's log channel if it has one.
import { EmbedBuilder, escapeMarkdown, type Guild } from 'discord.js';
import type { Store } from './store.ts';

/** The setting for a feature's own log channel. Goes in its General tab. */
export const logField = { type: 'channel', optional: true, label: 'Log Channel', help: 'What this feature does is posted here. The Logs page has it either way.', section: 'Log' } as const;

const KEEP_DAYS = 90;
const DAY = 86_400_000;

/** How serious an entry is, from routine to a feature that isn't working at all. */
const LEVELS = { info: 1, warning: 2, error: 3, fatal: 4 };
const COLORS = { info: 0x5b7b88, warning: 0xf2b84b, error: 0xf07a6a, fatal: 0xb3261e };

type Person = { id: string; displayName: string };
export type Entry = {
  title: string;
  /** info, unless something else is said. */
  level?: keyof typeof LEVELS;
  /** A title for Discord, where the feature isn't shown next to it. */
  postedTitle?: string;
  /** What was done about it. May mention roles, channels and people by their codes. */
  action?: string;
  /** Whom it is about, or who did it. An id is enough. */
  who?: Person | string | null;
  channelId?: string;
  /** What someone wrote. Only posted in Discord, never kept: people expect a deleted message to be gone. */
  text?: string;
};

/** Discord's codes as names, for a page that outlives the roles and channels. */
const named = (guild: Guild, text: string) =>
  text.replace(/<(@&|@!?|#)(\d+)>/g, (_, kind: string, id: string) =>
    kind === '#' ? `#${guild.channels.cache.get(id)?.name ?? 'deleted-channel'}`
    : kind === '@&' ? `@${guild.roles.cache.get(id)?.name ?? 'Deleted Role'}`
    : `@${guild.members.cache?.get(id)?.displayName ?? id}`);

export function log(store: Store, guild: Guild, moduleId: string, { title, level = 'info', postedTitle = title, action = '', who, channelId, text }: Entry, logChannel?: string | null) {
  const person = typeof who === 'string' ? { id: who, displayName: guild.members.cache?.get(who)?.displayName ?? who } : who;
  const { lastInsertRowid } = store.db
    .prepare('INSERT INTO log_entry (guild_id, at, module_id, title, action, user_id, user_name, channel_name, level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(guild.id, Date.now(), moduleId, title, named(guild, action), person?.id ?? null, person?.displayName ?? null, channelId ? (guild.channels.cache.get(channelId)?.name ?? 'deleted-channel') : null, LEVELS[level]);
  // Now and then is often enough to throw out old ones.
  if (Number(lastInsertRowid) % 200 === 0) store.db.prepare('DELETE FROM log_entry WHERE at < ?').run(Date.now() - KEEP_DAYS * DAY);

  const channel = guild.channels.cache.get(logChannel ?? '');
  if (!channel?.isSendable()) return;
  const embed = new EmbedBuilder().setTitle(postedTitle.slice(0, 256)).setColor(COLORS[level]).setTimestamp();
  if (text) embed.setDescription(text.slice(0, 2000));
  if (person) embed.addFields({ name: 'Member', value: `<@${person.id}> (${escapeMarkdown(person.displayName)}, ${person.id})` });
  if (channelId) embed.addFields({ name: 'Channel', value: `<#${channelId}>`, inline: true });
  if (action) embed.addFields({ name: 'Action', value: action.slice(0, 1024), inline: true });
  void channel.send({ embeds: [embed] }).catch((error) => console.error(`Posting in the log channel of ${moduleId} in ${guild.id} failed:`, error));
}

/** The same fault over and over is written down once in ten minutes. */
const told = new Map<string, number>();

/** Something that didn't work. The details stay in the bot's own log. */
export function logFailure(store: Store, guild: Guild, moduleId: string, error: unknown, more: Partial<Entry> = {}, logChannel?: string | null) {
  console.error(`${moduleId} failed in ${guild.id}:`, error);
  const action = error instanceof Error ? error.message : String(error);
  const key = `${guild.id} ${moduleId} ${action}`;
  const now = Date.now();
  for (const [old, at] of told) if (now - at > 600_000) told.delete(old);
  if (told.has(key)) return;
  told.set(key, now);
  log(store, guild, moduleId, { title: 'Something Went Wrong', level: 'error', action, ...more }, logChannel);
}

const PAGE = 50;

/** One page of entries, after the entry that `after` names. The newest first, or the most serious first. */
export function readLog({ db }: Store, guildId: string, { moduleId = '', search = '', level = 0, bySeverity = false, after = 0 }) {
  const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  const rows = db
    .prepare(
      `SELECT id, at, level, module_id AS moduleId, title, action, user_id AS userId, user_name AS userName, channel_name AS channel FROM log_entry
       WHERE guild_id = ?1 AND at > ?2 AND (?3 = '' OR module_id = ?3) AND (?7 = 0 OR level = ?7)
         AND (?4 = 0 OR ${bySeverity ? '(level, id) < ((SELECT level FROM log_entry WHERE id = ?4), ?4)' : 'id < ?4'})
         AND (title LIKE ?5 ESCAPE '\\' OR action LIKE ?5 ESCAPE '\\' OR user_name LIKE ?5 ESCAPE '\\' OR user_id = ?6 OR channel_name LIKE ?5 ESCAPE '\\')
       ORDER BY ${bySeverity ? 'level DESC, ' : ''}id DESC LIMIT ${PAGE + 1}`,
    )
    .all(guildId, Date.now() - KEEP_DAYS * DAY, moduleId, after, like, search, level);
  return { entries: rows.slice(0, PAGE), more: rows.length > PAGE };
}
