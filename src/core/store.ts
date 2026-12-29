import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { GuildMember } from 'discord.js';
import { linkTable } from './export.ts';
import { peopleTable } from './people.ts';
import { moveStaff } from './staff.ts';
import type { AnyModule, Field, Fields } from './module.ts';
import { filesIn } from './vault.ts';

export type Value = string | number | boolean | null | string[] | [number, number][] | Settings[];

export interface Settings {
  [key: string]: Value;
}

export interface ModuleState {
  enabled: boolean;
  settings: Settings;
}

export type Store = ReturnType<typeof openStore>;

/** Whose settings something is. Members' own are kept like a server's, under a name that no server can have. */
export const personOf = (userId: string) => `user:${userId}`;

type Kept = Pick<AnyModule, 'id' | 'settings' | 'upgrade'>;

const emptyValue = (field: Field): Value =>
  'default' in field ? field.default : ['roles', 'channels', 'members', 'list', 'curve'].includes(field.type) ? [] : null;

/** Puts defaults under saved settings, so a setting added later works for servers that saved before it existed. */
export function withDefaults(fields: Fields, saved: Settings = {}): Settings {
  const settings: Settings = { ...saved };
  for (const [key, field] of Object.entries(fields)) {
    settings[key] ??= emptyValue(field);
    if (field.type === 'list') settings[key] = (settings[key] as Settings[]).map((item) => withDefaults(field.fields, item));
  }
  return settings;
}

/** So that nobody changes the copy that everyone else reads. */
function freeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

/** Locks and unlocks what members wrote, which Discord wants encrypted. With another secret, old text can't be read. */
function lockWith(secret: string) {
  const keyFor = (what: string) => Buffer.from(hkdfSync('sha256', secret, '', what, 32));
  const key = keyFor('message text');
  return {
    keyFor,
    seal(text: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const locked = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), locked]);
    },
    unseal(sealed: Uint8Array | null) {
      if (!sealed) return null;
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12)).setAuthTag(sealed.subarray(12, 28));
        return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
      } catch {
        return null;
      }
    },
  };
}

