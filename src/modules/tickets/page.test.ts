import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toCsv, toSql, type Table } from '../../core/export.ts';
import { defaults, feature, staffIs, website } from '../../../test/fake.ts';
import { contents } from './content.ts';

const [OWNER, MEMBER] = ['100', '102'];
const DAY = 86_400_000;

async function setup() {
  const site = await website();
  const { store, members } = site;
  const type = (id: string, name: string, more = {}) => ({ id, name, ...more });
  store.save('1', feature('tickets'), { enabled: true, settings: { ...defaults('tickets'), panels: [{ id: 'p', channel: '21', types: [type('a', 'Support', { ownStaff: true, staff: ['11'] }), type('b', 'Appeals', { ownStaff: true, staff: ['12'] })] }] } as any });
  site.guild.members.cache = new Map();
  staffIs(store, []);
  const add = (number: number, typeId: string, more: any = {}) => {
    const row: any = { guild_id: '1', number, type_id: typeId, type_name: { a: 'Support', b: 'Appeals', gone: 'Old' }[typeId], opener_id: `90${number}`, opener_name: 'mia', status: 'closed', opened_at: number * DAY, closed_at: number * DAY + 1, last_at: 0, ...more };
    store.db.prepare(`INSERT INTO ticket (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`).run(...(Object.values(row) as any[]));
  };
  add(1, 'a', { rating: 5, close_reason: 'Solved 100%' });
  add(2, 'b', { opener_name: "O'Neil", close_reason: '=HYPERLINK("x")' });
  add(3, 'gone');
  add(4, 'a', { status: 'open', closed_at: null, claimed_by: '100' });
  contents(store).saveAnswers({ guild_id: '1', number: 1 }, [{ question: 'What?', answer: 'a secret answer' }]);
  contents(store).saveMessages({ guild_id: '1', number: 1 }, [{ at: 5, name: 'mia', by: 'member', text: 'a secret message', files: ['x.png'] }]);
  const get = async (who: string, path: string, method = 'GET', body?: any) => {
    const r = await site.call(who, method, `page/1/tickets${path}`, body);
    const text = await r.text();
    return { status: r.status, text, headers: r.headers, body: /json/.test(r.headers.get('content-type')!) ? JSON.parse(text) : null };
  };
  return { ...site, members, get, admin: await site.logIn(OWNER), member: await site.logIn(MEMBER) };
}
const numbers = (r: any) => r.body.entries.map((e: any) => e.number);

test('administrators see every ticket, others only those of the types they handle', async () => {
  const t = await setup();
  assert.deepEqual(numbers(await t.get(t.admin, '')), [4, 3, 2, 1]);
  const tab = async (who: string) => ((await (await t.call(who, 'GET', 'servers/1')).json()) as any).modules.find((m: any) => m.id === 'tickets').page;
  assert.equal(await tab(t.admin), 'Tickets');
  assert.equal((await t.get(t.member, '')).status, 404, 'handles nothing');
  assert.equal((await t.get(t.member, '/1')).status, 404, 'not even their own');
  assert.deepEqual((await (await t.call(t.member, 'GET', 'me')).json() as any).rolePages, []);

  t.members[MEMBER].roles.cache.set('11', {});
  const list = await t.get(t.member, '');
  assert.deepEqual([numbers(list), list.body.canExport, list.body.types.map((x: any) => x.name)], [[4, 1], false, ['Support']]);
  assert.deepEqual(numbers(await t.get(t.member, '?type=b,gone')), [], 'a filter opens nothing');
  assert.equal((await t.get(t.member, '/1')).body.messages[0].text, 'a secret message');
  for (const path of ['/2', '/3', '/99', '/x']) assert.equal((await t.get(t.member, path)).status, 404, path);
  for (const [path, method] of [['/export?as=csv&table=tickets', 'GET'], ['/link', 'GET'], ['/link', 'POST'], ['/link', 'DELETE']]) assert.equal((await t.get(t.member, path, method, method === 'POST' ? {} : undefined)).status, 403, path);
  assert.equal((await (await t.call(t.member, 'GET', 'me')).json() as any).rolePages[0].path, 'page/1/tickets');

  t.store.save('1', feature('tickets'), { enabled: false, settings: t.store.get('1', feature('tickets')).settings });
  assert.equal((await t.get(t.admin, '')).status, 404, 'off');
});

test('tickets are found by number, words and filters', async () => {
  const t = await setup();
  const find = async (query: string) => numbers(await t.get(t.admin, `?${query}`));
  assert.deepEqual(await find('q=%232'), [2]);
  assert.deepEqual(await find('q=100%25'), [1]);
  assert.deepEqual(await find("q=o'neil"), [2]);
  assert.deepEqual(await find('q=0002'), [2], 'as the channel writes it');
  assert.deepEqual(await find('status=open'), [4]);
  t.store.db.exec("UPDATE ticket SET decision = 'denied' WHERE number = 2; UPDATE ticket SET decision = 'approved' WHERE number = 3");
  assert.deepEqual([await find('status=denied'), await find('status=approved,open'), await find('status=closed')], [[2], [4, 3], [1]], 'as the list calls them');
  assert.deepEqual(await find('assigned=100'), [4]);
  assert.deepEqual(await find('assigned=none&order=asc'), [1, 2, 3]);
  assert.deepEqual(await find('type=b'), [2]);
  assert.deepEqual(await find('days=7'), []);
});

