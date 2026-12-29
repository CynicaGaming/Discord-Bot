import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { after, test } from 'node:test';
import { filesIn } from '../src/core/vault.ts';

const folder = mkdtempSync(join(tmpdir(), 'vault-'));
after(() => rmSync(folder, { recursive: true }));
async function* pieces(all: Buffer) {
  for (let i = 0; i < all.length; i += 70_000) yield all.subarray(i, i + 70_000);
}

test('files come back as they were, are locked on the disk, and half ones are never kept', async () => {
  const files = filesIn(folder, randomBytes(32));
  const big = Buffer.concat([Buffer.from('a secret start'), randomBytes(3_000_000)]);
  await files.save(['1', '2', '3'], pieces(big), big.length);
  const found = (await files.read(['1', '2', '3']))!;
  assert.equal(found.size, big.length);
  assert.ok((await buffer(found.stream)).equals(big));
  const path = join(folder, '1', '2', '3');
  assert.ok(!readFileSync(path).includes('a secret start'));

  await files.save(['1', '2', '4'], pieces(Buffer.alloc(0)), 0);
  assert.equal((await buffer((await files.read(['1', '2', '4']))!.stream)).length, 0);

  const locked = readFileSync(path);
  locked[500] ^= 1;
  writeFileSync(path, locked);
  await assert.rejects(buffer((await files.read(['1', '2', '3']))!.stream), 'changed by someone');

  async function* broken() {
    yield Buffer.from('half');
    throw new Error('The connection broke.');
  }
  await assert.rejects(files.save(['1', '2', '5'], broken(), 9), /broke/);
  await assert.rejects(files.save(['1', '2', '6'], pieces(big), 1e18), /almost full/);
  assert.deepEqual(readdirSync(join(folder, '1', '2')).sort(), ['3', '4']);
  assert.equal(await files.read(['1', '2', '9']), null);
  for (const place of [['..', '2'], ['1', 'x'], ['1', '']]) assert.throws(() => files.has(place), /Not a place/);
});
