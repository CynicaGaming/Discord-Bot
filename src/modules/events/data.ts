import type { Store } from '../../core/store.ts';

/** An event that repeats is one row that moves on to the next date. */
export const tables = `
  CREATE TABLE IF NOT EXISTS event (
    guild_id    TEXT NOT NULL,
    number      INTEGER NOT NULL,
    name        TEXT NOT NULL,
    description TEXT NOT NULL,
    location    TEXT NOT NULL,
    image       TEXT NOT NULL,
    positions   TEXT NOT NULL,
    starts_at   INTEGER NOT NULL,
    length      INTEGER NOT NULL,
    unit        TEXT NOT NULL,
    ends_at     INTEGER NOT NULL,
    repeats     TEXT NOT NULL,
    month_day   INTEGER NOT NULL,
    limited     INTEGER NOT NULL,
    host_id     TEXT NOT NULL,
    channel_id  TEXT NOT NULL,
    message_id  TEXT,
    native_id   TEXT,
    reminded    INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'open',
    PRIMARY KEY (guild_id, number)
  );
  CREATE INDEX IF NOT EXISTS event_time ON event (status, guild_id);
  CREATE TABLE IF NOT EXISTS event_signup (
    guild_id TEXT NOT NULL,
    number   INTEGER NOT NULL,
    user_id  TEXT NOT NULL,
    answer   TEXT NOT NULL,
    position TEXT NOT NULL,
    at       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, number, user_id)
  )`;

/** limit: 0 for none. */
export interface Position {
  name: string;
  limit: number;
}
export interface Event {
  guild_id: string;
  number: number;
  name: string;
  description: string;
  location: string;
  image: string;
  /** Without any, everyone signs up as Going. */
  positions: Position[];
  starts_at: number;
  length: number;
  unit: string;
  ends_at: number;
  repeats: string;
  month_day: number;
  limited: number;
  host_id: string;
  channel_id: string;
  message_id: string | null;
  native_id: string | null;
  reminded: number;
  status: 'open' | 'done' | 'cancelled';
}
export type Answer = 'yes' | 'maybe' | 'no';
/** position: '' if the event has none. */
export interface SignUp {
  user_id: string;
  answer: Answer;
  position: string;
}

const COLUMNS = ['name', 'description', 'location', 'image', 'positions', 'starts_at', 'length', 'unit', 'ends_at', 'repeats', 'month_day', 'limited', 'host_id', 'channel_id', 'message_id', 'native_id', 'reminded', 'status'] as const;
const read = (row: any): Event => ({ ...row, positions: JSON.parse(row.positions) });
const write = (value: unknown) => (Array.isArray(value) ? JSON.stringify(value) : value) as string | number | null;

export const events = ({ db }: Store) => ({
  add: (guildId: string, e: Omit<Event, 'guild_id' | 'number' | 'message_id' | 'native_id' | 'status'>): Event => {
    const keys = COLUMNS.filter((key) => key in e);
    return read(db.prepare(`INSERT INTO event (guild_id, number, ${keys.join(', ')}) SELECT ?, (SELECT COALESCE(MAX(number), 0) + 1 FROM event WHERE guild_id = ?), ${keys.map(() => '?').join(', ')} RETURNING *`).get(guildId, guildId, ...keys.map((key) => write((e as any)[key]))));
  },
  change(guildId: string, number: number, to: Partial<Event>) {
    const keys = COLUMNS.filter((key) => key in to);
    db.prepare(`UPDATE event SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE guild_id = ? AND number = ?`).run(...keys.map((key) => write(to[key])), guildId, number);
  },
  drop(guildId: string, number: number) {
    for (const table of ['event_signup', 'event']) db.prepare(`DELETE FROM ${table} WHERE guild_id = ? AND number = ?`).run(guildId, number);
  },
  get(guildId: string, number: number) {
    const row = db.prepare('SELECT * FROM event WHERE guild_id = ? AND number = ?').get(guildId, number);
    return row && read(row);
  },
  /** Those to come first, the next one on top, and then the past ones, the latest on top. */
  list: (guildId: string, limit: number) => db.prepare("SELECT * FROM event WHERE guild_id = ? ORDER BY status <> 'open', CASE status WHEN 'open' THEN starts_at ELSE -starts_at END LIMIT ?").all(guildId, limit).map(read),
  open: (guildId: string) => db.prepare("SELECT * FROM event WHERE status = 'open' AND guild_id = ?").all(guildId).map(read),

  /** Whoever changes only their answer's details keeps their place in line. */
  sign: (guildId: string, number: number, userId: string, answer: Answer, position: string, now: number) => void db.prepare('INSERT OR REPLACE INTO event_signup VALUES (?, ?, ?, ?, ?, ?)').run(guildId, number, userId, answer, position, now),
  leave: (guildId: string, number: number, userId: string) => db.prepare('DELETE FROM event_signup WHERE guild_id = ? AND number = ? AND user_id = ?').run(guildId, number, userId).changes > 0,
  clear: (guildId: string, number: number) => void db.prepare('DELETE FROM event_signup WHERE guild_id = ? AND number = ?').run(guildId, number),
  /** In the order they signed up. */
  signUps: (guildId: string, number: number) => db.prepare('SELECT user_id, answer, position FROM event_signup WHERE guild_id = ? AND number = ? ORDER BY at, rowid').all(guildId, number) as unknown as SignUp[],
});
