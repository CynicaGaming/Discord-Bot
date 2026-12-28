import { DatabaseSync } from 'node:sqlite';
import type { AnyModule, Field } from './module.ts';

export interface ModuleState {
  enabled: boolean;
  settings: Record<string, string | number | boolean | null>;
}

export type Store = ReturnType<typeof openStore>;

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
    )`);
  const select = db.prepare('SELECT enabled, settings FROM module_state WHERE guild_id = ? AND module_id = ?');
  const upsert = db.prepare('INSERT OR REPLACE INTO module_state VALUES (?, ?, ?, ?)');

  return {
    get(guildId: string, module: AnyModule): ModuleState {
      const row = select.get(guildId, module.id);
      const settings: ModuleState['settings'] = {};
      for (const [key, field] of Object.entries<Field>(module.settings)) {
        settings[key] = 'default' in field ? field.default : null;
      }
      // Defaults go underneath, so a setting added later works for servers that saved before it existed.
      return { enabled: !!row?.enabled, settings: { ...settings, ...(row && JSON.parse(row.settings as string)) } };
    },
    save(guildId: string, module: AnyModule, state: ModuleState) {
      upsert.run(guildId, module.id, state.enabled ? 1 : 0, JSON.stringify(state.settings));
    },
    close: () => db.close(),
  };
}
