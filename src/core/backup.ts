import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup, type DatabaseSync } from 'node:sqlite';
import { done } from './output.ts';

const KEPT = 7;
const NAME = /^bot-\d{4}-\d\d-\d\d\.db$/;

/** Copies the database into the folder next to it once a day, and drops all but the last seven. `db` has to be open on `path`. */
export async function backUp(db: DatabaseSync, path: string, now = new Date()) {
  const folder = join(dirname(path), 'backups');
  const file = join(folder, `bot-${now.toISOString().slice(0, 10)}.db`);
  if (existsSync(file)) return;
  mkdirSync(folder, { recursive: true });
  // Under another name until it's complete, so half a copy never passes for a backup.
  const unfinished = `${file}.part`;
  rmSync(unfinished, { force: true });
  await backup(db, unfinished, { rate: 1000 });
  renameSync(unfinished, file);
  const old = readdirSync(folder).filter((name) => NAME.test(name)).sort().slice(0, -KEPT);
  for (const name of old) rmSync(join(folder, name));
  done('Backup', `Saved to ${file}`);
}
