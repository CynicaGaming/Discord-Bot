import type { Store } from '../../core/store.ts';

/** Members who are owed roles. due is null while they still have to accept the server's rules. */
export const tables = `
  CREATE TABLE IF NOT EXISTS pending_role (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    due      INTEGER,
    PRIMARY KEY (guild_id, user_id)
  )`;

export const pending = ({ db }: Store) => ({
  add: (guildId: string, userId: string, due: number | null) =>
    void db.prepare('INSERT OR REPLACE INTO pending_role VALUES (?, ?, ?)').run(guildId, userId, due),
  remove: (guildId: string, userId: string) =>
    void db.prepare('DELETE FROM pending_role WHERE guild_id = ? AND user_id = ?').run(guildId, userId),
  awaitsRules: (guildId: string, userId: string) =>
    !!db.prepare('SELECT 1 FROM pending_role WHERE guild_id = ? AND user_id = ? AND due IS NULL').get(guildId, userId),
  due: () =>
    db
      .prepare('SELECT guild_id AS guildId, user_id AS userId FROM pending_role WHERE due <= ? LIMIT 100')
      .all(Date.now()) as { guildId: string; userId: string }[],
});
