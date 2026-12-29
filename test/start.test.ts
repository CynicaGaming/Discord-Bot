import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const WORKS = "require('node:fs').writeFileSync(process.env.WORKS_FILE, '');";

test('an update that never gets to Discord is taken back', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'start-'));
  t.after(() => rmSync(root, { recursive: true }));
  const [data, image, bin] = ['data', 'image', 'bin'].map((name) => join(root, name));
  for (const folder of [data, join(image, 'src'), bin]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(image, 'src/index.ts'), "console.log('IMAGE')");
  // The real script, with other folders, and stand-ins for the download and the install.
  const script = readFileSync(new URL('../start.sh', import.meta.url), 'utf8').replaceAll('/data', data).replaceAll('/app', image);
  for (const [name, text] of [['wget', `cp ${root}/main.tgz new.tgz`], ['npm', 'exit 0'], ['sleep', 'exit 0']]) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const release = (name: string, code: string) => {
    rmSync(join(root, 'main'), { recursive: true, force: true });
    mkdirSync(join(root, 'main/src'), { recursive: true });
    writeFileSync(join(root, 'main/src/index.ts'), `console.log('${name}'); ${code}`);
    execFileSync('tar', ['czf', join(root, 'main.tgz'), '-C', root, 'main']);
  };
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const start = () => /^[A-Z]$|^IMAGE$/m.exec(spawnSync('sh', ['-c', script], { env: { ...env, PATH: `${bin}:${dirname(process.execPath)}:${env.PATH}`, UPDATE_URL: 'x' }, encoding: 'utf8' }).stdout)?.[0];

  release('A', WORKS);
  assert.equal(start(), 'A');
  release('B', "throw new Error('only when it is live')");
  assert.equal(start(), 'B', 'its tests pass, so it gets a try');
  assert.deepEqual([start(), start()], ['A', 'A'], 'the one before, and B is not tried again');
  release('C', WORKS);
  assert.deepEqual([start(), start()], ['C', 'C'], 'the next one is');
  assert.ok(!existsSync(join(data, 'old')));

  // An outage: neither can start, so the update isn't to blame.
  release('D', '');
  assert.deepEqual([start(), start()], ['D', 'C']);
  rmSync(join(data, 'works'));
  assert.equal(start(), 'D');
  // After a day, a skipped one gets another try.
  assert.equal(start(), 'C');
  const old = new Date(Date.now() - 25 * 3_600_000);
  utimesSync(join(data, 'skipped'), old, old);
  assert.equal(start(), 'D');
});