/** secret: anything that stays the same between starts and isn't in the database. */
export function openStore(path: string, modules: AnyModule[], secret = '') {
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
    CREATE INDEX IF NOT EXISTS log_entry_guild ON log_entry (guild_id, id);
    CREATE INDEX IF NOT EXISTS log_entry_at ON log_entry (guild_id, at)`);
  // The first version had no levels, the next no text.
  const columns = db.prepare('PRAGMA table_info(log_entry)').all().map((column) => column.name);
  if (!columns.includes('text')) db.exec('ALTER TABLE log_entry ADD COLUMN text BLOB');
  if (!columns.includes('level')) {
    db.exec("ALTER TABLE log_entry ADD COLUMN level INTEGER NOT NULL DEFAULT 1; UPDATE log_entry SET level = 3 WHERE title = 'Something Went Wrong'");
  }
  // What these were called before modules were said to be installed.
  db.exec("UPDATE log_entry SET title = IIF(title = 'Turned On', 'Installed', 'Uninstalled') WHERE title IN ('Turned On', 'Turned Off')");
  db.exec('CREATE INDEX IF NOT EXISTS log_entry_level ON log_entry (guild_id, level, id)');
  const lock = lockWith(secret);
  // So that a search can look inside.
  db.function('unseal', (sealed) => lock.unseal(sealed as Uint8Array | null));
  db.exec(linkTable);
  db.exec(peopleTable);
  for (const module of modules) if (module.tables) db.exec(module.tables);
  moveStaff(db);
  bringUpToDate(db, modules);
  const select = db.prepare('SELECT enabled, settings FROM module_state WHERE guild_id = ? AND module_id = ?');
  const upsert = db.prepare('INSERT OR REPLACE INTO module_state VALUES (?, ?, ?, ?)');
  const selectImage = db.prepare('SELECT png FROM image WHERE guild_id = ? AND hash = ?');
  const insertImage = db.prepare('INSERT OR IGNORE INTO image VALUES (?, ?, ?)');
  // An image is in use when any of the server's settings mentions its hash.
  const pruneImages = db.prepare(`
    DELETE FROM image WHERE guild_id = ?1 AND hash NOT IN (SELECT value FROM json_each(?2)) AND NOT EXISTS (
      SELECT 1 FROM module_state WHERE guild_id = ?1 AND instr(settings, image.hash))`);

  /** The latest uploads, which may not be saved yet: a page can have more than one picture. */
  const uploads = new Map<string, string[]>();

  /** Every module looks at its settings for every message, so they are kept as they come out of the database. */
  const known = new Map<string, Map<Kept, ModuleState>>();

  const store = {
    /** Next to the database, but not in it: every backup would hold them all. */
    files: filesIn(path === ':memory:' ? join(tmpdir(), `bot-files-${process.pid}`) : join(dirname(path), 'files'), lock.keyFor('files')),
    /** What the modules are called, by their id. */
    names: Object.fromEntries(modules.map((m) => [m.id, m.name])) as Record<string, string>,
    get(guildId: string, module: Kept): ModuleState {
      const found = known.get(guildId)?.get(module);
      if (found) return found;
      const row = select.get(guildId, module.id);
      const parsed = row && JSON.parse(row.settings as string);
      const saved = parsed && module.upgrade ? module.upgrade(parsed) : parsed;
      const state = freeze({ enabled: !!row?.enabled, settings: withDefaults(module.settings, structuredClone(saved)) });
      if (!known.has(guildId)) known.set(guildId, new Map());
      known.get(guildId)!.set(module, state);
      return state;
    },
    save(guildId: string, module: Pick<AnyModule, 'id'>, state: ModuleState) {
      upsert.run(guildId, module.id, state.enabled ? 1 : 0, JSON.stringify(state.settings));
      known.delete(guildId);
    },

    image: (guildId: string, hash: string | null) =>
      hash ? (selectImage.get(guildId, hash)?.png as Uint8Array | undefined) : undefined,
    /** Stores an image and drops the server's unused ones. Returns the value for an image setting. */
    saveImage(guildId: string, png: Uint8Array) {
      const hash = createHash('sha256').update(png).digest('hex');
      insertImage.run(guildId, hash, png);
      uploads.set(guildId, [...(uploads.get(guildId) ?? []).filter((h) => h !== hash), hash].slice(-4));
      pruneImages.run(guildId, JSON.stringify(uploads.get(guildId)));
      return hash;
    },
    /** Drops images that no saved setting uses. */
    dropImages(guildId: string) {
      uploads.delete(guildId);
      pruneImages.run(guildId, '[]');
    },

    /** What the features that are on know about a member. */
    facts(member: GuildMember): Record<string, string> {
      return Object.assign({}, ...modules.map((module) => {
        if (!module.facts) return {};
        const { enabled, settings } = store.get(member.guild.id, module);
        return enabled ? module.facts({ settings, store }, member) : {};
      }));
    },

    /** What they know about how a new member got here. */
    async joined(member: GuildMember): Promise<Record<string, string>> {
      const known = await Promise.all(modules.map(async (module) => {
        const { enabled, settings } = store.get(member.guild.id, module);
        return enabled ? module.joined?.({ settings, store }, member) : {};
      }));
      return Object.assign({}, ...known);
    },

    /** Why one of the modules that are on won't have a member's text posted, or null. */
    refusal(member: GuildMember, channelId: string, text: string): string | null {
      for (const module of modules) {
        const { enabled, settings } = store.get(member.guild.id, module);
        const reason = enabled ? module.refuses?.({ settings, store }, member, channelId, text) : null;
        if (reason) return reason;
      }
      return null;
    },

    /** Whether any of a server's settings has this id in it. */
    mentions: (guildId: string, id: string) => !!db.prepare('SELECT 1 FROM module_state WHERE guild_id = ? AND instr(settings, ?)').get(guildId, `"${id}"`),

    ...lock,
    /** For a module's own tables. */
    db,
    close: () => db.close(),
  };
  return store;
}

/** Once for each database: what was saved before there was a default embed color, and before the bot's look had a page of its own. */
function bringUpToDate(db: DatabaseSync, modules: AnyModule[]) {
  if (db.prepare('PRAGMA user_version').get()!.user_version) return;
  /** The color that every embed used to start with stood for no choice at all. */
  const clear = (fields: Fields, values: Record<string, any>) => {
    for (const [key, field] of Object.entries(fields)) {
      if (field.type === 'list') for (const item of values[key] ?? []) clear(field.fields, item);
      else if (field.type === 'color' && field.embed && !field.default && values[key] === '#f2b84b') values[key] = '';
    }
  };
  const write = db.prepare('INSERT OR REPLACE INTO module_state VALUES (?, ?, ?, ?)');
  db.exec('BEGIN');
  try {
    for (const { guild_id, module_id, enabled, settings } of db.prepare('SELECT * FROM module_state').all() as any[]) {
      const values = JSON.parse(settings);
      clear(modules.find((m) => m.id === module_id)?.settings ?? {}, values);
      if (module_id === 'dashboard') {
        const look = Object.entries(values).filter(([key]) => key.startsWith('bot'));
        if (look.length) write.run(guild_id, 'bot', 1, JSON.stringify(Object.fromEntries(look)));
        for (const [key] of look) delete values[key];
      }
      write.run(guild_id, module_id, enabled, JSON.stringify(values));
    }
    db.exec('PRAGMA user_version = 1; COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
