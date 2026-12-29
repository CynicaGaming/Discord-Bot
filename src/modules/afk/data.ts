import type { Store } from '../../core/store.ts';

export const tables = `
  CREATE TABLE IF NOT EXISTS afk (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    reason   TEXT NOT NULL,
    since    INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  )`;

/** reason: empty for none. since: by Discord's clock, as the times of messages are. */
export type Away = { reason: string; since: number };

export const away = ({ db }: Store) => ({
  set: (guildId: string, userId: string, { reason, since }: Away) => void db.prepare('INSERT OR REPLACE INTO afk VALUES (?, ?, ?, ?)').run(guildId, userId, reason, since),
  get: (guildId: string, userId: string) => db.prepare('SELECT reason, since FROM afk WHERE guild_id = ? AND user_id = ?').get(guildId, userId) as unknown as Away | undefined,
  /** Whether they were away. A message from before they left doesn't count. */
  end: (guildId: string, userId: string, at: number) => !!db.prepare('DELETE FROM afk WHERE guild_id = ? AND user_id = ? AND since < ?').run(guildId, userId, at).changes,
});
