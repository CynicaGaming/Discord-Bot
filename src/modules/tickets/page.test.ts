import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import { toCsv, toSql, type Table } from '../../core/export.ts';
import { defaults, feature, staffIs, website } from '../../../test/fake.ts';
import { close } from './actions.ts';
import { contents } from './content.ts';
import { tickets } from './data.ts';
import { withStaff } from './settings.ts';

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
  assert.deepEqual(await find('assigned=none&order=number'), [1, 2, 3]);
  assert.deepEqual(await find('type=b'), [2]);
  assert.deepEqual(await find('days=7'), []);
});

test('the list is sorted by any column, with empty ones last', async () => {
  const t = await setup();
  t.store.db.exec(`INSERT INTO person VALUES ('901', 'zed'), ('902', 'Anna'), ('100', 'robin');
    UPDATE ticket SET priority = 'urgent', rating = 3 WHERE number = 2; UPDATE ticket SET priority = 'low', decision = 'denied' WHERE number = 3; UPDATE ticket SET claimed_by = '902' WHERE number = 1;
    INSERT INTO ticket_channel_name VALUES ('1', 1, 'b-one'), ('1', 3, 'A-three')`);
  for (const [order, up, down] of [
    ['number', [1, 2, 3, 4], [4, 3, 2, 1]], ['opened', [1, 2, 3, 4], [4, 3, 2, 1]], ['type', [2, 3, 4, 1], [4, 1, 3, 2]], ['member', [2, 4, 3, 1], [1, 4, 3, 2]], ['priority', [3, 4, 1, 2], [2, 4, 1, 3]],
    ['status', [4, 2, 1, 3], [3, 2, 1, 4]], ['assigned', [1, 4, 3, 2], [4, 1, 3, 2]], ['rating', [2, 1, 4, 3], [1, 2, 4, 3]], ['channel', [3, 1, 4, 2], [1, 3, 4, 2]],
  ] as const) assert.deepEqual([numbers(await t.get(t.admin, `?order=${order}`)), numbers(await t.get(t.admin, `?order=-${order}`))], [up, down], order);
  for (const order of ['', 'x', 'constructor', 'number;DROP TABLE ticket']) assert.equal((await t.get(t.admin, `?order=${encodeURIComponent(order)}`)).body.total, 4);
});

