import type { Store } from '../../core/store.ts';

/**
 * Unlike in the logs, texts aren't encrypted here: every member may read them, and a new client secret would lose them all.
 * Numbers of deleted quotes are used again. rowid says which was added last.
 */
export const tables = `
  CREATE TABLE IF NOT EXISTS quote (
    guild_id    TEXT NOT NULL,
    number      INTEGER NOT NULL,
    text        TEXT,
    author_id   TEXT,
    author_name TEXT NOT NULL,
    by_id       TEXT NOT NULL,
    by_name     TEXT NOT NULL,
    at          INTEGER NOT NULL,
    PRIMARY KEY (guild_id, number)
  );
  -- Deleted quotes used to stay without their words, to keep their numbers.
  DELETE FROM quote WHERE text IS NULL`;

/** Who said it. Someone who was only typed as a name has no id. */
export type Author = { author_id: string | null; author_name: string };
/** at: when it was said. */
export type Quote = Author & { number: number; text: string; by_id: string; by_name: string; at: number };

/** How many are read at once on the website. */
const PAGE = 30;

export const quotes = ({ db }: Store) => ({
  add: (guildId: string, { text, author_id, author_name, by_id, by_name, at }: Omit<Quote, 'number'>) =>
    db
      // The lowest number that is free: 1, or one that comes after a quote.
      .prepare(`
        INSERT INTO quote SELECT ?1, MIN(n), ?2, ?3, ?4, ?5, ?6, ?7
        FROM (SELECT 1 AS n UNION ALL SELECT number + 1 FROM quote WHERE guild_id = ?1)
        WHERE n NOT IN (SELECT number FROM quote WHERE guild_id = ?1) RETURNING *`)
      .get(guildId, text, author_id, author_name, by_id, by_name, at) as unknown as Quote,
  count: (guildId: string) => db.prepare('SELECT COUNT(*) AS n FROM quote WHERE guild_id = ?').get(guildId)!.n as number,
  get: (guildId: string, number: number) => db.prepare('SELECT * FROM quote WHERE guild_id = ? AND number = ?').get(guildId, number) as unknown as Quote | undefined,
  random: (guildId: string) => db.prepare('SELECT * FROM quote WHERE guild_id = ? ORDER BY RANDOM() LIMIT 1').get(guildId) as unknown as Quote | undefined,
  /** The closest one from this number on, or back. */
  near: (guildId: string, number: number, back: boolean) =>
    db.prepare(`SELECT * FROM quote WHERE guild_id = ? AND number ${back ? '<=' : '>='} ? ORDER BY number ${back ? 'DESC' : ''} LIMIT 1`).get(guildId, number) as unknown as Quote | undefined,
  edit: (guildId: string, number: number, text: string, { author_id, author_name }: Author, at: number) =>
    void db.prepare('UPDATE quote SET text = ?, author_id = ?, author_name = ?, at = ? WHERE guild_id = ? AND number = ?').run(text, author_id, author_name, at, guildId, number),
  drop: (guildId: string, number: number) => void db.prepare('DELETE FROM quote WHERE guild_id = ? AND number = ?').run(guildId, number),
  /** The newest first. With a search, those with it in their text or in the name of whoever said it. */
  find(guildId: string, search: string, skip: number, take = PAGE) {
    const found = "FROM quote WHERE guild_id = ?1 AND (?2 = '' OR instr(lower(text), lower(?2)) OR instr(lower(author_name), lower(?2)))";
    return {
      total: db.prepare(`SELECT COUNT(*) AS n ${found}`).get(guildId, search)!.n as number,
      quotes: db.prepare(`SELECT * ${found} ORDER BY rowid DESC LIMIT ?4 OFFSET ?3`).all(guildId, search, skip, take) as unknown as Quote[],
    };
  },
});
