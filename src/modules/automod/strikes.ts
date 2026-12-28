import type { Store } from '../../core/store.ts';

export const tables = `
  CREATE TABLE IF NOT EXISTS automod_strike (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    rule_id  TEXT NOT NULL,
    at       INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS automod_strike_user ON automod_strike (guild_id, user_id, rule_id)`;

const MINE = 'guild_id = ? AND user_id = ? AND rule_id = ?';

export const strikes = ({ db }: Store) => ({
  /** Returns how many there are now, not counting those before `since`. */
  add(guildId: string, userId: string, ruleId: string, at: number, since: number) {
    db.prepare(`DELETE FROM automod_strike WHERE ${MINE} AND at < ?`).run(guildId, userId, ruleId, since);
    db.prepare('INSERT INTO automod_strike VALUES (?, ?, ?, ?)').run(guildId, userId, ruleId, at);
    return db.prepare(`SELECT COUNT(*) AS n FROM automod_strike WHERE ${MINE}`).get(guildId, userId, ruleId)!.n as number;
  },
  clear: (guildId: string, userId: string, ruleId: string) => void db.prepare(`DELETE FROM automod_strike WHERE ${MINE}`).run(guildId, userId, ruleId),
});
