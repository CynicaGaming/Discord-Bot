import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, SnowflakeUtil } from 'discord.js';
import { erase, hasWords, matches, picks } from '../src/core/messages.ts';

const say = (content: string, more: any = {}): any => ({
  content, attachments: new Collection(), author: { bot: false }, mentions: { users: new Collection(), roles: new Collection(), everyone: false }, ...more,
});
const kind = (kind: string, more: any = {}): any => ({ kind, words: '', sites: '', percent: 70, limit: 2, characters: 10, not: false, ...more });

test('words are found whole, in any spelling, and with stars in part', () => {
  const list = 'scam*\nbad phrase\n*coin\nx';
  for (const text of ['SCAM', 'scammers!', 'a Bad  phrase'.replace('  ', ' '), 'megacoin', 'sc\u200bam', 'ｓｃａｍ', 'scám', 'x?']) assert.ok(hasWords(text, list), text);
  for (const text of ['ascam', 'coins', 'bad phrases', 'box', '']) assert.ok(!hasWords(text, list), text);
  assert.ok(!hasWords('anything', '\n*\n  \n'), 'an entry without letters matches nothing');
  const started = Date.now();
  hasWords('a'.repeat(4000), '*a*a*a*a*a*b*\n'.repeat(300));
  assert.ok(Date.now() - started < 1000);
});

test('each kind of message is recognized', () => {
  const yes = (k: any, message: any) => assert.ok(matches(k, message), `${k.kind}: ${message.content}`);
  const no = (k: any, message: any) => assert.ok(!matches(k, message), `${k.kind}: ${message.content}`);
  const links = kind('links', { sites: 'youtube.com\nhttps://www.example.org/page' });
  yes(links, say('see https://evil.com'));
  yes(links, say('https://youtube.com.evil.com/x https://youtube.com'));
  yes(links, say('https://youtube.com@evil.com'));
  yes(links, say('https://notyoutube.com'));
  no(links, say('https://youtube.com/a http://m.youtube.com https://example.org'));
  yes(kind('invites'), say('join DISCORD.gg/abc'));
  yes(kind('invites'), say('', { messageSnapshots: new Collection([['1', { content: 'discord.com/invite/abc' }]]) }));
  no(kind('invites'), say('discord.gg is a site'));
  yes(kind('files'), say('', { attachments: new Collection([['1', {}]]) }));
  yes(kind('caps'), say('STOP SHOUTING now'));
  no(kind('caps'), say('OK LOL'));
  yes(kind('emoji'), say('👨‍👩‍👧 🇺🇸 <:pog:12>'));
  no(kind('emoji'), say('👨‍👩‍👧 1 2 3 # <:pog:12>'));
  yes(kind('lines'), say('a\nb\nc'));
  no(kind('lines'), say('a\nb'));
  yes(kind('length'), say('12345678901'));
  yes(kind('mentions'), say('', { mentions: { users: new Collection([['1', {}], ['2', {}]]), roles: new Collection(), everyone: true } }));
  yes(kind('bots'), say('', { author: { bot: true } }));
});

test('filters combine, and none means every message', () => {
  const rule = (matchAll: string, ...filters: any[]): any => ({ matchAll, filters });
  const caps = kind('caps');
  const noFile = kind('files', { not: true });
  assert.ok(picks(rule('all'), say('hi')) && picks(rule('any'), say('hi')));
  assert.ok(!picks(rule('all', caps, noFile), say('hi')) && picks(rule('any', caps, noFile), say('hi')));
  assert.ok(picks(rule('all', caps, noFile), say('SHOUTING LOUD')));
});

test('old messages are deleted one by one, and missing ones do not matter', async () => {
  const now = Date.now();
  const id = (daysAgo: number, i = 0) => SnowflakeUtil.generate({ timestamp: now - daysAgo * 86_400_000, increment: BigInt(i) }).toString();
  const bulk: number[] = [];
  const single: string[] = [];
  const channel = {
    isTextBased: () => true, bulkDelete: async (ids: string[]) => void bulk.push(ids.length),
    messages: { delete: async (one: string) => { single.push(one); throw Object.assign(new Error('Unknown Message'), { code: 10008 }); } },
  };
  const old = [id(15), id(400)];
  await erase({ channels: { cache: new Map([['5', channel]]) } } as any, '5', [...Array.from({ length: 150 }, (_, i) => id(1, i)), ...old], { now });
  assert.deepEqual([bulk, single], [[100, 50], old]);
});