test('people go by their usernames, also once they left', async () => {
  const t = await setup();
  const asked: string[] = [];
  t.guild.client.users.fetch = async (id: string) => (asked.push(id), id === '901' ? { username: 'mia.rose' } : null);
  t.guild.members.cache.set('100', t.members[OWNER]);
  const { entries } = (await t.get(t.admin, '')).body;
  assert.deepEqual([entries[0].assigned, entries[3].member, entries[2].member], ['name100', 'mia.rose', "O'Neil"], 'without one, the name from back then');
  assert.deepEqual(numbers(await t.get(t.admin, '?q=mia.ro')), [1]);
  assert.equal(asked.filter((id) => id === '901').length, 1, 'asked once');
  assert.match((await t.get(t.admin, '/export?as=csv&table=tickets')).text, /^1,Support,Closed,Normal,mia\.rose,/m);
});

test('a transcript is for whoever may read the ticket', async () => {
  const t = await setup();
  const file = await t.get(t.admin, '/1/transcript');
  assert.match(file.headers.get('content-disposition')!, /filename="ticket-1\.txt"/);
  assert.match(file.text, /^Support #1\nServer: Test Server\nOpened by: mia\n[^]+\n\nWhat\?\n    a secret answer\n\nmia, [^\n]+\n    a secret message\n    \[File: x\.png\]\n$/);
  assert.equal((await t.get(t.admin, '/2/transcript')).status, 404, 'nothing is saved');
  t.members[MEMBER].roles.cache.set('12', {});
  assert.equal((await t.get(t.member, '/1/transcript')).status, 404, 'handles another type');
  t.members[MEMBER].roles.cache.set('11', {});
  assert.equal((await t.get(t.member, '/1/transcript')).status, 200);
});

test('what was written is locked in the database, and thrown out in time', async () => {
  const t = await setup();
  const raw = Buffer.concat(Object.values(t.store.db.prepare('SELECT answers, messages FROM ticket_content').get()!).map((x) => Buffer.from(x as Uint8Array)));
  assert.ok(!raw.includes('secret'));
  const kept = contents(t.store);
  assert.equal(kept.prune('1', DAY), 0);
  assert.equal(kept.prune('1', 2 * DAY), 1);
  assert.deepEqual(kept.get({ guild_id: '1', number: 1 }), { answers: null, messages: null });
});

test('exports hold what is filtered, and nothing in them runs', async () => {
  const t = await setup();
  const csv = await t.get(t.admin, '/export?as=csv&table=tickets&type=b');
  assert.match(csv.headers.get('content-disposition')!, /^attachment; filename="tickets-[\d-]+\.csv"$/);
  assert.equal(csv.text.trim().split('\r\n').length, 2);
  assert.match(csv.text, /"'=HYPERLINK\(""x""\)"/);
  assert.match((await t.get(t.admin, '/export?as=csv&table=messages')).text, /mia,No,"a secret message\n\[File: x\.png\]"/);
  const sql = (await t.get(t.admin, '/export?as=postgres')).text;
  assert.match(sql, /'O''Neil'/);
  assert.match(sql, /CREATE TABLE tickets \(\n  ticket_number INTEGER PRIMARY KEY,/);
  assert.match(sql, /CREATE TABLE ticket_messages[^;]+FOREIGN KEY \(ticket_number\) REFERENCES tickets \(ticket_number\)\n\);/);
  for (const path of ['/export', '/export?as=csv&table=constructor', '/export?as=toString']) assert.equal((await t.get(t.admin, path)).status, 404, path);

  const table: Table = { name: 't', columns: [{ key: 'a', label: 'A', type: 'text' }, { key: 'b', label: 'B', type: 'time' }], rows: [{ a: "\\' ; DROP", b: 0 }, { a: ' +1', b: null }] };
  assert.match(toSql([table], 'UTC', 'mysql'), /\('\\\\'' ; DROP', '1970-01-01 00:00:00'\)/);
  assert.match(toSql([table], 'UTC', 'sqlserver'), /\(N'\\'' ; DROP'/);
  assert.equal(toCsv(table, 'UTC').split('\r\n')[2], "' +1,");
  assert.equal(toSql([{ ...table, rows: Array(1001).fill({ a: 'x', b: 0 }) }], 'UTC', 'postgres').match(/INSERT INTO/g)!.length, 3);
});

test('the link needs no login, leaves out names until they are wanted, and ends when it is turned off', async () => {
  const t = await setup();
  const read = async (path: string, file = 'tickets.csv') => { const r = await t.realFetch(`${t.base}${path}${file}`); return [r.status, await r.text()] as const; };
  assert.equal((await t.get(t.admin, '/link')).body.path, null);
  const { path } = (await t.get(t.admin, '/link', 'POST', {})).body;
  const [status, text] = await read(path);
  assert.equal(status, 200);
  assert.match(text, /^Ticket Number,Type,Status/);
  assert.doesNotMatch(text, /mia|Solved|HYPERLINK/);
  assert.equal((await read(path, 'messages.csv'))[0], 404);
  await t.get(t.admin, '/link', 'POST', { isFull: true });
  assert.match((await read(path, 'messages.csv'))[1], /a secret message/);
  const next = (await t.get(t.admin, '/link/new', 'POST', {})).body.path;
  assert.notEqual(next, path);
  assert.equal((await read(path))[0], 404, 'replaced');
  assert.equal((await read(next))[0], 200);
  await t.get(t.admin, '/link', 'DELETE');
  assert.equal((await read(next))[0], 404, 'off');
});
