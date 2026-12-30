import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { countLog, findInLog, log, logFailure, prune, readLog, searchLog } from '../src/core/log.ts';
import { modules } from '../src/core/modules.ts';
import { openStore as open } from '../src/core/store.ts';
import { defaults, fakeServer, logTo, openStore, website } from './fake.ts';

test('an entry is kept by name and posted, and what someone wrote is locked away', async () => {
  const { guild } = fakeServer();
  const store = openStore();
  logTo(store, '22');
  log(store, guild, 'automod', { title: 'No Links', action: 'Added <@&11> in <#21>, not <@&99>', who: { id: '5', displayName: 'An*n' }, channelId: '21', text: 'secret words' });
  const { entries } = readLog(store, '1', {});
  assert.partialDeepStrictEqual(entries[0], { moduleId: 'automod', title: 'No Links', action: 'Added @role11 in #channel21, not @Deleted Role', userId: '5', userName: 'An*n', channel: 'channel21' });
  assert.equal(entries[0].text, 'secret words');
  assert.equal((await searchLog(store, '1', { search: 'ret wo' })).entries.length, 1);
  assert.equal((await searchLog(store, '1', { search: 'nope' })).entries.length, 0);
  assert.doesNotMatch(Buffer.from(store.db.prepare('SELECT text FROM log_entry').get()!.text as Uint8Array).toString('latin1'), /secret/);
  const embed = guild.channels.cache.get('22').sent[0].embeds[0].data;
  assert.deepEqual([embed.author.name, embed.title], ['Auto Mod', 'No Links']);
  assert.equal(embed.description, 'secret words');
  assert.equal(embed.fields[0].value, '<@5> (An\\*n, 5)');
  assert.equal(readLog(store, '2', {}).entries.length, 0, 'other servers see nothing of it');
  log(store, guild, 'levels', { title: 'Level Up', quiet: true });
  assert.deepEqual([readLog(store, '1', {}).entries.length, guild.channels.cache.get('22').sent.length], [2, 1], 'what happens all the time is only on the page');
});

test('entries are found, turned page by page, and forgotten in time', async () => {
  const { guild } = fakeServer();
  const store = openStore();
  for (let i = 1; i <= 60; i++) log(store, guild, i % 2 ? 'levels' : 'tickets', { title: `Thing ${i}`, action: i === 7 ? '100% done' : '' });
  const first = readLog(store, '1', {});
  assert.deepEqual([first.entries.length, first.total, first.entries[0].title], [50, 60, 'Thing 60']);
  const rest = readLog(store, '1', { skip: 50, upTo: first.upTo });
  assert.deepEqual([rest.entries.length, rest.total], [10, null]);
  assert.equal(readLog(store, '1', { modules: ['levels'] }).total, 30);
  assert.deepEqual((await searchLog(store, '1', { search: '0%' })).entries.map((e) => e.title), ['Thing 7'], 'signs mean themselves');
  store.db.exec('UPDATE log_entry SET at = 0 WHERE id <= 10');
  assert.equal((await searchLog(store, '1', { search: 'Thing 7' })).entries.length, 0);
  prune(store);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM log_entry').get()!.n, 50);
});

test('filters add up, days are counted, and people are found', () => {
  const { guild } = fakeServer();
  const store = openStore();
  const day = 86_400_000;
  const people = [{ id: '5', displayName: 'Robin' }, { id: '6', displayName: 'Rob_' }, null];
  for (let i = 0; i < 12; i++) log(store, guild, ['levels', 'tickets', 'automod'][i % 3], { title: `${i}`, level: i % 2 ? 'warning' : 'info', who: people[i % 3] });
  store.db.prepare('UPDATE log_entry SET at = at - (12 - id) * ?').run(day);
  const total = (query: any) => readLog(store, '1', query).total;
  assert.deepEqual([total({}), total({ modules: ['levels', 'tickets'] }), total({ levels: [1] }), total({ modules: ['levels'], levels: [1, 2] }), total({ users: ['5'] }), total({ modules: ['tickets'], users: ['5'] })], [12, 8, 6, 4, 4, 0]);
  assert.equal(total({ days: 3.5 }), 4);
  assert.deepEqual(readLog(store, '1', { skip: 3, take: 2 }).entries.map((e) => e.title), ['8', '7']);
  assert.equal(readLog(store, '1', { take: 1e9 }).entries.length, 12);
  const now = Date.now() + 1000;
  assert.deepEqual(countLog(store, '1', [now - 3 * day, now - 2 * day, now - day, now]), [1, 1, 1]);
  assert.deepEqual(countLog(store, '2', [0, now]), [0]);
  assert.deepEqual(findInLog(store, '1', 'rob').map((p) => p.name), ['Rob_', 'Robin'], 'who did something last comes first');
  assert.deepEqual(findInLog(store, '1', 'b_').map((p) => p.id), ['6']);
  store.save('1', { id: 'dashboard' }, { enabled: true, settings: { logDays: 2 } });
  assert.deepEqual(countLog(store, '1', [now - 5 * day, now - 4 * day, now]), [0, 2], 'what is about to be deleted is not counted');
});

