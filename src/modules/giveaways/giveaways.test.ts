import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { readLog } from '../../core/log.ts';
import { defaults, fakeServer, feature, openStore, staffIs, website, plain } from '../../../test/fake.ts';
import { cancel, end, endDue, entriesOf, find, join, leave, patience, pick, remove, start } from './actions.ts';
import { autocomplete, press, run } from './command.ts';
import { giveaways } from './data.ts';
import { announcement } from './post.ts';

patience.ms = 1;
const DAY = 86_400_000;
const NEW = { prize: 'Headset', description: 'Good luck', image: '', winners: 1, length: 1, unit: 'days', channel: '21' };
const gone = () => Promise.reject(Object.assign(new Error('Unknown Member'), { code: 10007 }));

function setUp(changes: any = {}, site: any = fakeServer(), store = openStore()) {
  const { guild, members } = site;
  const settings = { ...(defaults('giveaways') as any), ...changes };
  store.save('1', feature('giveaways'), { enabled: true, settings });
  const channel = guild.channels.cache.get('21');
  const edits: any[] = [];
  const deleted: string[] = [];
  channel.messages = { edit: async (id: string, message: any) => void edits.push({ id, ...message }), delete: async (id: string) => void deleted.push(id) };
  channel.send = async (message: any) => (channel.sent.push(message), { id: `m${channel.sent.length}`, url: 'https://discord.com/x' });
  const dms: string[] = [];
  /** Someone who can join. */
  const person = (id: string, more: any = {}) => (members[id] = { ...members[102], id, guild, joinedTimestamp: 1, roles: { cache: new Map() }, ...more, user: { id, username: `name${id}`, displayName: `user${id}`, createdTimestamp: 1, send: async (m: any) => void dms.push(`${id} ${m.content}`), ...more.user } });
  guild.members.cache = new Map();
  guild.members.fetch = async ({ user }: any) => members[user] ?? gone();
  guild.client ??= { users: { cache: new Map(), fetch: async (id: string) => members[id]?.user } };
  const desk = { settings, store, guild };
  return { desk, guild, members, store, settings, channel, edits, deleted, dms, person, data: giveaways(store), host: members[100] };
}

