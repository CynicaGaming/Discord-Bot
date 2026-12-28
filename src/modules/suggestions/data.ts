import type { Store } from '../../core/store.ts';

/** What a suggestion says is only in its message, not here. */
export const tables = `
  CREATE TABLE IF NOT EXISTS suggestion (
    guild_id   TEXT NOT NULL,
    number     INTEGER NOT NULL,
    author_id  TEXT NOT NULL,
    channel_id TEXT,
    message_id TEXT,
    status     TEXT NOT NULL DEFAULT 'open',
    at         INTEGER NOT NULL,
    PRIMARY KEY (guild_id, number)
  );
  CREATE INDEX IF NOT EXISTS suggestion_author ON suggestion (guild_id, author_id, at);
  CREATE INDEX IF NOT EXISTS suggestion_message ON suggestion (message_id);
  CREATE TABLE IF NOT EXISTS suggestion_vote (
    guild_id TEXT NOT NULL,
    number   INTEGER NOT NULL,
    user_id  TEXT NOT NULL,
    up       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, number, user_id)
  );
  CREATE TABLE IF NOT EXISTS suggestion_box (
    guild_id   TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL
  )`;

export type Status = 'open' | 'approved' | 'denied' | 'completed';
export interface Suggestion {
  guild_id: string;
  number: number;
  author_id: string;
  channel_id: string | null;
  message_id: string | null;
  /** A deleted one stays, so that its number isn't used again and deleting is no way around the wait. */
  status: Status | 'deleted';
  at: number;
}
export type Box = { channel_id: string; message_id: string };

export const suggestions = ({ db }: Store) => ({
  /** Returns its number. */
  add: (guildId: string, authorId: string, now = Date.now()) =>
    db
      .prepare('INSERT INTO suggestion (guild_id, number, author_id, at) SELECT ?1, COALESCE(MAX(number), 0) + 1, ?2, ?3 FROM suggestion WHERE guild_id = ?1 RETURNING number')
      .get(guildId, authorId, now)!.number as number,
  drop: (guildId: string, number: number) => void db.prepare('DELETE FROM suggestion WHERE guild_id = ? AND number = ?').run(guildId, number),
  posted: (guildId: string, number: number, channelId: string, messageId: string) =>
    void db.prepare('UPDATE suggestion SET channel_id = ?, message_id = ? WHERE guild_id = ? AND number = ?').run(channelId, messageId, guildId, number),
  get: (guildId: string, number: number) => db.prepare("SELECT * FROM suggestion WHERE guild_id = ? AND number = ? AND status <> 'deleted'").get(guildId, number) as unknown as Suggestion | undefined,
  lastBy: (guildId: string, authorId: string) => (db.prepare('SELECT MAX(at) AS at FROM suggestion WHERE guild_id = ? AND author_id = ?').get(guildId, authorId)?.at as number | null) ?? 0,
  openBy: (guildId: string, authorId: string) => db.prepare("SELECT COUNT(*) AS n FROM suggestion WHERE guild_id = ? AND author_id = ? AND status = 'open'").get(guildId, authorId)!.n as number,
  setStatus: (guildId: string, number: number, status: Suggestion['status']) => void db.prepare('UPDATE suggestion SET status = ? WHERE guild_id = ? AND number = ?').run(status, guildId, number),

  /** Someone deleted these messages, or a whole channel, in Discord. */
  gone: (where: 'message_id' | 'channel_id', id: string) => void db.prepare(`UPDATE suggestion SET status = 'deleted' WHERE ${where} = ? AND status <> 'deleted'`).run(id),

  /** The same vote again takes it back. */
  vote(guildId: string, number: number, userId: string, up: boolean) {
    const taken = db.prepare('DELETE FROM suggestion_vote WHERE guild_id = ? AND number = ? AND user_id = ? AND up = ?').run(guildId, number, userId, up ? 1 : 0).changes;
    if (!taken) db.prepare('INSERT OR REPLACE INTO suggestion_vote VALUES (?, ?, ?, ?)').run(guildId, number, userId, up ? 1 : 0);
  },
  votes: (guildId: string, number: number) =>
    db.prepare('SELECT COALESCE(SUM(up), 0) AS up, COALESCE(SUM(1 - up), 0) AS down FROM suggestion_vote WHERE guild_id = ? AND number = ?').get(guildId, number) as { up: number; down: number },
  forgetVotes: (guildId: string, number: number) => void db.prepare('DELETE FROM suggestion_vote WHERE guild_id = ? AND number = ?').run(guildId, number),

  box: (guildId: string) => db.prepare('SELECT channel_id, message_id FROM suggestion_box WHERE guild_id = ?').get(guildId) as Box | undefined,
  saveBox: (guildId: string, { channel_id, message_id }: Box) => void db.prepare('INSERT OR REPLACE INTO suggestion_box VALUES (?, ?, ?)').run(guildId, channel_id, message_id),
  dropBox: (guildId: string) => void db.prepare('DELETE FROM suggestion_box WHERE guild_id = ?').run(guildId),
});