test('each server decides how long its log is kept', () => {
  const { guild } = fakeServer();
  const store = openStore();
  const set = (settings: any) => store.save('1', { id: 'dashboard' }, { enabled: true, settings });
  const day = 86_400_000;
  const aged = (days: number) => {
    log(store, guild, 'automod', { title: `${days}`, text: 'words' });
    store.db.prepare('UPDATE log_entry SET at = ? WHERE title = ?').run(Date.now() - days * day, `${days}`);
  };
  const seen = () => readLog(store, '1', {}).entries.map((e) => `${e.title} ${e.text}`);
  for (const days of [0, 20, 40]) aged(days);
  assert.deepEqual(seen(), ['20 words', '0 words'], '30 days unless something else is picked');
  set({ logDays: 60 });
  assert.equal(seen().length, 3);
  set({ logDays: 7 });
  assert.deepEqual(seen(), ['0 words'], 'a shorter time counts at once');
  prune(store);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM log_entry').get()!.n, 1);
});

test('text needs the same secret to be read, and losing it breaks nothing', () => {
  const { guild } = fakeServer();
  const file = join(mkdtempSync(join(tmpdir(), 'log-')), 'bot.db');
  const first = open(file, modules, 'one');
  log(first, guild, 'automod', { title: 'x', text: 'hello 🎉' });
  first.close();
  for (const [secret, text] of [['one', 'hello 🎉'], ['two', null]] as const) {
    const store = open(file, modules, secret);
    assert.deepEqual(readLog(store, '1', {}).entries.map((e) => e.text), [text]);
    store.close();
  }
});

