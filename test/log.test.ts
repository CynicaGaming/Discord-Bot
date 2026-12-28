import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { log, logFailure, readLog } from '../src/core/log.ts';
import { modules } from '../src/core/modules.ts';
import { openStore as open } from '../src/core/store.ts';
import { fakeServer, openStore, website } from './fake.ts';

test('an entry is kept by name and posted, but what someone wrote is not kept', () => {
  const { guild } = fakeServer();
  const store = openStore();
  log(store, guild, 'automod', { title: 'No Links', action: 'Added <@&11> in <#21>, not <@&99>', who: { id: '5', displayName: 'An*n' }, channelId: '21', text: 'secret words' }, '22');
  const { entries } = readLog(store, '1', {});
  assert.partialDeepStrictEqual(entries[0], { moduleId: 'automod', title: 'No Links', action: 'Added @role11 in #channel21, not @Deleted Role', userId: '5', userName: 'An*n', channel: 'channel21' });
  assert.doesNotMatch(JSON.stringify(store.db.prepare('SELECT * FROM log_entry').all()), /secret/);
  const embed = guild.channels.cache.get('22').sent[0].embeds[0].data;
  assert.equal(embed.description, 'secret words');
  assert.equal(embed.fields[0].value, '<@5> (An\\*n, 5)');
  assert.equal(readLog(store, '2', {}).entries.length, 0, 'other servers see nothing of it');
});

test('entries are found, turned page by page, and forgotten in time', () => {
  const { guild } = fakeServer();
  const store = openStore();
  for (let i = 1; i <= 60; i++) log(store, guild, i % 2 ? 'levels' : 'tickets', { title: `Thing ${i}`, action: i === 7 ? '100% done' : '' });
  const first = readLog(store, '1', {});
  assert.deepEqual([first.entries.length, first.more, first.entries[0].title], [50, true, 'Thing 60']);
  const rest = readLog(store, '1', { after: first.entries.at(-1)!.id as number });
  assert.deepEqual([rest.entries.length, rest.more], [10, false]);
  assert.equal(readLog(store, '1', { moduleId: 'levels' }).entries.length, 30);
  assert.deepEqual(readLog(store, '1', { search: '0%' }).entries.map((e) => e.title), ['Thing 7'], 'signs mean themselves');
  store.db.exec('UPDATE log_entry SET at = 0 WHERE id <= 10');
  assert.equal(readLog(store, '1', { search: 'Thing 7' }).entries.length, 0);
  for (let i = 61; i <= 200; i++) log(store, guild, 'levels', { title: 'x' });
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM log_entry').get()!.n, 190);
});

test('entries can be sorted by how serious they are, across pages', () => {
  const { guild } = fakeServer();
  const store = openStore();
  const levels = ['info', 'warning', 'error', 'fatal'] as const;
  for (let i = 0; i < 80; i++) log(store, guild, 'levels', { title: `${i}`, level: levels[i % 4] });
  const first = readLog(store, '1', { bySeverity: true });
  const second = readLog(store, '1', { bySeverity: true, after: first.entries.at(-1)!.id as number });
  const all = [...first.entries, ...second.entries] as { level: number; id: number }[];
  assert.equal(new Set(all.map((e) => e.id)).size, 80);
  assert.deepEqual(all, all.toSorted((a, b) => b.level - a.level || b.id - a.id));
  assert.deepEqual(new Set(readLog(store, '1', { level: 3 }).entries.map((e) => e.level)), new Set([3]));
});

test('a log from before there were levels is brought along', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'log-')), 'bot.db');
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE log_entry (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, at INTEGER NOT NULL, module_id TEXT NOT NULL, title TEXT NOT NULL, action TEXT NOT NULL, user_id TEXT, user_name TEXT, channel_name TEXT)");
  for (const title of ['Level Up', 'Something Went Wrong']) old.prepare("INSERT INTO log_entry (guild_id, at, module_id, title, action) VALUES ('1', ?, 'levels', ?, '')").run(Date.now(), title);
  old.close();
  for (let start = 0; start < 2; start++) {
    const store = open(file, modules);
    assert.deepEqual(readLog(store, '1', {}).entries.map((e) => e.level), [3, 1]);
    store.close();
  }
});

test('the same failure is not repeated', (t) => {
  t.mock.method(console, 'error', () => {});
  const { guild } = fakeServer();
  const store = openStore();
  for (let i = 0; i < 5; i++) logFailure(store, guild, 'levels', new Error('Missing Access'));
  logFailure(store, guild, 'levels', new Error('Other'));
  assert.deepEqual(readLog(store, '1', {}).entries.map((e) => e.action), ['Other', 'Missing Access']);
});

test('changes on the website are logged, and only administrators can read them', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const put = (id: string, body: any) => call(admin, 'PUT', `servers/1/modules/${id}`, body);
  await put('dashboard', { settings: { roles: [], members: ['102'], colors: false, accent: '#f2b84b', background: '#14242c', log: '21' } });
  await put('roll', { enabled: true, settings: { sides: 20 } });
  await put('roll', { enabled: true, settings: { sides: 20 } });
  await put('roll', { enabled: true, settings: { sides: 6 } });
  const read = async (cookie: string, query = '') => (await call(cookie, 'GET', `servers/1/log${query}`)).json() as any;
  const { entries } = await read(admin);
  assert.deepEqual(entries.map((e: any) => [e.title, e.action, e.userId]), [
    ['Settings Changed', 'Default Sides', '101'],
    ['Turned On', 'Default Sides', '101'],
    ['Settings Changed', 'Members, Log Channel', '101'],
  ], 'saving without a change is not worth a line');
  assert.deepEqual(guild.channels.cache.get('21').sent.map((m: any) => m.embeds[0].data.title), ['Dashboard: Settings Changed', 'Dice Roller: Turned On', 'Dice Roller: Settings Changed']);
  assert.equal((await read(admin, '?module=roll&q=turned')).entries.length, 1);

  const helper = await logIn('102');
  assert.equal((await call(helper, 'GET', 'servers/1')).status, 200);
  assert.equal((await call(helper, 'GET', 'servers/1/log')).status, 404);
});

test('General comes first, and holds every log channel', () => {
  for (const { id, settings } of modules) {
    const tabs = Object.values(settings).map((f: any) => f.tab).filter(Boolean);
    if (tabs.includes('General')) assert.equal(tabs[0], 'General', id);
    if ('log' in settings) assert.ok(tabs.includes('General'), id);
  }
});
