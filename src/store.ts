import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { AnyModule, Field } from './module.ts';

export type Value = string | number | boolean | null | string[];

export interface ModuleState {
  enabled: boolean;
  settings: Record<string, Value>;
}

export type Store = ReturnType<typeof openStore>;

const emptyValue = (field: Field): Value =>
  'default' in field ? field.default : field.type === 'roles' ? [] : null;

export function openStore(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS module_state (
      guild_id  TEXT NOT NULL,
      module_id TEXT NOT NULL,
      enabled   INTEGER NOT NULL,
      settings  TEXT NOT NULL,
      PRIMARY KEY (guild_id, module_id)
    );
    CREATE TABLE IF NOT EXISTS image (
      guild_id TEXT NOT NULL,
      hash     TEXT NOT NULL,
      png      BLOB NOT NULL,
      PRIMARY KEY (guild_id, hash)
    );
    -- due is null while the member still has to accept the server's rules.
    CREATE TABLE IF NOT EXISTS pending_role (
      guild_id TEXT NOT NULL,
      user_id  TEXT NOT NULL,
      due      INTEGER,
      PRIMARY KEY (guild_id, user_id)
    )`);
  const select = db.prepare('SELECT enabled, settings FROM module_state WHERE guild_id = ? AND module_id = ?');
  const upsert = db.prepare('INSERT OR REPLACE INTO module_state VALUES (?, ?, ?, ?)');
  const selectImage = db.prepare('SELECT png FROM image WHERE guild_id = ? AND hash = ?');
  const insertImage = db.prepare('INSERT OR IGNORE INTO image VALUES (?, ?, ?)');
  // An image is in use when any of the server's settings mentions its hash.
  const pruneImages = db.prepare(`
    DELETE FROM image WHERE guild_id = ?1 AND hash <> ?2 AND NOT EXISTS (
      SELECT 1 FROM module_state WHERE guild_id = ?1 AND instr(settings, image.hash))`);
  const upsertPending = db.prepare('INSERT OR REPLACE INTO pending_role VALUES (?, ?, ?)');
  const selectPending = db.prepare('SELECT 1 FROM pending_role WHERE guild_id = ? AND user_id = ? AND due IS NULL');
  const deletePending = db.prepare('DELETE FROM pending_role WHERE guild_id = ? AND user_id = ?');
  const selectDue = db.prepare('SELECT guild_id AS guildId, user_id AS userId FROM pending_role WHERE due <= ? LIMIT 100');

  return {
    get(guildId: string, module: AnyModule): ModuleState {
      const row = select.get(guildId, module.id);
      const defaults = Object.fromEntries(
        Object.entries<Field>(module.settings).map(([key, field]) => [key, emptyValue(field)]),
      );
      // Defaults go underneath, so a setting added later works for servers that saved before it existed.
      return { enabled: !!row?.enabled, settings: { ...defaults, ...(row && JSON.parse(row.settings as string)) } };
    },
    save(guildId: string, module: AnyModule, state: ModuleState) {
      upsert.run(guildId, module.id, state.enabled ? 1 : 0, JSON.stringify(state.settings));
    },

    image: (guildId: string, hash: string | null) =>
      hash ? (selectImage.get(guildId, hash)?.png as Uint8Array | undefined) : undefined,
    /** Stores an image and drops the server's unused ones. Returns the value for an image setting. */
    saveImage(guildId: string, png: Uint8Array) {
      const hash = createHash('sha256').update(png).digest('hex');
      insertImage.run(guildId, hash, png);
      pruneImages.run(guildId, hash);
      return hash;
    },

    /** Remembers that a member is owed roles: at a time, or once they accept the rules (null). */
    oweRoles: (guildId: string, userId: string, due: number | null) => void upsertPending.run(guildId, userId, due),
    awaitsRules: (guildId: string, userId: string) => !!selectPending.get(guildId, userId),
    settleRoles: (guildId: string, userId: string) => void deletePending.run(guildId, userId),
    dueRoles: (now: number) => selectDue.all(now) as { guildId: string; userId: string }[],

    close: () => db.close(),
  };
}
