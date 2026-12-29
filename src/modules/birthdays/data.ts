import type { Store } from '../../core/store.ts';

/**
 * A month of 0 is no birthday: it was removed. The row stays, so that removing it and adding another doesn't bring a second celebration.
 * roles: what was given for it, as JSON, until role_end.
 */
export const tables = `
  CREATE TABLE IF NOT EXISTS birthday (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    month      INTEGER NOT NULL,
    day        INTEGER NOT NULL,
    celebrated INTEGER NOT NULL DEFAULT 0,
    roles      TEXT NOT NULL DEFAULT '[]',
    role_end   INTEGER,
    PRIMARY KEY (guild_id, user_id)
  )`;

export type Birthday = { userId: string; month: number; day: number };

/** Once a year, with room for someone who corrects their date. */
const APART = 300 * 86_400_000;

export const birthdays = ({ db }: Store) => ({
  set: (guildId: string, { userId, month, day }: Birthday) =>
    void db.prepare('INSERT INTO birthday (guild_id, user_id, month, day) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET month = excluded.month, day = excluded.day').run(guildId, userId, month, day),
  get: (guildId: string, userId: string) =>
    db.prepare('SELECT user_id AS userId, month, day FROM birthday WHERE guild_id = ? AND user_id = ? AND month > 0').get(guildId, userId) as Birthday | undefined,
  /** Whether there was one. */
  remove: (guildId: string, userId: string) => !!db.prepare('UPDATE birthday SET month = 0, day = 0 WHERE guild_id = ? AND user_id = ? AND month > 0').run(guildId, userId).changes,
  /** The next ones, starting with today's. */
  upcoming: (guildId: string, month: number, day: number, count: number) =>
    db
      .prepare('SELECT user_id AS userId, month, day FROM birthday WHERE guild_id = ? AND month > 0 ORDER BY month * 100 + day < ?, month, day, user_id LIMIT ?')
      .all(guildId, month * 100 + day, count) as Birthday[],
  /** Who has a birthday that day and wasn't celebrated yet. */
  due: (guildId: string, month: number, day: number, now: number) =>
    db.prepare('SELECT user_id AS userId, month, day FROM birthday WHERE guild_id = ? AND month = ? AND day = ? AND celebrated < ?').all(guildId, month, day, now - APART) as Birthday[],
  celebrated: (guildId: string, userId: string, now: number) => void db.prepare('UPDATE birthday SET celebrated = ? WHERE guild_id = ? AND user_id = ?').run(now, guildId, userId),
  gave: (guildId: string, userId: string, roles: string[], end: number) =>
    void db.prepare('UPDATE birthday SET roles = ?, role_end = ? WHERE guild_id = ? AND user_id = ?').run(JSON.stringify(roles), end, guildId, userId),
  /** Whose roles have to go. */
  ended: (guildId: string, now: number) =>
    (db.prepare('SELECT user_id AS userId, roles FROM birthday WHERE guild_id = ? AND role_end <= ?').all(guildId, now) as { userId: string; roles: string }[]).map(({ userId, roles }) => ({ userId, roles: JSON.parse(roles) as string[] })),
  took: (guildId: string, userId: string) => void db.prepare("UPDATE birthday SET roles = '[]', role_end = NULL WHERE guild_id = ? AND user_id = ?").run(guildId, userId),
});
