import type { Store } from '../../core/store.ts';

/** Members who get their roles once they accept the server's rules. due is no longer used. */
export const tables = `
  CREATE TABLE IF NOT EXISTS pending_role (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    due      INTEGER,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS pending_invite (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    code     TEXT NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  )`;

export const pending = ({ db }: Store) => ({
  /** code: the invite they came with, if known. */
  add(guildId: string, userId: string, code?: string | null) {
    db.prepare('INSERT OR REPLACE INTO pending_role VALUES (?, ?, NULL)').run(guildId, userId);
    if (code) db.prepare('INSERT OR REPLACE INTO pending_invite VALUES (?, ?, ?)').run(guildId, userId, code);
  },
  remove(guildId: string, userId: string) {
    for (const table of ['pending_role', 'pending_invite']) db.prepare(`DELETE FROM ${table} WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
  },
  invite: (guildId: string, userId: string) => (db.prepare('SELECT code FROM pending_invite WHERE guild_id = ? AND user_id = ?').get(guildId, userId)?.code ?? null) as string | null,
  awaitsRules: (guildId: string, userId: string) =>
    !!db.prepare('SELECT 1 FROM pending_role WHERE guild_id = ? AND user_id = ?').get(guildId, userId),
});
