import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { backUp } from '../src/core/backup.ts';
import { modules } from '../src/core/modules.ts';
import { openStore } from '../src/core/store.ts';
import { feature } from './fake.ts';

test('one backup a day, the last seven are kept, and one can be used as the database', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'bot-'));
  const path = join(folder, 'bot.db');
  const store = openStore(path, modules);
  const day = (n: number) => new Date(Date.UTC(2026, 11, n, 5));
  for (let n = 1; n <= 9; n++) {
    store.save('1', feature('roll'), { enabled: true, settings: { sides: n } });
    await backUp(store.db, path, day(n));
  }
  store.save('1', feature('roll'), { enabled: true, settings: { sides: 99 } });
  await backUp(store.db, path, day(9));
  writeFileSync(join(folder, 'backups', 'mine.db'), '');
  await backUp(store.db, path, day(10));
  store.close();
  const kept = readdirSync(join(folder, 'backups')).sort();
  assert.deepEqual(kept, [4, 5, 6, 7, 8, 9, 10].map((n) => `bot-2026-12-${String(n).padStart(2, '0')}.db`).concat('mine.db'));
  const restored = openStore(join(folder, 'backups', 'bot-2026-12-09.db'), modules);
  assert.equal(restored.get('1', feature('roll')).settings.sides, 9, 'the first one of a day stays');
  assert.equal(new DatabaseSync(join(folder, 'backups', 'bot-2026-12-09.db')).prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok');
  restored.close();
});
