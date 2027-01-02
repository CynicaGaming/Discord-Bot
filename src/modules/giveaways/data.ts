import type { Store } from '../../core/store.ts';

/** won: 1 for a winner, 2 for one who was replaced. */
export const tables = `
  CREATE TABLE IF NOT EXISTS giveaway (
    guild_id    TEXT NOT NULL,
    number      INTEGER NOT NULL,
    prize       TEXT NOT NULL,
    description TEXT NOT NULL,
    image       TEXT NOT NULL,
    winners     INTEGER NOT NULL,
    host_id     TEXT NOT NULL,
    channel_id  TEXT NOT NULL,
    message_id  TEXT,
    status      TEXT NOT NULL DEFAULT 'open',
    created_at  INTEGER NOT NULL,
    ends_at     INTEGER,
    PRIMARY KEY (guild_id, number)
  );
  CREATE INDEX IF NOT EXISTS giveaway_end ON giveaway (status, ends_at);
  CREATE TABLE IF NOT EXISTS giveaway_entry (
    guild_id TEXT NOT NULL,
    number   INTEGER NOT NULL,
    user_id  TEXT NOT NULL,
    at       INTEGER NOT NULL,
    won      INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, number, user_id)
  )`;

/** closed: nobody can join anymore, and there is no winner yet. */
export type Status = 'open' | 'closed' | 'done' | 'cancelled';
export interface Giveaway {
  guild_id: string;
  number: number;
  prize: string;
  description: string;
  image: string;
  winners: number;
  host_id: string;
  channel_id: string;
  message_id: string | null;
  status: Status;
  created_at: number;
  ends_at: number | null;
}
type Fresh = Omit<Giveaway, 'number' | 'message_id' | 'status'>;

export const giveaways = ({ db }: Store) => {
  const ids = (sql: string, ...values: (string | number)[]) => db.prepare(`SELECT user_id AS id FROM giveaway_entry WHERE guild_id = ? AND number = ? ${sql}`).all(...values).map(({ id }) => id as string);
  return {
    add: (g: Fresh) =>
      db.prepare(`
        INSERT INTO giveaway (guild_id, number, prize, description, image, winners, host_id, channel_id, created_at, ends_at)
        SELECT ?1, COALESCE(MAX(number), 0) + 1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 FROM giveaway WHERE guild_id = ?1 RETURNING *`)
        .get(g.guild_id, g.prize, g.description, g.image, g.winners, g.host_id, g.channel_id, g.created_at, g.ends_at) as unknown as Giveaway,
    drop(guildId: string, number: number) {
      for (const table of ['giveaway_entry', 'giveaway']) db.prepare(`DELETE FROM ${table} WHERE guild_id = ? AND number = ?`).run(guildId, number);
    },
    posted: (guildId: string, number: number, messageId: string) => void db.prepare('UPDATE giveaway SET message_id = ? WHERE guild_id = ? AND number = ?').run(messageId, guildId, number),
    get: (guildId: string, number: number) => db.prepare('SELECT * FROM giveaway WHERE guild_id = ? AND number = ?').get(guildId, number) as unknown as Giveaway | undefined,
    /** The newest first. */
    list: (guildId: string, limit: number) => db.prepare('SELECT * FROM giveaway WHERE guild_id = ? AND message_id IS NOT NULL ORDER BY number DESC LIMIT ?').all(guildId, limit) as unknown as Giveaway[],
    due: (guildId: string, now: number) => db.prepare("SELECT * FROM giveaway WHERE status = 'open' AND ends_at <= ? AND guild_id = ? AND message_id IS NOT NULL").all(now, guildId) as unknown as Giveaway[],
    setStatus: (guildId: string, number: number, status: Status, endsAt: number | null) => void db.prepare('UPDATE giveaway SET status = ?, ends_at = ? WHERE guild_id = ? AND number = ?').run(status, endsAt, guildId, number),

    /** False if they were in it already. */
    join: (guildId: string, number: number, userId: string, now = Date.now()) => db.prepare('INSERT OR IGNORE INTO giveaway_entry (guild_id, number, user_id, at) VALUES (?, ?, ?, ?)').run(guildId, number, userId, now).changes > 0,
    leave: (guildId: string, number: number, userId: string) => db.prepare('DELETE FROM giveaway_entry WHERE guild_id = ? AND number = ? AND user_id = ? AND won = 0').run(guildId, number, userId).changes > 0,
    count: (guildId: string, number: number) => db.prepare('SELECT COUNT(*) AS n FROM giveaway_entry WHERE guild_id = ? AND number = ?').get(guildId, number)!.n as number,
    entrants: (guildId: string, number: number, limit: number) => ids('ORDER BY at, user_id LIMIT ?', guildId, number, limit),
    /** Whoever hasn't won before. */
    candidates: (guildId: string, number: number) => ids('AND won = 0', guildId, number),
    winners: (guildId: string, number: number) => ids('AND won = 1 ORDER BY at, user_id', guildId, number),
    mark: (guildId: string, number: number, userId: string, won: 1 | 2) => void db.prepare('UPDATE giveaway_entry SET won = ? WHERE guild_id = ? AND number = ? AND user_id = ?').run(won, guildId, number, userId),
  };
};
