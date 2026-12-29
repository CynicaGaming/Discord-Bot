import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { promisify } from 'node:util';

// Nothing else reads these files, and one that can't be read leaves the whole website blank.
test("every script of the website can be read", async () => {
  const folder = new URL('../web/', import.meta.url);
  const scripts = readdirSync(folder).filter((name) => name.endsWith('.js'));
  assert.ok(scripts.length > 20);
  await Promise.all(scripts.map((name) => promisify(execFile)(process.execPath, ['--check', new URL(name, folder).pathname])));
});
