import type { Store } from '../../core/store.ts';

/**
 * An act is one raid, or one person who was stopped. protection_done says what was done to whom, for Undo.
 * dry: found in Log Only, so nothing was done.
 */
export const tables = `
  CREATE TABLE IF NOT EXISTS protection_act (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    at       INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS protection_done (
    act_id  INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    what    TEXT NOT NULL,
    roles   TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (act_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS protection_lockdown (
    guild_id     TEXT PRIMARY KEY,
    act_id       INTEGER NOT NULL,
    until        INTEGER NOT NULL,
    paused_until INTEGER,
    dry          INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS protection_panel (
    guild_id   TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL
  )`;

export type Done = { userId: string; what: 'none' | 'timeout' | 'kick' | 'ban' | 'roles'; roles: string[] };
export type Lockdown = { actId: number; until: number; pausedUntil: number | null; dry: number };
type Panel = { channel_id: string; message_id: string };

/** How long something can be undone. */
const KEPT = 30 * 86_400_000;

export const records = ({ db }: Store) => ({
  start: (guildId: string, now: number) => {
    db.prepare('DELETE FROM protection_done WHERE act_id IN (SELECT id FROM protection_act WHERE at < ?)').run(now - KEPT);
    db.prepare('DELETE FROM protection_act WHERE at < ?').run(now - KEPT);
    return db.prepare('INSERT INTO protection_act (guild_id, at) VALUES (?, ?) RETURNING id').get(guildId, now)!.id as number;
  },
  /** Whether it is this server's. The number comes from a button. */
  isOf: (guildId: string, actId: number) => !!db.prepare('SELECT 1 FROM protection_act WHERE id = ? AND guild_id = ?').get(actId, guildId),
  add: (actId: number, { userId, what, roles }: Done) => void db.prepare('INSERT OR REPLACE INTO protection_done VALUES (?, ?, ?, ?)').run(actId, userId, what, JSON.stringify(roles)),
  of: (actId: number) => (db.prepare('SELECT user_id AS userId, what, roles FROM protection_done WHERE act_id = ?').all(actId) as any[]).map((d): Done => ({ ...d, roles: JSON.parse(d.roles) })),
  remove: (actId: number, userId: string) => void db.prepare('DELETE FROM protection_done WHERE act_id = ? AND user_id = ?').run(actId, userId),
});

export const lockdowns = ({ db }: Store) => ({
  get: (guildId: string) => db.prepare('SELECT act_id AS actId, until, paused_until AS pausedUntil, dry FROM protection_lockdown WHERE guild_id = ?').get(guildId) as Lockdown | undefined,
  save: (guildId: string, { actId, until, pausedUntil, dry }: Lockdown) => void db.prepare('INSERT OR REPLACE INTO protection_lockdown VALUES (?, ?, ?, ?, ?)').run(guildId, actId, until, pausedUntil, dry),
  drop: (guildId: string) => void db.prepare('DELETE FROM protection_lockdown WHERE guild_id = ?').run(guildId),
});

export const panels = ({ db }: Store) => ({
  get: (guildId: string) => db.prepare('SELECT channel_id, message_id FROM protection_panel WHERE guild_id = ?').get(guildId) as Panel | undefined,
  save: (guildId: string, { channel_id, message_id }: Panel) => void db.prepare('INSERT OR REPLACE INTO protection_panel VALUES (?, ?, ?)').run(guildId, channel_id, message_id),
  drop: (guildId: string) => void db.prepare('DELETE FROM protection_panel WHERE guild_id = ?').run(guildId),
});
