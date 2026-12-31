import type { Store } from '../../core/store.ts';

/** What was picked for a poll is kept with it, so that changing the defaults never reveals an anonymous vote. */
export const tables = `
  CREATE TABLE IF NOT EXISTS poll (
    guild_id      TEXT NOT NULL,
    number        INTEGER NOT NULL,
    question      TEXT NOT NULL,
    description   TEXT NOT NULL,
    choices       TEXT NOT NULL,
    multiple      INTEGER NOT NULL,
    anonymous     INTEGER NOT NULL,
    hidden        INTEGER NOT NULL,
    allowed_roles TEXT NOT NULL,
    ignored_roles TEXT NOT NULL,
    host_id       TEXT NOT NULL,
    channel_id    TEXT NOT NULL,
    message_id    TEXT,
    status        TEXT NOT NULL DEFAULT 'open',
    created_at    INTEGER NOT NULL,
    ends_at       INTEGER,
    PRIMARY KEY (guild_id, number)
  );
  CREATE INDEX IF NOT EXISTS poll_end ON poll (status, ends_at);
  CREATE TABLE IF NOT EXISTS poll_vote (
    guild_id TEXT NOT NULL,
    number   INTEGER NOT NULL,
    user_id  TEXT NOT NULL,
    picks    TEXT NOT NULL,
    at       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, number, user_id)
  )`;

export interface Poll {
  guild_id: string;
  number: number;
  question: string;
  description: string;
  choices: string[];
  multiple: boolean;
  anonymous: boolean;
  /** Its results stay secret until it ends. */
  hidden: boolean;
  allowedRoles: string[];
  ignoredRoles: string[];
  host_id: string;
  channel_id: string;
  message_id: string | null;
  status: 'open' | 'done';
  created_at: number;
  ends_at: number | null;
}
/** voters: how many people voted. counts: how many of them picked each choice. */
export interface Tally {
  voters: number;
  counts: number[];
}

const read = ({ choices, multiple, anonymous, hidden, allowed_roles, ignored_roles, ...row }: any): Poll => ({
  ...row, choices: JSON.parse(choices), multiple: !!multiple, anonymous: !!anonymous, hidden: !!hidden, allowedRoles: JSON.parse(allowed_roles), ignoredRoles: JSON.parse(ignored_roles),
});

export const polls = ({ db }: Store) => ({
  add: (p: Omit<Poll, 'number' | 'message_id' | 'status'>) =>
    read(db.prepare(`
      INSERT INTO poll (guild_id, number, question, description, choices, multiple, anonymous, hidden, allowed_roles, ignored_roles, host_id, channel_id, created_at, ends_at)
      SELECT ?1, COALESCE(MAX(number), 0) + 1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13 FROM poll WHERE guild_id = ?1 RETURNING *`)
      .get(p.guild_id, p.question, p.description, JSON.stringify(p.choices), Number(p.multiple), Number(p.anonymous), Number(p.hidden), JSON.stringify(p.allowedRoles), JSON.stringify(p.ignoredRoles), p.host_id, p.channel_id, p.created_at, p.ends_at)),
  drop(guildId: string, number: number) {
    for (const table of ['poll_vote', 'poll']) db.prepare(`DELETE FROM ${table} WHERE guild_id = ? AND number = ?`).run(guildId, number);
  },
  posted: (guildId: string, number: number, messageId: string) => void db.prepare('UPDATE poll SET message_id = ? WHERE guild_id = ? AND number = ?').run(messageId, guildId, number),
  get(guildId: string, number: number) {
    const row = db.prepare('SELECT * FROM poll WHERE guild_id = ? AND number = ?').get(guildId, number);
    return row && read(row);
  },
  /** The newest first. */
  list: (guildId: string, limit: number) => db.prepare('SELECT * FROM poll WHERE guild_id = ? AND message_id IS NOT NULL ORDER BY number DESC LIMIT ?').all(guildId, limit).map(read),
  due: (guildId: string, now: number) => db.prepare("SELECT * FROM poll WHERE status = 'open' AND ends_at <= ? AND guild_id = ? AND message_id IS NOT NULL").all(now, guildId).map(read),
  close: (guildId: string, number: number, endsAt: number) => void db.prepare("UPDATE poll SET status = 'done', ends_at = ? WHERE guild_id = ? AND number = ?").run(endsAt, guildId, number),

  /** Takes the place of what they voted for before. */
  vote: (guildId: string, number: number, userId: string, picks: number[], now = Date.now()) => void db.prepare('INSERT OR REPLACE INTO poll_vote VALUES (?, ?, ?, ?, ?)').run(guildId, number, userId, JSON.stringify(picks), now),
  /** False if they hadn't voted. */
  unvote: (guildId: string, number: number, userId: string) => db.prepare('DELETE FROM poll_vote WHERE guild_id = ? AND number = ? AND user_id = ?').run(guildId, number, userId).changes > 0,
  tally({ guild_id, number, choices }: Poll): Tally {
    const counts = choices.map(() => 0);
    for (const { value, n } of db.prepare('SELECT value, COUNT(*) AS n FROM poll_vote, json_each(picks) WHERE guild_id = ? AND number = ? GROUP BY value').all(guild_id, number)) counts[value as number] = n as number;
    return { voters: db.prepare('SELECT COUNT(*) AS n FROM poll_vote WHERE guild_id = ? AND number = ?').get(guild_id, number)!.n as number, counts };
  },
  /** Who picked each choice, in the order they voted. Whoever calls this has to check that the poll isn't anonymous. */
  voters({ guild_id, number, choices }: Poll) {
    const who: string[][] = choices.map(() => []);
    for (const { user_id, value } of db.prepare('SELECT user_id, value FROM poll_vote, json_each(picks) WHERE guild_id = ? AND number = ? ORDER BY at, user_id').all(guild_id, number)) who[value as number].push(user_id as string);
    return who;
  },
});
