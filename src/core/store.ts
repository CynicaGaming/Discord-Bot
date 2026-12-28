import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { GuildMember } from 'discord.js';
import type { AnyModule, Field, Fields } from './module.ts';

export type Value = string | number | boolean | null | string[] | Settings[];

export interface Settings {
  [key: string]: Value;
}

export interface ModuleState {
  enabled: boolean;
  settings: Settings;
}

export type Store = ReturnType<typeof openStore>;

const emptyValue = (field: Field): Value =>
  'default' in field ? field.default : ['roles', 'channels', 'members', 'list'].includes(field.type) ? [] : null;

/** Puts defaults under saved settings, so a setting added later works for servers that saved before it existed. */
export function withDefaults(fields: Fields, saved: Settings = {}): Settings {
  const settings: Settings = { ...saved };
  for (const [key, field] of Object.entries(fields)) {
    settings[key] ??= emptyValue(field);
    if (field.type === 'list') settings[key] = (settings[key] as Settings[]).map((item) => withDefaults(field.fields, item));
  }
  return settings;
}

export function openStore(path: string, modules: AnyModule[]) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    -- Safe with WAL. A power cut may lose the last moments, but the bot doesn't wait for the disk at every message.
    PRAGMA synchronous = NORMAL;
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
    CREATE TABLE IF NOT EXISTS log_entry (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id     TEXT NOT NULL,
      at           INTEGER NOT NULL,
      module_id    TEXT NOT NULL,
      title        TEXT NOT NULL,
      action       TEXT NOT NULL,
      user_id      TEXT,
      user_name    TEXT,
      channel_name TEXT
    );
    CREATE INDEX IF NOT EXISTS log_entry_guild ON log_entry (guild_id, id)`);
  // The first version had no levels.
  if (!db.prepare('PRAGMA table_info(log_entry)').all().some((column) => column.name === 'level')) {
    db.exec("ALTER TABLE log_entry ADD COLUMN level INTEGER NOT NULL DEFAULT 1; UPDATE log_entry SET level = 3 WHERE title = 'Something Went Wrong'");
  }
  db.exec('CREATE INDEX IF NOT EXISTS log_entry_level ON log_entry (guild_id, level, id)');
  for (const module of modules) if (module.tables) db.exec(module.tables);
  const select = db.prepare('SELECT enabled, settings FROM module_state WHERE guild_id = ? AND module_id = ?');
  const upsert = db.prepare('INSERT OR REPLACE INTO module_state VALUES (?, ?, ?, ?)');
  const selectImage = db.prepare('SELECT png FROM image WHERE guild_id = ? AND hash = ?');
  const insertImage = db.prepare('INSERT OR IGNORE INTO image VALUES (?, ?, ?)');
  // An image is in use when any of the server's settings mentions its hash.
  const pruneImages = db.prepare(`
    DELETE FROM image WHERE guild_id = ?1 AND hash <> ?2 AND NOT EXISTS (
      SELECT 1 FROM module_state WHERE guild_id = ?1 AND instr(settings, image.hash))`);

  const store = {
    get(guildId: string, module: AnyModule): ModuleState {
      const row = select.get(guildId, module.id);
      const parsed = row && JSON.parse(row.settings as string);
      const saved = parsed && module.upgrade ? module.upgrade(parsed) : parsed;
      return { enabled: !!row?.enabled, settings: withDefaults(module.settings, saved) };
    },
    save(guildId: string, module: Pick<AnyModule, 'id'>, state: ModuleState) {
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

    /** What the features that are on know about a member. */
    facts(member: GuildMember): Record<string, string> {
      return Object.assign({}, ...modules.map((module) => {
        if (!module.facts) return {};
        const { enabled, settings } = store.get(member.guild.id, module);
        return enabled ? module.facts({ settings, store }, member) : {};
      }));
    },

    /** For a module's own tables. */
    db,
    close: () => db.close(),
  };
  return store;
}