test('every column sorts both ways, across pages, while new entries come in', () => {
  const { guild } = fakeServer();
  const store = openStore();
  const levels = ['info', 'warning', 'error', 'fatal'] as const;
  const features = ['roll', 'commands', 'levels'];
  for (let i = 0; i < 80; i++) {
    log(store, guild, features[i % 3], { title: `${i}`, level: levels[i % 4], who: i % 5 ? { id: `${i}`, displayName: `${i % 2 ? 'a' : 'B'}${i}` } : null, channelId: i % 7 ? ['21', '22'][i % 2] : undefined });
  }
  const names = { roll: 'Dice Roller', commands: 'Custom Commands', levels: 'Levels' };
  const by: Record<string, (e: any) => any> = {
    time: (e) => e.id, level: (e) => e.level, module: (e) => names[e.moduleId as 'roll'], member: (e) => e.userName?.toLowerCase(), channel: (e) => e.channel,
  };
  for (const [sort, of] of Object.entries(by)) {
    for (const ascending of [true, false]) {
      const first = readLog(store, '1', { sort, ascending, names });
      log(store, guild, 'levels', { title: 'new', who: { id: '1', displayName: 'a' }, level: 'fatal' });
      const second = readLog(store, '1', { sort, ascending, names, skip: 50, upTo: first.upTo });
      const all = [...first.entries, ...second.entries, ...readLog(store, '1', { sort, ascending, names, skip: 100, upTo: first.upTo }).entries] as any[];
      assert.equal(new Set(all.map((e) => e.id)).size, first.upTo, `${sort}: none twice, none missing`);
      const values = all.map(of);
      const known = values.filter((v) => v !== null && v !== undefined);
      assert.deepEqual(values.slice(0, known.length), known, `${sort}: empty ones last`);
      const sorted = known.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      assert.deepEqual(known, ascending ? sorted : sorted.reverse(), sort);
    }
  }
  assert.deepEqual(new Set(readLog(store, '1', { levels: [3] }).entries.map((e) => e.level)), new Set([3]));
  assert.equal(readLog(store, '1', { sort: 'id; DROP TABLE log_entry' }).entries.length, 50);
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
  const saved: any = await (await put('dashboard', { settings: { timeZone: 'UTC', roles: [], members: ['102'], staff: [], colors: false, accent: '#f2b84b', background: '#1b1d24', logDays: 30, log: '21', embedColor: '#f2b84b' } })).json();
  assert.match(saved.warning, /Saved, but #channel21 is visible to everyone\. Logs include deleted messages and punishment/);
  await put('roll', { enabled: true, settings: { ...defaults('roll'), sides: 20 } });
  await put('roll', { enabled: true, settings: { ...defaults('roll'), sides: 20 } });
  await put('roll', { enabled: true, settings: { ...defaults('roll'), sides: 6 } });
  const read = async (cookie: string, query = '') => (await call(cookie, 'GET', `servers/1/log${query}`)).json() as any;
  const { entries } = await read(admin);
  assert.deepEqual(entries.map((e: any) => [e.title, e.action, e.userId]), [
    ['Settings Changed', 'Default Sides', '101'],
    ['Installed', 'Default Sides', '101'],
    ['Settings Changed', 'Members, Log Channel', '101'],
  ], 'saving without a change is not worth a line');
  assert.deepEqual(guild.channels.cache.get('21').sent.map((m: any) => `${m.embeds[0].data.author.name}: ${m.embeds[0].data.title}`), ['Dashboard: Settings Changed', 'Dice Roller: Installed', 'Dice Roller: Settings Changed']);
  assert.equal((await read(admin, '?module=roll&q=install')).entries.length, 1);
  assert.equal((await read(admin, '?module=roll,dashboard&level=1&member=101&days=1&take=2')).total, 3);
  assert.deepEqual(await read(admin, `/days?at=${Date.now() - 60_000},${Date.now() + 60_000}`), [3]);
  assert.deepEqual(await read(admin, '/people?q=user1'), [{ id: '101', name: 'user101' }]);

  const helper = await logIn('102');
  assert.equal((await call(helper, 'GET', 'servers/1')).status, 200);
  for (const path of ['', '/days?at=0,1', '/people?q=u']) assert.equal((await call(helper, 'GET', `servers/1/log${path}`)).status, 404);
  const [mine] = ((await (await call(admin, 'GET', 'me')).json()) as any).guilds;
  assert.partialDeepStrictEqual(mine, { id: '1', members: 1204, online: null, role: 'Administrator', on: ['roll'], problem: null });
  const [theirs] = ((await (await call(helper, 'GET', 'me')).json()) as any).guilds;
  assert.equal(theirs.role, 'Dashboard Access');
});

test('General comes first, and only the dashboard has a log channel', () => {
  for (const { id, settings } of modules) {
    const tabs = Object.values(settings).map((f: any) => f.tab).filter(Boolean);
    if (tabs.includes('General')) assert.equal(tabs[0], 'General', id);
    assert.ok(!('log' in settings), id);
    assert.notEqual(new Set(tabs).size, 1, `${id}: a single tab has nothing to switch to`);
  }
});

test('a flood of entries goes out in batches, in order, and never holds up the bot', async () => {
  const { guild } = fakeServer();
  const store = openStore();
  logTo(store, '22');
  const channel = guild.channels.cache.get('22');
  const sent: any[] = [];
  let release = () => {};
  channel.send = (message: any) => (sent.push(message.embeds.map((e: any) => e.data.title)), new Promise<void>((done) => (release = done)));
  for (let i = 0; i < 25; i++) log(store, guild, 'automod', { title: `${i}`, text: i > 20 ? 'x'.repeat(2000) : '' });
  assert.deepEqual(sent, [['0']], 'the first one at once');
  for (let i = 0; i < 6; i++) {
    release();
    await new Promise((done) => setImmediate(done));
  }
  assert.deepEqual(sent.flat(), Array.from({ length: 25 }, (_, i) => `${i}`));
  assert.ok(sent.length <= 6 && sent.every((titles) => titles.length <= 10));
  assert.equal(readLog(store, '1', {}).entries.length, 25);
});

test('a search looks at a large log in pieces, once for all of its pages', async () => {
  const store = openStore();
  const add = store.db.prepare("INSERT INTO log_entry (guild_id, at, module_id, title, action, level, text) VALUES ('1', ?, 'activity', ?, '', 1, ?)");
  for (let i = 0; i < 1600; i++) add.run(Date.now(), `Entry ${i}`, store.seal(i % 2 ? 'odd one' : 'even'));
  let turns = 0;
  const count = setInterval(() => turns++, 0);
  let begun = 0;
  const begin = () => void begun++;
  const first = await searchLog(store, '1', { search: 'ODD', take: 60 }, { begin });
  clearInterval(count);
  assert.ok(turns > 0, 'others get a turn meanwhile');
  assert.deepEqual([first.total, first.entries.length, first.entries[0].title], [800, 60, 'Entry 1599']);
  add.run(Date.now(), 'Entry new', store.seal('odd one'));
  const second = await searchLog(store, '1', { search: 'ODD', take: 60, skip: 60, upTo: first.upTo }, { begin });
  assert.deepEqual([second.total, second.entries[0].title, begun], [null, 'Entry 1479', 1]);
  const gone = new AbortController();
  const search = searchLog(store, '1', { search: 'even' }, { signal: gone.signal });
  gone.abort();
  await assert.rejects(search, { name: 'AbortError' });
});
