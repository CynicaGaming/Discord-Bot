import type { Store } from '../../core/store.ts';

/** Only parties that are still open. */
export const tables = `
  CREATE TABLE IF NOT EXISTS lfg_party (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    name       TEXT NOT NULL,
    size       INTEGER NOT NULL,
    members    TEXT NOT NULL,
    channel_id TEXT,
    message_id TEXT,
    created_at INTEGER NOT NULL
  )`;

/** members: in the order they joined. The first one leads. */
export type Party = { id: number; guild_id: string; name: string; size: number; members: string[]; channel_id: string | null; message_id: string | null; created_at: number };

const read = (row: any): Party => ({ ...row, members: JSON.parse(row.members) });

export const parties = ({ db }: Store) => ({
  add: (guildId: string, name: string, size: number, leader: string, now = Date.now()) =>
    read(db.prepare('INSERT INTO lfg_party (guild_id, name, size, members, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *').get(guildId, name, size, JSON.stringify([leader]), now)),
  get(guildId: string, id: number) {
    const row = db.prepare('SELECT * FROM lfg_party WHERE guild_id = ? AND id = ?').get(guildId, id);
    return row && read(row);
  },
  all: () => db.prepare('SELECT * FROM lfg_party').all().map(read),
  fill: (id: number, members: string[]) => void db.prepare('UPDATE lfg_party SET members = ? WHERE id = ?').run(JSON.stringify(members), id),
  posted: (id: number, channelId: string, messageId: string) => void db.prepare('UPDATE lfg_party SET channel_id = ?, message_id = ? WHERE id = ?').run(channelId, messageId, id),
  drop: (id: number) => void db.prepare('DELETE FROM lfg_party WHERE id = ?').run(id),
});
