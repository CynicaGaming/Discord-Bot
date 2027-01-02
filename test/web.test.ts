import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { addressOf } from '../src/core/login.ts';
import { test } from 'node:test';
import { promisify } from 'node:util';

// Nothing else reads these files, and one that can't be read leaves the whole website blank.
test("every script of the website can be read", async () => {
  const folder = new URL('../web/', import.meta.url);
  const scripts = readdirSync(folder).filter((name) => name.endsWith('.js'));
  assert.ok(scripts.length > 20);
  await Promise.all(scripts.map((name) => promisify(execFile)(process.execPath, ['--check', new URL(name, folder).pathname])));
});

test('nobody can pass for another address with a header', () => {
  const from = (remoteAddress: string, headers: Record<string, string> = {}) => addressOf({ headers, socket: { remoteAddress } } as any);
  const made = { 'cf-connecting-ip': '9.9.9.9' };
  assert.equal(from('172.18.0.2', { 'x-forwarded-for': '8.8.4.4', ...made }), '8.8.4.4', 'not through Cloudflare');
  assert.equal(from('172.18.0.2', { 'x-forwarded-for': '1.2.3.4, 104.16.0.9', ...made }), '9.9.9.9', 'through Cloudflare');
  assert.equal(from('::ffff:172.18.0.2', { 'x-forwarded-for': '2606:4700::1', ...made }), '9.9.9.9');
  assert.equal(from('8.8.8.8', { 'x-forwarded-for': '1.1.1.1', ...made }), '8.8.8.8', 'nothing in front');
  assert.equal(from('172.18.0.2', { 'x-forwarded-for': '2a00:1:2:3:4:5:6:7' }), '2a00:1:2:3');
  assert.equal(from('172.18.0.2'), '172.18.0.2');
});

test('the website has one scale for text, except where it copies Discord', async () => {
  const css = await readFile(new URL('../web/style.css', import.meta.url), 'utf8');
  let section = '';
  const odd = css.split('\n').filter((line) => {
    section = /^\/\* -{5,} (.*?) -/.exec(line)?.[1] ?? section;
    return section !== 'The preview' && !line.includes('--d-') && !/^\s*--|@font-face/.test(line) && (/font-size: [\d.]+rem/.test(line) || /font-weight: [5-9]\d\d(?! 900)/.test(line));
  });
  assert.deepEqual(odd, []);
});