test('people go by their usernames, also once they left', async () => {
  const t = await setup();
  const asked: string[] = [];
  t.guild.client.users.fetch = async (id: string) => (asked.push(id), id === '901' ? { username: 'mia.rose', displayAvatarURL: () => '' } : null);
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
  assert.match(csv.headers.get('content-disposition')!, /^attachment; filename="tickets-[\d-]+\.csv"; /);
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

const form = (text: string, ...files: File[]) => {
  const all = new FormData();
  all.append('text', text);
  for (const file of files) all.append('files', file);
  return all;
};
const attachment = (id: string, name: string, contentType: string, more = {}) => ({ id, name, contentType, size: 3, width: null, height: null, url: `https://cdn.fake/${id}`, ...more });
/** Gives ticket 4, which is open, a channel with these messages in it. */
async function withChannel(more: any = {}) {
  const t = await setup();
  t.guild.client.user.id = '999';
  const bot = { id: '999', bot: true, username: 'bot', displayName: 'Bot' };
  const people: any = { '100': { id: '100', bot: false, username: 'name100' }, '901': { id: '901', bot: false, username: 'mia' } };
  const messages: any[] = [];
  const say = (author: any, content: string, files: any[] = [], extra = {}) => {
    const id = String(5000 + messages.length);
    const m = { id, content, author, type: 0, webhookId: null, member: null, createdTimestamp: messages.length, stickers: new Map(), embeds: [], attachments: new Collection(files.map((f) => [f.id, f])), ...extra };
    messages.push(m);
    channel.lastMessageId = id;
    return m;
  };
  const calls: any[] = [];
  const hook = { owner: { id: '999' }, token: 'x', send: async (m: any) => m.threadId ? thread.write({ id: '77', bot: true, username: m.username }, m.content, [], { webhookId: '77', applicationId: '999' }) : (calls.push(m), say({ id: '77', bot: true, username: m.username }, m.content, [], { webhookId: '77', applicationId: '999' })) };
  let asked = 0;
  /** The thread with the notes, once there is one. */
  const notes: any[] = [];
  const thread: any = {
    id: '88', lastMessageId: null, made: 0,
    messages: { fetch: async ({ after = '0' }: any) => new Collection(notes.filter((m) => BigInt(m.id) > BigInt(after)).reverse().map((m) => [m.id, m])) },
    send: async (m: any) => thread.write(bot, m.content, (m.files ?? []).map((f: any, i: number) => attachment(`7${notes.length}${i}`, f.name, 'text/plain'))),
    write: (author: any, content: string, files: any[] = [], more: any = {}) => {
      const m = { id: String(9000 + notes.length), channelId: '88', content, author, type: 0, webhookId: null, member: null, createdTimestamp: 100 + notes.length, stickers: new Map(), embeds: [], attachments: new Collection(files.map((f) => [f.id, f])), ...more };
      notes.push(m);
      thread.lastMessageId = m.id;
      return m;
    },
  };
  const channel: any = {
    threads: { create: async () => (thread.made++, thread), fetch: async () => (thread.made ? thread : Promise.reject(new Error('Unknown Channel'))) },
    id: '55', name: 'support-0004', guild: t.guild, client: t.guild.client, lastMessageId: null, isTextBased: () => true, isThread: () => false, isSendable: () => true, sent: [],
    messages: { fetch: async ({ after = '0' }: any) => (asked++, new Collection(messages.filter((m) => BigInt(m.id) > BigInt(after)).reverse().map((m) => [m.id, m]))), edit: async () => {} },
    permissionsFor: () => ({ has: () => more.mayHook !== false }), permissionOverwrites: { set: async () => {} },
    fetchWebhooks: async () => new Collection([['77', hook]]), send: async (m: any) => void channel.sent.push(m), delete: async () => void t.guild.channels.cache.delete('55'),
  };
  t.guild.channels.cache.set('55', channel);
  t.guild.members.cache = new Map([['100', t.members[OWNER]], ['901', { user: people['901'], displayAvatarURL: () => '' }]] as any);
  t.store.db.exec("UPDATE ticket SET channel_id = '55', opener_id = '901', opened_at = 1 WHERE number = 4");
  return { ...t, bot, people, say, calls, channel, thread, messages, asked: () => asked };
}

test('an open ticket is read live, and answered under the name of whoever does', async () => {
  const t = await withChannel();
  contents(t.store).saveAnswers({ guild_id: '1', number: 4 }, [{ question: 'Proof', answer: '[File: a.png]' }]);
  t.say(t.bot, '', [attachment('61', 'a.png', 'image/png', { width: 20, height: 10 })]);
  t.say(t.people['901'], 'Help <@100>', [attachment('62', 'log.txt', 'text/plain')]);
  const page = (await t.get(t.admin, '/4')).body;
  assert.deepEqual(page.answers.map((a: any) => [a.question, a.answer, a.files.map((f: any) => [f.url, f.isPicture])]), [['Proof', '', [['https://cdn.fake/61', true]]]], 'files of the form stand with their question');
  assert.deepEqual(page.messages.map((m: any) => [m.name, m.text, m.files[0].isPicture]), [['mia', 'Help @name100', false]]);
  assert.deepEqual([page.last, page.canDownload], ['5001', false]);

  const before = t.asked();
  assert.deepEqual((await t.get(t.admin, '/4/new?after=5001')).body.messages, []);
  assert.equal(t.asked(), before, "Discord isn't asked when nothing is new");
  t.say(t.people['901'], 'Hello?');
  const news = (await t.get(t.admin, '/4/new?after=5001')).body;
  assert.deepEqual([news.state, news.last, news.messages.map((m: any) => m.text)], [page.state, '5002', ['Hello?']]);

  t.store.db.exec('UPDATE ticket SET waiting_since = 1 WHERE number = 4');
  const { messages } = (await t.get(t.admin, '/4/reply', 'POST', form(' On it ', new File(['abc'], 'fix ü.txt')))).body;
  assert.partialDeepStrictEqual(t.calls, [{ content: 'On it', username: 'user100', allowedMentions: { parse: ['users'] } }]);
  assert.deepEqual(t.calls[0].files.map((f: any) => [f.name, f.attachment.toString()]), [['fix ü.txt', 'abc']]);
  assert.partialDeepStrictEqual(messages, [{ name: 'name100', by: 'member', text: 'On it' }]);
  assert.partialDeepStrictEqual({ ...t.store.db.prepare('SELECT * FROM ticket WHERE number = 4').get() }, { waiting_since: null, first_reply_at: 3 }, 'it counts as an answer');
  assert.equal((await t.get(t.admin, '/4')).body.messages.at(-1).name, 'name100', 'also when it is read again');
});

test('replies need an open ticket, a text, the permission, and someone who handles it', async () => {
  const t = await withChannel();
  const status = async (who: string, path: string, text: any) => (await t.get(who, path, 'POST', form(text))).status;
  assert.equal(await status(t.member, '/4/reply', 'x'), 404);
  t.members[MEMBER].roles.cache.set('12', {});
  assert.equal(await status(t.member, '/4/reply', 'x'), 404, 'handles another type');
  for (const text of ['', '  ', 'x'.repeat(2001)]) assert.equal(await status(t.admin, '/4/reply', text), 400);
  assert.equal((await t.get(t.admin, '/4/reply', 'POST', { text: 'x' })).status, 400, 'not a form');
  const send = (...files: File[]) => t.get(t.admin, '/4/reply', 'POST', form('', ...files));
  assert.match((await send(new File([Buffer.alloc(21 << 20)], 'film.mp4'))).body.error, /^film\.mp4 is larger than 20 MB\.$/);
  assert.equal((await send(...Array.from({ length: 11 }, () => new File(['x'], 'x')))).status, 400);
  assert.equal(await status(t.admin, '/1/reply', 'x'), 409, 'closed');
  assert.equal((await t.call(t.admin, 'POST', 'page/1/tickets/4/reply', form('x'), 'http://evil.example')).status, 403, 'from another website');
  assert.equal(await status(t.admin, '/4', 'x'), 404);
  assert.equal(t.calls.length, 0);
  assert.equal((await send(new File(['x'], 'x.txt'))).status, 200, 'a file is enough');
  const other = await withChannel({ mayHook: false });
  assert.match((await other.get(other.admin, '/4/reply', 'POST', form('x'))).body.error, /Manage Webhooks/);
});

test('files outlive the channel, for whoever may read the ticket', async () => {
  const t = await withChannel();
  const fake = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => (String(url).startsWith('https://cdn.fake/') ? (String(url).endsWith('64') ? new Response('', { status: 404 }) : new Response(`file ${String(url).slice(-2)}`)) : fake(url, init))) as typeof fetch;
  t.say(t.people['901'], 'Look', [attachment('61', 'Bild ü.png', 'image/png'), attachment('62', 'x.svg', 'image/svg+xml'), attachment('63', 'SPOILER_b.png', 'image/png'), attachment('64', 'lost.png', 'image/png')]);
  const settings: any = { ...t.store.get('1', feature('tickets')).settings, transcripts: false, rating: false, deleteAfter: 0 };
  const row: any = t.store.db.prepare('SELECT * FROM ticket WHERE number = 4').get();
  await close({ settings: withStaff(settings, t.store, '1'), store: t.store, guild: t.guild }, row, { by: '100' });
  assert.ok(!t.guild.channels.cache.has('55'), 'the channel is gone, but only after they were saved');

  const [{ files }] = (await t.get(t.admin, '/4')).body.messages;
  assert.deepEqual(files.map((f: any) => [f.name, f.isPicture, f.url]), [['Bild ü.png', true, '/api/page/1/tickets/4/file/61'], ['x.svg', false, '/api/page/1/tickets/4/file/62'], ['SPOILER_b.png', false, '/api/page/1/tickets/4/file/63'], ['lost.png', true, undefined]]);
  const picture = await t.get(t.admin, '/4/file/61');
  assert.deepEqual([picture.text, picture.headers.get('content-type'), picture.headers.get('content-length')], ['file 61', 'image/png', '7']);
  assert.match(picture.headers.get('content-disposition')!, /^inline; filename="Bild _\.png"; filename\*=UTF-8''Bild%20%C3%BC\.png$/);
  const drawing = await t.get(t.admin, '/4/file/62');
  assert.deepEqual([drawing.headers.get('content-type'), drawing.headers.get('content-disposition')!.slice(0, 10)], ['application/octet-stream', 'attachment'], 'it could hold a script');
  for (const path of ['/4/file/64', '/4/file/99', '/1/file/61', '/4/file/..%2F61', '/4/file']) assert.equal((await t.get(t.admin, path)).status, 404, path);
  assert.equal((await t.get(t.member, '/4/file/61')).status, 404);
  assert.match((await t.get(t.admin, '/4/transcript')).text, /Look\n    \[File: Bild ü\.png\]/);

  assert.ok(t.store.files.has(['1', '4', '61']));
  contents(t.store).prune('1', Date.now() + DAY);
  assert.deepEqual(t.store.files.list(['1', '4']), [], 'they go with the conversation');
  globalThis.fetch = fake;
});

test('the buttons of a ticket work on the website too, once, and for whoever handles it', async () => {
  const t = await withChannel();
  const act = async (what: string, who = t.admin, value?: string) => (await t.get(who, '/4/do', 'POST', { what, value })).status;
  const now = () => (t.store.db.prepare('SELECT status, claimed_by, closed_by, close_reason, decision FROM ticket WHERE number = 4').get());
  t.store.db.exec('UPDATE ticket SET claimed_by = NULL WHERE number = 4');
  assert.equal(await act('close', t.member), 404);
  assert.deepEqual((await t.get(t.admin, '/4')).body.can, ['claim', 'close']);
  const before = (await t.get(t.admin, '/4')).body.state;
  assert.deepEqual([await act('claim'), await act('claim')], [200, 409]);
  assert.equal((now() as any).claimed_by, '100');
  assert.notEqual((await t.get(t.admin, '/4/new?after=1')).body.state, before, 'open pages notice');
  assert.deepEqual([await act('reassign'), await act('reassign'), await act('approve'), await act('explode'), await act('reopen')], [200, 400, 400, 400, 400]);
  assert.deepEqual([await act('close', t.admin, ' Done '), await act('close')], [200, 400]);
  assert.partialDeepStrictEqual({ ...now() }, { status: 'closed', closed_by: '100', close_reason: 'Done', decision: null });
  assert.deepEqual((await t.get(t.admin, '/4')).body.can, ['reopen', 'delete']);
  assert.equal(await act('reopen'), 200);
  assert.partialDeepStrictEqual({ ...now() }, { status: 'open', close_reason: null });
  assert.equal(await act('delete'), 409, 'not while it is open');
  assert.deepEqual([await act('close'), await act('delete')], [200, 200]);
  assert.ok(!t.guild.channels.cache.has('55'));
  assert.deepEqual([(await t.get(t.admin, '/4')).body.can, await act('close')], [[], 409]);
  assert.equal((await t.get(t.admin, '/4/do')).status, 404, 'only by asking for a change');
});

test('a ticket can be handed on, moved, renamed and given a priority on the website', async () => {
  const t = await withChannel();
  const act = async (what: string, value?: string, who = t.admin) => { const r = await t.get(who, '/4/do', 'POST', { what, value }); return r.status === 200 ? r.body : r.status; };
  const now = () => t.store.db.prepare('SELECT claimed_by, priority, type_name FROM ticket WHERE number = 4').get() as any;
  t.channel.setName = async (name: string) => void (t.channel.name = name);
  t.members[MEMBER].roles.cache.set('11', {});
  t.guild.members.cache = new Map(Object.entries(t.members));
  t.guild.members.search = async ({ query }: any) => new Map(Object.entries(t.members).filter(([, m]) => m.user.username.startsWith(query)));

  assert.deepEqual((await t.get(t.admin, '/4/people')).body.people.map((p: any) => p.id), ['100', '101', '102']);
  assert.deepEqual((await t.get(t.admin, '/4/people?q=name102')).body.people, [{ id: '102', name: 'name102', detail: 'user102' }]);
  assert.deepEqual([(await act('reassign', '102')).isGone, now().claimed_by, await act('reassign', '102'), await act('reassign', '901'), await act('reassign', 'x')], [false, '102', 409, 400, 400]);

  assert.deepEqual([await act('priority', 'constructor'), (await act('priority', 'high')).isGone, now().priority], [400, false, 'high']);
  assert.deepEqual([await act('rename', '  '), (await act('rename', 'vip-help')).said], [400, 'The channel has its new name.']);
  assert.equal((await t.get(t.admin, '')).body.entries[0].channelName, 'vip-help');

  assert.equal(await act('type', 'nope'), 400);
  assert.deepEqual([(await act('type', 'b', t.member)).isGone, now().type_name, now().claimed_by], [true, 'Appeals', null], 'who moves it to others lets go of it');
  assert.equal((await t.get(t.member, '/4')).status, 404);

  feature('tickets').events!.channelDelete!({ store: t.store, settings: {} } as any, t.channel);
  t.guild.channels.cache.delete('55');
  assert.deepEqual((await t.get(t.admin, '?q=vip')).body.entries.map((e: any) => [e.number, e.channelName]), [[4, 'vip-help']], 'the name outlives the channel');
});

test('notes stand in the conversation for administrators, and nowhere else', async () => {
  const t = await withChannel();
  t.guild.members.cache.set('100', t.members[OWNER]);
  t.say(t.people['901'], 'Hello');
  const write = (path: string, text: string, who = t.admin) => t.get(who, `/4/${path}`, 'POST', form(text));
  assert.equal((await write('note', 'x', t.member)).status, 404);
  assert.equal((await write('note', 'x'.repeat(2001))).status, 400);
  const [one] = (await Promise.all([write('note', 'Looks *odd*'), write('note', 'Me too')])).map((r) => r.body.messages[0]);
  assert.equal(t.thread.made, 1, 'one thread for two first notes');
  assert.partialDeepStrictEqual(one, { name: 'name100', by: 'member', text: 'Looks *odd*', isNote: true });
  assert.deepEqual([t.calls.length, t.messages.length], [0, 1], 'nothing of it in the channel');
  assert.equal((t.store.db.prepare('SELECT first_reply_at AS at FROM ticket WHERE number = 4').get() as any).at, null, 'and it is no answer to the member');

  const page = (await t.get(t.admin, '/4')).body;
  assert.deepEqual(page.messages.map((m: any) => [m.name, m.text, !!m.isNote]), [['mia', 'Hello', false], ['name100', 'Looks *odd*', true], ['name100', 'Me too', true]], 'the ping of the roles is no note');
  t.thread.write(t.bot, '**Ana:** From before');
  assert.deepEqual((await t.get(t.admin, `/4/new?after=${page.last}&note=${page.lastNote}`)).body.messages.map((m: any) => [m.name, m.text]), [['Ana', 'From before']], 'older notes have the name in the text');
  page.lastNote = t.thread.lastMessageId;
  t.thread.write(t.people['901'], 'Written in Discord');
  const news = (await t.get(t.admin, `/4/new?after=${page.last}&note=${page.lastNote}`)).body;
  assert.deepEqual(news.messages.map((m: any) => [m.text, m.isNote]), [['Written in Discord', true]]);
  assert.deepEqual((await t.get(t.admin, `/4/new?after=${news.last}&note=${news.lastNote}`)).body.messages, []);

  assert.equal((await t.get(t.admin, '/4/do', 'POST', { what: 'close' })).status, 200);
  t.guild.channels.cache.delete('55');
  assert.equal((await t.get(t.admin, '/4')).body.messages.filter((m: any) => m.isNote).length, 4, 'they are kept with the conversation');
  await t.get(t.admin, '/link', 'POST', {});
  const { path } = (await t.get(t.admin, '/link', 'POST', { isFull: true })).body;
  const files = [await t.get(t.admin, '/4/transcript'), await t.get(t.admin, '/export?as=csv&table=messages'), await t.get(t.admin, '/export?as=postgres')].map((f) => f.text);
  files.push(await (await t.realFetch(`${t.base}${path}messages.csv`)).text(), ...[t.channel.sent].flat().map((m: any) => JSON.stringify(m)));
  for (const text of files) assert.doesNotMatch(text, /odd|Me too|Written in Discord/);
  assert.match(files[0], /Hello/);
});

test('members can be added to a ticket and taken out again, also after they left', async () => {
  const t = await withChannel();
  const act = async (what: string, value: string) => (await t.get(t.admin, '/4/do', 'POST', { what, value })).status;
  t.guild.members.search = async () => new Map(Object.entries({ ...t.members, 901: { id: '901', displayName: 'mia', user: { username: 'mia', bot: false } } }));
  assert.deepEqual((await t.get(t.admin, '/4/members')).body.people, [], 'nobody before a name is typed');
  assert.deepEqual((await t.get(t.admin, '/4/members?q=n')).body.people.map((p: any) => p.id), ['100', '101', '102'], 'not whoever opened it');
  assert.deepEqual([await act('add', '102'), await act('add', '102'), await act('add', '555'), await act('add', 'x')], [200, 400, 400, 400]);
  assert.deepEqual((await t.get(t.admin, '/4')).body.members, [{ id: '102', name: 'name102' }]);
  delete t.members[MEMBER];
  assert.deepEqual([await act('remove', '102'), await act('remove', '102')], [200, 400]);
  assert.deepEqual((await t.get(t.admin, '/4')).body.members, []);
});

test('messages come with the picture of whoever wrote them, as it is today', async () => {
  const t = await setup();
  const person = (id: string, username: string) => ({ id, username, displayAvatarURL: () => `https://cdn.fake/${id}` });
  const users: any = { 901: person('901', 'mia'), 55: person('55', 'gone'), 999: person('999', 'bot') };
  const asked: string[] = [];
  t.guild.client.users.fetch = async (id: string) => (asked.push(id), users[id] ?? Promise.reject(new Error('Unknown User')));
  t.guild.members.cache = new Map([['7', { user: { username: 'zoe' }, displayAvatarURL: () => 'https://cdn.fake/server/7' }]]);
  const say = (name: string, by: string, more = {}) => ({ at: 5, name, by, text: 'x', ...more }) as any;
  contents(t.store).saveMessages({ guild_id: '1', number: 1 }, [
    say('mia', 'member'), say('zoe', 'member'), say('zoe', 'app'), say('Uptime', 'app', { picture: 'https://cdn.fake/hook' }), say('nobody', 'member'), say('gone', 'member', { who: '55' }), say('gone', 'member', { who: '55' }), say('old name', 'member', { who: '7' }), say('deleted', 'member', { who: '66' }), say('bot', 'bot', { who: '999' }),
  ]);
  const { messages } = (await t.get(t.admin, '/1')).body;
  assert.deepEqual(messages.map((m: any) => m.picture), [
    'https://cdn.fake/901', 'https://cdn.fake/server/7', undefined, 'https://cdn.fake/hook', undefined, 'https://cdn.fake/55', 'https://cdn.fake/55', 'https://cdn.fake/server/7', undefined, 'https://cdn.fake/999',
  ], 'a webhook has its own, and never that of the member with its name');
  assert.equal(asked.filter((id) => id === '55').length, 1);
  assert.ok(messages.every((m: any) => !('who' in m)));
});

test('administrators delete closed tickets, and their numbers are free again', async () => {
  const t = await setup();
  const { db, files } = t.store;
  const remove = (who: string, numbers: any) => t.get(who, '/delete', 'POST', { ids: numbers });
  t.members[MEMBER].roles.cache.set('11', {});
  assert.equal((await remove(t.member, [1])).status, 403);
  for (const numbers of [undefined, [], ['1'], [1.5], Array(501).fill(1)]) assert.equal((await remove(t.admin, numbers)).status, 400);
  assert.equal((await t.get(t.admin, '/delete')).status, 404);

  contents(t.store).saveMessages({ guild_id: '1', number: 1 }, [{ id: '70', at: 5, name: 'mia', by: 'member', text: 'x', files: [{ id: '61', name: 'x', type: '', size: 1 }] }]);
  await files.save(['1', '1', '61'], new Blob(['a']).stream() as any, 1);
  db.exec("INSERT INTO ticket_reply VALUES ('70', '100'), ('71', '100'); INSERT INTO ticket_channel_name VALUES ('1', 1, 'one'), ('1', 2, 'two')");
  assert.deepEqual((await remove(t.admin, [1, 3, 4, 99, 1])).body.deleted, 2, 'neither the open one nor one that is not there');
  assert.deepEqual(numbers(await t.get(t.admin, '')), [4, 2]);
  assert.deepEqual([contents(t.store).get({ guild_id: '1', number: 1 }), files.has(['1', '1', '61'])], [{ answers: null, messages: null }, false]);
  assert.deepEqual(db.prepare('SELECT message_id AS id FROM ticket_reply').all().map((r) => r.id), ['71']);
  assert.deepEqual(db.prepare('SELECT number FROM ticket_channel_name').all().map((r) => r.number), [2]);

  const next = () => tickets(t.store).create('1', { id: 'a', name: 'Support' }, { id: '901', name: 'mia' }).number;
  assert.equal(next(), 5, 'after the highest that is left');
  db.exec("UPDATE ticket SET status = 'closed'");
  assert.deepEqual((await remove(t.admin, [2, 4, 5])).body.deleted, 3);
  assert.equal(next(), 1);
});

test('a rating button of a deleted ticket does not reach the one that has its number now', async () => {
  const t = await setup();
  const press = (createdTimestamp: number) => (feature('tickets') as any).component({ isModalSubmit: () => false, isButton: () => true, isMessageComponent: () => true, inCachedGuild: () => false, user: { id: '901' }, message: { createdTimestamp }, showModal: async () => {} }, { settings: t.store.get('1', feature('tickets')).settings, store: t.store, guild: t.guild }, 'rate', '1', '2');
  const rating = () => tickets(t.store).get('1', 1)!.rating;
  await assert.rejects(press(DAY - 120_000), /was deleted/);
  assert.equal(rating(), 5);
  await press(DAY + 5);
  assert.equal(rating(), 2);
});