test('members join once, can leave, and need to be allowed', async () => {
  const t = setUp({ age: 7, stay: 2, ignoredRoles: ['12'] });
  const { number } = await start(t.desk, t.host, NEW);
  assert.match(t.channel.sent[0].embeds[0].data.description, /^Good luck\n\n\*\*Winners:\*\* 1\n\*\*Ends:\*\* <t:\d+:R>\n\*\*Entries:\*\* 0$/);
  const a = t.person('201');
  assert.deepEqual([join(t.desk, a, number), join(t.desk, a, number)], [true, false]);
  await sleep(20);
  assert.match(t.edits.at(-1).embeds[0].data.description, /Entries:\*\* 1/);
  leave(t.desk, '201', number);
  assert.throws(() => leave(t.desk, '201', number), /haven't joined/);
  assert.throws(() => join(t.desk, t.person('202', { user: { createdTimestamp: Date.now() - DAY } }), number), /at least 7 days old/);
  assert.throws(() => join(t.desk, t.person('203', { joinedTimestamp: Date.now() - DAY }), number), /server for at least 2 days/);
  assert.throws(() => join(t.desk, t.person('204', { roles: { cache: new Map([['12', {}]]) } }), number), /roles don't let you/);
  assert.equal(t.data.count('1', number), 0);
});

test('winners are drawn from those who are still here and allowed, and never twice', async () => {
  const t = setUp({ ignoredRoles: ['12'] });
  const { number } = await start(t.desk, t.host, { ...NEW, winners: 2 });
  for (const id of ['201', '202', '203', '204', '205']) join(t.desk, t.person(id), number);
  delete t.members['204'];
  t.members['205'].roles.cache.set('12', {});
  const first = (await pick(t.desk, number, t.host)).map((m) => m.id);
  assert.equal(new Set(first).size, 2);
  assert.ok(first.every((id) => ['201', '202', '203'].includes(id)));
  assert.deepEqual(t.channel.sent.at(-1).allowedMentions, { users: first });
  assert.deepEqual(t.channel.sent.at(-1).reply, { messageReference: 'm1', failIfNotExists: false });
  assert.equal(t.dms.length, 2);
  assert.match(t.edits.at(-1).embeds[0].data.fields[0].name, /^Winners$/);
  assert.partialDeepStrictEqual(readLog(t.store, '1', {}).entries[0], { title: 'Winners Picked', userId: '100' });
  await assert.rejects(pick(t.desk, number, t.host), /already picked/);

  const last = ['201', '202', '203'].find((id) => !first.includes(id))!;
  assert.deepEqual((await pick(t.desk, number, t.host, first[0])).map((m) => m.id), [last]);
  assert.deepEqual(new Set(t.data.winners('1', number)), new Set([first[1], last]));
  await assert.rejects(pick(t.desk, number, t.host, first[0]), /already replaced/);
  await assert.rejects(pick(t.desk, number, t.host, last), /Nobody else/);
  assert.ok(t.data.winners('1', number).includes(last), 'without someone new, the winner stays');
  await assert.rejects(cancel(t.desk, number, t.host), /already picked/);
});

test('everyone has the same chance', async () => {
  const t = setUp({ tell: false });
  const wins: Record<string, number> = { 201: 0, 202: 0, 203: 0 };
  for (const id in wins) t.person(id);
  for (let i = 0; i < 600; i++) {
    const { number } = await start(t.desk, t.host, NEW);
    for (const id in wins) t.data.join('1', number, id);
    wins[(await pick(t.desk, number, null))[0].id]++;
  }
  for (const n of Object.values(wins)) assert.ok(n > 120 && n < 280, JSON.stringify(wins));
});

test('when Discord fails nobody loses their chance, and nothing is lost', async () => {
  const t = setUp();
  const { number } = await start(t.desk, t.host, NEW);
  await assert.rejects(pick(t.desk, number, t.host), /Nobody who joined/);
  join(t.desk, t.person('201'), number);
  const { fetch } = t.guild.members;
  t.guild.members.fetch = async () => Promise.reject(new Error('503'));
  await assert.rejects(pick(t.desk, number, t.host), /Try again/);
  assert.equal(find(t.desk, number).status, 'open');
  t.guild.members.fetch = fetch;
  t.channel.messages.edit = async () => Promise.reject(Object.assign(new Error('gone'), { code: 10008 }));
  // Two administrators at once: only one draw counts.
  const both = await Promise.allSettled([pick(t.desk, number, t.host), pick(t.desk, number, t.host)]);
  assert.deepEqual(both.map((r) => r.status), ['fulfilled', 'rejected']);
  t.channel.send = async () => Promise.reject(new Error('no'));
  await assert.rejects(start(t.desk, t.host, NEW), /rejected the announcement/);
  assert.equal(t.data.list('1', 10).length, 1);
});

test('the end closes entries, and picks only when that is on', async () => {
  const t = setUp();
  const { number } = await start(t.desk, t.host, NEW);
  join(t.desk, t.person('201'), number);
  endDue(t.desk, Date.now() + DAY / 2);
  assert.equal(find(t.desk, number).status, 'open');
  endDue(t.desk, Date.now() + 2 * DAY);
  await sleep(20);
  assert.equal(find(t.desk, number).status, 'closed');
  assert.deepEqual(t.edits.at(-1).components[0].toJSON().components.map((c: any) => c.label), ['Pick Winner']);
  assert.throws(() => join(t.desk, t.person('202'), number), /has ended/);

  t.settings.autoPick = true;
  const [second, empty] = [await start(t.desk, t.host, NEW), await start(t.desk, t.host, { ...NEW, length: 0 })];
  assert.equal(empty.ends_at, null);
  join(t.desk, t.members['201'], second.number);
  assert.deepEqual((await end(t.desk, second.number, null)).map((m) => m.id), ['201']);
  assert.deepEqual(await end(t.desk, empty.number, t.host), []);
  assert.equal(find(t.desk, empty.number).status, 'closed');
  assert.ok(readLog(t.store, '1', {}).entries.some((e: any) => e.title === 'No Winner Picked'));
  await cancel(t.desk, empty.number, t.host);
  assert.deepEqual(t.edits.at(-1).components, []);
});

test('a plain announcement shows the same, and notifies the roles that were picked', () => {
  const t = setUp({ postType: 'plain', postText: '{prize} by {host}, {ends}', notify: ['11'] });
  const g = { number: 1, prize: '@everyone', description: '', image: 'x', winners: 1, host_id: '100', ends_at: null };
  assert.partialDeepStrictEqual(announcement(t.desk, { ...g, status: 'open' }, 3), { content: '<@&11>\n@everyone by <@100>, When a winner is picked', embeds: [], allowedMentions: { roles: ['11'] } });
  assert.match(announcement(t.desk, { ...g, status: 'done' }, 3, ['201']).content, /\n\n\*\*Winner:\*\* <@201>$/);
});

test('only administrators manage giveaways in Discord', async () => {
  const t = setUp();
  const said: any[] = [];
  const by = (member: any, more: any = {}) => ({ member, user: member.user, guild: t.guild, guildId: '1', channelId: '21', isMessageComponent: () => true, isStringSelectMenu: () => false, deferReply: async () => {}, deferUpdate: async () => {}, reply: async (m: any) => said.push(plain(m)), editReply: async (m: any) => said.push(plain(m)), update: async (m: any) => said.push(plain(m)), respond: async (m: any) => said.push(plain(m)), ...more }) as any;
  const options = (command: string, values: any) => ({ getSubcommand: () => command, getString: (n: string) => values[n] ?? null, getInteger: (n: string) => values[n] ?? null, getFocused: () => ({ name: 'giveaway', value: '' }) });
  const member = t.person('201');
  await assert.rejects(run(by(member, { options: options('start', { prize: 'X' }) }), t.desk), /Only administrators/);
  await run(by(t.host, { options: options('start', { prize: 'Mug', length: '2h', winners: 1 }) }), t.desk);
  assert.match(said.pop().content, /^\[View the giveaway\]\(https:/);
  assert.ok(Math.abs(find(t.desk, 1).ends_at! - Date.now() - DAY / 12) < 5000);
  await press(t.desk, by(member), 'join', '1');
  assert.match(said.pop().content, /You joined .*Mug/);
  for (const action of ['pick', 'draw', 'again', 'replace']) await assert.rejects(press(t.desk, by(member), action, '1'), /Only administrators/);
  await autocomplete(by(member, { options: options('pick', {}) }), t.desk);
  assert.deepEqual(said.pop(), []);
  staffIs(t.store, ['12']);
  const helper = t.person('202', { roles: { cache: new Map([['12', {}]]) } });
  await autocomplete(by(helper, { options: options('pick', {}) }), t.desk);
  assert.deepEqual(said.pop(), [{ name: 'Mug', value: 1 }]);
  await press(t.desk, by(helper), 'pick', '1');
  assert.match(said.pop().content, /from 1 entry\? This closes entries\./);
  await press(t.desk, by(helper), 'draw', '1');
  assert.equal(said.pop().content, '<@201>');
});

test('the website starts and manages giveaways, for those with access', async () => {
  const site = await website();
  const t = setUp({}, site, site.store);
  const { fetch } = t.guild.members;
  t.guild.members.fetch = async (who: any) => fetch({ user: who.user ?? who });
  const [admin, member] = [await site.logIn('100'), await site.logIn('102')];
  const get = async (who: string, method = 'GET', path = '', body?: any) => { const r = await site.call(who, method, `page/1/giveaways${path}`, body); return [r.status, (await r.json()) as any]; };
  assert.equal((await get(member))[0], 404);
  assert.equal((await get(member, 'POST', '', NEW))[0], 404);
  assert.partialDeepStrictEqual((await get(admin, 'POST', '/preview', { ...NEW, prize: '', image: 'htt' }))[1], { embed: { title: 'Prize' }, buttons: [{ label: 'Join' }, { label: 'Pick Winner' }] });
  for (const [bad, why] of [[{ prize: ' ' }, /Prize/], [{ image: 'javascript:x' }, /Image Link/], [{ winners: 0 }, /Winners/], [{ length: 400 }, /365/], [{ channel: '22' }, /can't post/], [{ channel: null }, /Select a channel/]] as [any, RegExp][]) {
    const [status, { error }] = await get(admin, 'POST', '', { ...NEW, ...bad });
    assert.equal(status, 400);
    assert.match(error, why);
  }
  assert.deepEqual((await get(admin, 'POST', '', NEW))[1].number, 1);
  join(t.desk, t.person('201'), 1);
  assert.partialDeepStrictEqual((await get(admin))[1], { entries: [{ prize: 'Headset', status: 'open', count: 1, winners: [] }] });
  assert.equal((await get(admin, 'POST', '/1/pick', {}))[0], 200);
  assert.partialDeepStrictEqual((await get(admin, 'GET', '/1'))[1], { status: 'done', host: 'name100', winners: [{ id: '201', name: 'name201' }], entrants: ['name201'] });
  assert.equal((await get(admin, 'POST', '/1/cancel', {}))[0], 400);
  assert.equal((await get(admin, 'GET', '/9'))[0], 400);
  assert.equal((await get(admin, 'POST', '/1/delete', {}))[0], 200);
  assert.deepEqual((await get(admin))[1].entries, []);
});

test('deleting takes the message and the entries along, one or several at once', async () => {
  const site = await website();
  const t = setUp({}, site, site.store);
  const [admin, member] = [await site.logIn('100'), await site.logIn('102')];
  const post = async (who: string, numbers: any) => { const r = await site.call(who, 'POST', 'page/1/giveaways/delete', { ids: numbers }); return [r.status, ((await r.json()) as any).deleted]; };
  for (const prize of ['A', 'B', 'C', 'D']) await start(t.desk, t.host, { ...NEW, prize });
  for (const n of [1, 2, 3, 4]) join(t.desk, t.person('201'), n);
  assert.equal((await post(member, [1]))[0], 404);
  for (const bad of [undefined, [], ['1'], [1.5]]) assert.equal((await post(admin, bad))[0], 400);
  const drop = t.channel.messages.delete;
  // One whose message was deleted by hand, and one that Discord refuses.
  t.channel.messages.delete = async (id: string) => (id === 'm1' ? Promise.reject(Object.assign(new Error('gone'), { code: 10008 })) : id === 'm3' ? Promise.reject(new Error('no')) : drop(id));
  assert.deepEqual(await post(admin, [1, 2, 3, 99, 2]), [200, 2]);
  assert.deepEqual([t.deleted, t.data.list('1', 10).map((g) => g.number), t.data.count('1', 1), t.data.count('1', 3)], [['m2'], [4, 3], 0, 1]);
  assert.partialDeepStrictEqual(readLog(t.store, '1', {}).entries.find((e) => e.title === 'Giveaways Deleted'), { action: 'A\nB\nBy @100' });
  await remove(t.desk, 4, t.host);
  await assert.rejects(remove(t.desk, 4, t.host), /was deleted/);
  // The number is free again, and a private button of the old one must not reach the new one.
  const { number } = await start(t.desk, t.host, NEW);
  assert.equal(number, 4);
  const old = { isMessageComponent: () => true, isStringSelectMenu: () => false, member: t.host, message: { createdTimestamp: Date.now() - 120_000 } } as any;
  await assert.rejects(press(t.desk, old, 'draw', '4'), /was deleted/);
  await sleep(20);
});

test('joining can need a level and activity, which other modules know', async () => {
  const t = setUp({ level: 5, messages: 100 });
  const { number } = await start(t.desk, t.host, NEW);
  assert.deepEqual(t.channel.sent[0].embeds[0].data.fields, [{ name: 'Requirements', value: 'Level 5\n100 messages in the last 30 days' }]);
  const a = t.person('201');
  assert.throws(() => join(t.desk, a, number), /depends on Levels, which isn't installed/);
  let facts: any = { level: '4', messages: '1,204' };
  t.desk.store = { ...t.store, facts: () => facts } as any;
  assert.throws(() => join(t.desk, a, number), /you need level 5\. You have 4\./);
  facts = { level: '5', messages: '99' };
  assert.throws(() => join(t.desk, a, number), /100 messages/);
  facts = { level: '5', messages: '1,204' };
  assert.ok(join(t.desk, a, number));
});

test('bonus entries raise the chance to win, by as much as they say', async () => {
  const t = setUp({ bonus: [{ id: 'a', roles: ['12'], extra: 2 }, { id: 'b', roles: ['13', '14'], extra: 1 }] });
  const wins: Record<string, number> = { 201: 0, 202: 0 };
  t.person('201');
  t.person('202', { roles: { cache: new Map([['12', {}], ['13', {}], ['14', {}]]) } });
  assert.deepEqual(['201', '202'].map((id) => entriesOf(t.desk, t.members[id])), [1, 4]);
  for (let i = 0; i < 600; i++) {
    const { number } = await start(t.desk, t.host, NEW);
    for (const id of ['201', '202']) join(t.desk, t.members[id], number);
    wins[(await pick(t.desk, number, t.host))[0].id]++;
  }
  // 120 expected. Missing this by chance is less likely than one in a billion.
  assert.ok(wins[201] > 55 && wins[201] < 185, `${wins[201]} of 600`);
  assert.match(t.channel.sent[0].embeds[0].data.fields[0].value, /^<@&12> \+2\n<@&13> <@&14> \+1$/);
});
