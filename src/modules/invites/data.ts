import type { Store } from '../../core/store.ts';
import { DAY, HOUR } from '../../core/time.ts';
import type { InviteSettings } from './settings.ts';

/**
 * invited: everyone who joined, once. Whoever comes back is still the one who left, so nobody counts twice.
 * invite_total: how many counted when the rewards were last looked at. is_checked: 0 when they have to be looked at again.
 * invite_made: who made an invite on the website. To Discord it is the bot's.
 */
export const tables = `
  CREATE TABLE IF NOT EXISTS invited (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    inviter_id TEXT,
    code       TEXT,
    joined_at  INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    left_at    INTEGER,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS invited_by ON invited (guild_id, inviter_id);
  CREATE TABLE IF NOT EXISTS invite_made (
    guild_id TEXT NOT NULL,
    code     TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    PRIMARY KEY (guild_id, code)
  );
  CREATE TABLE IF NOT EXISTS invite_total (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    total      INTEGER NOT NULL,
    is_checked INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  )`;

/** young: their account was too new. */
export type Status = 'counted' | 'waiting' | 'left' | 'young';
export type Score = { id: string } & Record<Status, number>;
export interface Invited {
  user_id: string;
  code: string | null;
  joined_at: number;
  status: Status;
}

export const invites = ({ db }: Store) => {
  /** What someone counts as follows from the settings, so a change applies to everyone at once. */
  const statusBy = ({ stay, age }: InviteSettings, now = Date.now()) =>
    `CASE WHEN left_at IS NOT NULL THEN 'left' WHEN joined_at - created_at < ${Number(age) * DAY} THEN 'young' WHEN ${now} - joined_at < ${Number(stay) * HOUR} THEN 'waiting' ELSE 'counted' END`;
  // Nobody can invite themselves.
  const OF_SOMEONE = 'guild_id = ? AND inviter_id IS NOT NULL AND inviter_id != user_id';
  return {
    /** Only the first time. */
    join: (guildId: string, userId: string, used: { by: string | null; code: string | null }, createdAt: number, now = Date.now()) =>
      void db.prepare('INSERT OR IGNORE INTO invited VALUES (?, ?, ?, ?, ?, ?, NULL)').run(guildId, userId, used.by, used.code, now, createdAt),
    /** Those who were there before the tracker are written down when they leave, so that coming back is no first time. */
    leave: (guildId: string, userId: string, createdAt: number, now = Date.now()) =>
      void db.prepare('INSERT INTO invited VALUES (?1, ?2, NULL, NULL, ?4, ?3, ?4) ON CONFLICT DO UPDATE SET left_at = COALESCE(left_at, ?4)').run(guildId, userId, createdAt, now),
    scores: (guildId: string, settings: InviteSettings, since = 0, now = Date.now()) =>
      db.prepare(`
        SELECT inviter_id AS id, SUM(status = 'counted') AS counted, SUM(status = 'waiting') AS waiting, SUM(status = 'left') AS "left", SUM(status = 'young') AS young
        FROM (SELECT inviter_id, ${statusBy(settings, now)} AS status FROM invited WHERE ${OF_SOMEONE} AND joined_at >= ?)
        GROUP BY inviter_id ORDER BY counted DESC, waiting DESC, inviter_id`).all(guildId, since) as unknown as Score[],
    invitedBy: (guildId: string, inviterId: string, settings: InviteSettings, limit: number) =>
      db.prepare(`SELECT user_id, code, joined_at, ${statusBy(settings)} AS status FROM invited WHERE ${OF_SOMEONE} AND inviter_id = ? ORDER BY joined_at DESC LIMIT ?`).all(guildId, inviterId, limit) as unknown as Invited[],
    unknown: (guildId: string, since = 0) => db.prepare('SELECT COUNT(*) AS n FROM invited WHERE guild_id = ? AND code IS NULL AND left_at IS NULL AND joined_at >= ?').get(guildId, since)!.n as number,
    /** How many came with each invite, and are still there. */
    stayed: (guildId: string) =>
      new Map((db.prepare('SELECT code, COUNT(*) AS n FROM invited WHERE guild_id = ? AND code IS NOT NULL AND left_at IS NULL GROUP BY code').all(guildId) as { code: string; n: number }[]).map(({ code, n }) => [code, n])),
    present: (guildId: string) => (db.prepare('SELECT user_id AS id FROM invited WHERE guild_id = ? AND left_at IS NULL').all(guildId) as { id: string }[]).map(({ id }) => id),

    made: (guildId: string, code: string, userId: string) => void db.prepare('INSERT OR REPLACE INTO invite_made VALUES (?, ?, ?)').run(guildId, code, userId),
    makerOf: (guildId: string, code: string | null) => (db.prepare('SELECT user_id AS id FROM invite_made WHERE guild_id = ? AND code = ?').get(guildId, code)?.id as string | undefined) ?? null,

    totals: (guildId: string) =>
      new Map((db.prepare('SELECT user_id AS id, total, is_checked FROM invite_total WHERE guild_id = ?').all(guildId) as { id: string; total: number; is_checked: number }[]).map((t) => [t.id, t])),
    saveTotal: (guildId: string, userId: string, total: number) => void db.prepare('INSERT OR REPLACE INTO invite_total VALUES (?, ?, ?, 1)').run(guildId, userId, total),
    /** Everyone's rewards, or those of one member, are looked at again. */
    recheck: (guildId: string, userId: string | null = null) => void db.prepare('UPDATE invite_total SET is_checked = 0 WHERE guild_id = ?1 AND (?2 IS NULL OR user_id = ?2)').run(guildId, userId),
  };
};
