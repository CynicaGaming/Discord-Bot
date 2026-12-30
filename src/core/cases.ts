// The record of what was done about each member. Here and not in a module, because more than one adds to it.
import type { Store } from './store.ts';

/** Part of the tables of every module that uses it. */
export const caseTables = `
  CREATE TABLE IF NOT EXISTS member_case (
    guild_id  TEXT NOT NULL,
    number    INTEGER NOT NULL,
    user_id   TEXT NOT NULL,
    user_name TEXT NOT NULL,
    kind      TEXT NOT NULL,
    by_id     TEXT,
    by_name   TEXT NOT NULL,
    reason    TEXT NOT NULL,
    at        INTEGER NOT NULL,
    length    INTEGER,
    PRIMARY KEY (guild_id, number)
  );
  CREATE INDEX IF NOT EXISTS member_case_user ON member_case (guild_id, user_id, number)`;

/** What each kind is called as a title, and in "you were ... in this server". */
export const KINDS = {
  warn: { title: 'Warned', done: 'warned', many: 'warnings', one: 'warning' },
  timeout: { title: 'Timed Out', done: 'timed out', many: 'timeouts', one: 'timeout' },
  untimeout: { title: 'Timeout Removed', done: 'let back in', many: 'timeouts removed', one: 'timeout removed' },
  kick: { title: 'Kicked', done: 'kicked', many: 'kicks', one: 'kick' },
  ban: { title: 'Banned', done: 'banned', many: 'bans', one: 'ban' },
  unban: { title: 'Unbanned', done: 'unbanned', many: 'unbans', one: 'unban' },
} as const;
export type CaseKind = keyof typeof KINDS;

type Person = { id: string; displayName: string };
export type Case = { number: number; user_id: string; user_name: string; kind: CaseKind; by_id: string | null; by_name: string; reason: string; at: number; length: number | null };

export const cases = ({ db }: Store) => ({
  /** by: a person, or the name of the module that decided. length: how long it lasts, in milliseconds. Returns its number. */
  add: (guildId: string, kind: CaseKind, who: Person, by: Person | string, reason: string, length: number | null = null, now = Date.now()) =>
    db
      .prepare(
        `INSERT INTO member_case SELECT ?1, COALESCE(MAX(number), 0) + 1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 FROM member_case WHERE guild_id = ?1 RETURNING number`,
      )
      .get(guildId, who.id, who.displayName, kind, typeof by === 'string' ? null : by.id, typeof by === 'string' ? by : by.displayName, reason, now, length)!.number as number,
  get: (guildId: string, number: number) => db.prepare("SELECT * FROM member_case WHERE guild_id = ? AND number = ? AND user_id <> ''").get(guildId, number) as Case | undefined,
  /** The newest first. */
  of: (guildId: string, userId: string, limit: number, offset = 0) =>
    db.prepare('SELECT * FROM member_case WHERE guild_id = ? AND user_id = ? ORDER BY number DESC LIMIT ? OFFSET ?').all(guildId, userId, limit, offset) as unknown as Case[],
  count: (guildId: string, userId: string) =>
    db.prepare('SELECT kind, COUNT(*) AS n FROM member_case WHERE guild_id = ? AND user_id = ? GROUP BY kind').all(guildId, userId) as { kind: CaseKind; n: number }[],
  /** How often moderators warned them since then. Warnings that a module gave don't count. */
  warnings: (guildId: string, userId: string, since: number) =>
    db.prepare("SELECT COUNT(*) AS n FROM member_case WHERE guild_id = ? AND user_id = ? AND kind = 'warn' AND by_id IS NOT NULL AND at >= ?").get(guildId, userId, since)!.n as number,
  setReason: (guildId: string, number: number, reason: string) => void db.prepare('UPDATE member_case SET reason = ? WHERE guild_id = ? AND number = ?').run(reason, guildId, number),
  /** Empties it, so that no other case ever gets the same number. */
  remove: (guildId: string, number: number) =>
    void db.prepare("UPDATE member_case SET user_id = '', user_name = '', by_id = NULL, by_name = '', reason = '' WHERE guild_id = ? AND number = ?").run(guildId, number),
});
