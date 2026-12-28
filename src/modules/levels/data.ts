import type { Store } from '../../core/store.ts';

/** Only the XP is kept. Levels follow from it, so changing the curve takes effect at once. */
export const tables = `
  CREATE TABLE IF NOT EXISTS member_xp (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    xp       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS member_xp_rank ON member_xp (guild_id, xp DESC)`;

export const levels = ({ db }: Store) => ({
  /** Returns the new total. */
  add: (guildId: string, userId: string, xp: number) =>
    db
      .prepare('INSERT INTO member_xp VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET xp = xp + excluded.xp RETURNING xp')
      .get(guildId, userId, xp)!.xp as number,
  xp: (guildId: string, userId: string) =>
    (db.prepare('SELECT xp FROM member_xp WHERE guild_id = ? AND user_id = ?').get(guildId, userId)?.xp ?? 0) as number,
  rank: (guildId: string, xp: number) =>
    (db.prepare('SELECT COUNT(*) AS above FROM member_xp WHERE guild_id = ? AND xp > ?').get(guildId, xp)!.above as number) + 1,
  count: (guildId: string) => db.prepare('SELECT COUNT(*) AS n FROM member_xp WHERE guild_id = ?').get(guildId)!.n as number,
  top: (guildId: string, limit: number, offset: number) =>
    db
      .prepare('SELECT user_id AS userId, xp FROM member_xp WHERE guild_id = ? ORDER BY xp DESC, user_id LIMIT ? OFFSET ?')
      .all(guildId, limit, offset) as { userId: string; xp: number }[],
});
