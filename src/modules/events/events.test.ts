import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { readLog } from '../../core/log.ts';
import { clockIn, minuteIn } from '../../core/zone.ts';
import { defaults, fakeServer, feature, handleInteraction, openStore, plain, website, zoneIs } from '../../../test/fake.ts';
import { asInput, cancel, create, edit, find, forget, lineup, lookAfter, patience, remove, signUp } from './actions.ts';
import { autocomplete, run } from './command.ts';
import { events } from './data.ts';
import { calling, goingTo } from './post.ts';
import { momentOf, nextOf, readClock } from './when.ts';

patience.ms = 1;
const [HOUR, DAY] = [3_600_000, 86_400_000];
const NY = 'America/New_York';
const inDays = (days: number, zone = 'UTC') => minuteIn(zone, Date.now() + days * DAY).replace(' ', 'T');
const NEW = { name: 'Raid', description: '', starts: inDays(3), length: 2, unit: 'hours', repeats: 'never', limit: 0, positions: '', location: '', image: '', channel: '21' };

function setUp(changes: any = {}, site: any = fakeServer(), store = openStore()) {
  const { guild, members } = site;
  const settings = { ...(defaults('events') as any), ...changes };
  store.save('1', feature('events'), { enabled: true, settings });
  const [edits, deleted, native]: any[][] = [[], [], []];
  for (const id of ['21', '22']) {
    const channel = guild.channels.cache.get(id);
    channel.sent = [];
    channel.messages = { edit: async (mid: string, message: any) => void edits.push({ id: mid, ...message }), delete: async (mid: string) => void deleted.push(mid) };
    channel.send = async (message: any) => (channel.sent.push(message), { id: `${id}m${channel.sent.length}` });
  }
  guild.scheduledEvents = { create: async (e: any) => (native.push(['create', e]), { id: `n${native.length}` }), edit: async (id: string, e: any) => (native.push(['edit', id, e]), { id }), delete: async (id: string) => void native.push(['delete', id]) };
  const person = (id: string, ...roles: string[]) => (members[id] = { ...members[102], id, guild, roles: { cache: new Map(roles.map((r) => [r, {}])) }, user: { id, username: `name${id}` } });
  guild.members.cache = new Map();
  guild.client ??= { users: { cache: new Map(), fetch: async (id: string) => members[id]?.user } };
  const fields = (message: any) => message.embeds[0].data.fields.filter((f: any) => f.name !== 'Time').map((f: any) => `${f.name}: ${f.value}`);
  const { sent } = guild.channels.cache.get('21');
  return { desk: { settings, store, guild }, guild, members, store, sent, edits, deleted, native, person, fields, host: members[100] };
}

test('times can be typed the way people say them', () => {
  // Wednesday, January 6, 2027, 3 PM in New York.
  const now = Date.UTC(2027, 0, 6, 20);
  const at = (text: string) => { const time = momentOf(text, NY, now); return time && minuteIn(NY, time); };
  for (const [text, when] of Object.entries({
    'friday 8pm': '2027-01-08 20:00', 'Fri at 20:30': '2027-01-08 20:30', 'tomorrow 9:15 am': '2027-01-07 09:15', '8pm': '2027-01-06 20:00', '9am': '2027-01-07 09:00', 'wednesday 8pm': '2027-01-06 20:00', 'wednesday 9am': '2027-01-13 09:00',
    '2027-3-5 12am': '2027-03-05 00:00', '2027-03-05T18:00': '2027-03-05 18:00', 'in 2h': '2027-01-06 17:00', '12pm': '2027-01-07 12:00',
  })) assert.equal(at(text), when, text);
  for (const bad of ['', '8', 'friday', 'someday 8pm', '25:00', '13pm', '2027-02-30 8pm', 'friday 8:75']) assert.equal(at(bad), null, bad);
  assert.equal(readClock('2027-02-30T10:00', NY), null);
});

test('an event comes again at the same time of day, also when the clocks change', () => {
  const walk = (first: string, repeats: string, count: number) => {
    let at = readClock(first, NY)!;
    const day = clockIn(NY, at).getUTCDate();
    return Array.from({ length: count }, () => minuteIn(NY, (at = nextOf(at, repeats, day, NY))));
  };
  // On March 14, 2027, New York goes from 2 AM to 3 AM.
  assert.deepEqual(walk('2027-03-13T20:00', 'daily', 2), ['2027-03-14 20:00', '2027-03-15 20:00']);
  assert.deepEqual(walk('2027-03-07T03:30', 'weekly', 2), ['2027-03-14 03:30', '2027-03-21 03:30']);
  assert.deepEqual(walk('2027-10-31T00:30', 'biweekly', 1), ['2027-11-14 00:30']);
  assert.deepEqual(walk('2027-01-31T20:00', 'monthly', 3), ['2027-02-28 20:00', '2027-03-31 20:00', '2027-04-30 20:00']);
  assert.deepEqual(walk('2027-12-15T20:00', 'monthly', 1), ['2028-01-15 20:00']);
});

test('a full event has a waitlist, and whoever leaves makes room', async () => {
  const t = setUp();
  const { number } = await create(t.desk, t.host, { ...NEW, limit: 2 });
  assert.deepEqual(t.fields(t.sent[0]), ['Going (0/2): -']);
  const titles = ['201', '202', '203'].map((id) => signUp(t.desk, t.person(id), number, 'yes').title);
  assert.deepEqual(titles, ['Signed Up', 'Signed Up', 'On the Waitlist']);
  signUp(t.desk, t.person('204'), number, 'maybe');
  await sleep(20);
  assert.deepEqual(t.fields(t.edits.at(-1)), ['Going (2/2): <@201> <@202>', 'Waitlist (1): <@203>', 'Maybe (1): <@204>']);
  assert.equal(signUp(t.desk, t.members['201'], number, 'yes').title, 'Sign-Up Removed');
  assert.deepEqual(goingTo(lineup(t.desk, find(t.desk, number))), ['202', '203']);
  forget(t.desk, '202');
  assert.deepEqual(goingTo(lineup(t.desk, find(t.desk, number))), ['203']);
  await sleep(20);
});

test('positions have limits of their own, next to that of the event', async () => {
  const t = setUp();
  const { number } = await create(t.desk, t.host, { ...NEW, limit: 3, positions: 'Tank: 1\nHealer : 1\n\nDPS' });
  const parts = t.sent[0].components.flatMap((r: any) => r.toJSON().components);
  assert.deepEqual(parts[0].options.map((o: any) => o.label), ['Tank', 'Healer', 'DPS']);
  assert.deepEqual(parts.slice(1).map((b: any) => b.label), ['Maybe', "Can't Go"]);
  signUp(t.desk, t.person('201'), number, 'yes', 0);
  assert.equal(signUp(t.desk, t.person('202'), number, 'yes', 0).title, 'On the Waitlist');
  signUp(t.desk, t.person('203'), number, 'yes', 1);
  signUp(t.desk, t.person('204'), number, 'yes', 2);
  assert.equal(signUp(t.desk, t.person('205'), number, 'yes', 2).title, 'On the Waitlist');
  assert.equal(signUp(t.desk, t.members['202'], number, 'yes', 2).title, 'On the Waitlist');
  for (const bad of [9, -1, 0.5, NaN]) assert.throws(() => signUp(t.desk, t.members['201'], number, 'yes', bad), /has changed/);
  assert.throws(() => signUp(t.desk, t.members['201'], number, 'yes'), /has changed/);
  await edit(t.desk, number, t.host, { ...asInput(t.desk, find(t.desk, number)), positions: 'Healer: 1\nDPS' });
  assert.deepEqual(lineup(t.desk, find(t.desk, number)).spots.map((s) => [s.name, s.going, s.waiting]), [['Healer', ['203'], []], ['DPS', ['204', '205'], ['202']]]);
  await sleep(20);
});

test('everyone who is going is reminded once, then the event ends', async () => {
  const t = setUp();
  const { number, starts_at } = await create(t.desk, t.host, { ...NEW, limit: 1 });
  signUp(t.desk, t.person('201'), number, 'yes');
  signUp(t.desk, t.person('202'), number, 'yes');
  await lookAfter(t.desk, starts_at - 16 * 60_000);
  assert.equal(t.sent.length, 1);
  await lookAfter(t.desk, starts_at - 15 * 60_000);
  await lookAfter(t.desk, starts_at);
  assert.equal(t.sent.length, 2);
  assert.partialDeepStrictEqual(t.sent[1], { content: `<@201>\n**Raid** starts <t:${starts_at / 1000}:R>.`, allowedMentions: { users: ['201'] }, reply: { messageReference: '21m1' } });
  await lookAfter(t.desk, starts_at + 2 * HOUR);
  assert.equal(find(t.desk, number).status, 'done');
  assert.deepEqual([t.fields(t.edits.at(-1))[0], t.edits.at(-1).components], ['Status: Ended', []]);
  assert.throws(() => signUp(t.desk, t.person('203'), number, 'yes'), /is over/);
  await sleep(20);
});

test('one that repeats is posted again with an empty list, and skips what was missed', async () => {
  const t = setUp({ native: true });
  zoneIs(t.store, NY);
  const { number, starts_at } = await create(t.desk, t.host, { ...NEW, starts: inDays(3, NY), repeats: 'weekly' });
  assert.partialDeepStrictEqual(t.native[0][1], { name: 'Raid', scheduledStartTime: starts_at, scheduledEndTime: starts_at + 2 * HOUR });
  signUp(t.desk, t.person('201'), number, 'yes', null, '21m1');
  await lookAfter(t.desk, starts_at + 3 * HOUR);
  const next = find(t.desk, number);
  assert.equal(minuteIn(NY, next.starts_at).slice(11), minuteIn(NY, starts_at).slice(11));
  assert.partialDeepStrictEqual(next, { status: 'open', message_id: '21m2', native_id: 'n2', reminded: 0 });
  assert.match(t.fields(t.edits.at(-1)).join(), /Status: Ended,Going \(1\): <@201>/);
  assert.deepEqual(t.fields(t.sent[1]), ['Repeats: Every Week', 'Going (0): -']);
  assert.throws(() => signUp(t.desk, t.members['201'], number, 'yes', null, '21m1'), /is over/, 'the message of last week');
  // The bot was off for a month: only the coming one is posted.
  events(t.store).change('1', number, { starts_at: starts_at - 35 * DAY, ends_at: starts_at - 35 * DAY + 2 * HOUR });
  await lookAfter(t.desk);
  assert.equal(t.sent.length, 3);
  assert.ok(find(t.desk, number).starts_at > Date.now() && find(t.desk, number).starts_at < Date.now() + 7 * DAY);
  await sleep(20);
});

test('skipping leaves the rest of a series, cancelling ends it, and both say so', async () => {
  const t = setUp({ native: true });
  const { number, starts_at } = await create(t.desk, t.host, { ...NEW, repeats: 'daily' });
  signUp(t.desk, t.person('201'), number, 'yes');
  const e = await cancel(t.desk, number, t.host, false);
  assert.equal(e.starts_at, starts_at + DAY);
  assert.match(t.sent.at(-1).content, /^<@201>\n\*\*Raid\*\* on <t:\d+:F> was cancelled\.$/);
  assert.match(t.fields(t.edits.at(-1))[0], /Cancelled/);
  const count = t.sent.length;
  assert.equal((await cancel(t.desk, number, t.host, true)).status, 'cancelled');
  assert.equal(t.sent.length, count, 'nobody was going');
  assert.deepEqual(t.native.map((n) => n[0]), ['create', 'delete', 'create', 'delete']);
  await assert.rejects(cancel(t.desk, number, t.host, true), /was cancelled/);
  const once = await create(t.desk, t.host, NEW);
  await assert.rejects(cancel(t.desk, once.number, t.host, false), /doesn't repeat/);
  await remove(t.desk, once.number, t.host);
  assert.throws(() => find(t.desk, once.number), /was deleted/);
  assert.equal(readLog(t.store, '1', {}).entries[0].title, 'Event Deleted');
  await sleep(20);
});

test('moving an event tells who is going, and another channel takes the message along', async () => {
  const t = setUp();
  const { number } = await create(t.desk, t.host, NEW);
  signUp(t.desk, t.person('201'), number, 'yes');
  const input = asInput(t.desk, find(t.desk, number));
  await edit(t.desk, number, t.host, { ...input, name: 'Big Raid' });
  assert.equal(t.sent.length, 1);
  await edit(t.desk, number, t.host, { ...input, starts: inDays(5) });
  assert.match(t.sent[1].content, /^<@201>\n\*\*Raid\*\* was moved to/);
  t.guild.channels.cache.get('22').permissionsFor = () => ({ has: () => true, missing: () => [] });
  await edit(t.desk, number, t.host, { ...input, starts: inDays(5), channel: '22' });
  assert.deepEqual([t.deleted, find(t.desk, number).message_id], [['21m1'], '22m1']);
  await sleep(20);
});

test('what makes no sense is refused, and an event that Discord refuses is not kept', async () => {
  const t = setUp();
  for (const [bad, why] of [[{ starts: '' }, /Starts/], [{ starts: 'soon' }, /date and time/], [{ starts: inDays(-1) }, /in the future/], [{ starts: inDays(900) }, /two years/], [{ name: '' }, /Name/], [{ length: 40, unit: 'days' }, /30 days/], [{ length: 25, repeats: 'daily' }, /until it repeats/],
    [{ image: 'x.png' }, /Image Link/], [{ positions: 'Tank\ntank' }, /different/], [{ positions: ': 2' }, /needs a name/], [{ positions: Array.from({ length: 11 }, (_, i) => `P${i}`).join('\n') }, /up to 10/], [{ channel: null }, /Channel can't be empty/]] as [any, RegExp][]) await assert.rejects(create(t.desk, t.host, { ...NEW, ...bad }), why);
  t.guild.channels.cache.get('21').send = async () => Promise.reject(new Error('no'));
  await assert.rejects(create(t.desk, t.host, NEW), /rejected the event/);
  assert.deepEqual(events(t.store).list('1', 10), []);
});

test('ignored roles cannot sign up, and a click is answered in private', async () => {
  const t = setUp({ ignoredRoles: ['12'] });
  const { number } = await create(t.desk, t.host, NEW);
  assert.throws(() => signUp(t.desk, t.person('201', '12'), number, 'yes'), /roles don't let you/);
  const said: any[] = [];
  await handleInteraction({ customId: `events:yes:${number}`, guild: t.guild, guildId: '1', member: t.person('202'), user: { id: '202' }, message: { id: '21m1' }, inCachedGuild: () => true, isMessageComponent: () => true, isModalSubmit: () => false, isStringSelectMenu: () => false, isRepliable: () => true, reply: async (m: any) => void said.push(m) }, [feature('events')], t.store);
  assert.partialDeepStrictEqual(said[0], { flags: 64 });
  assert.match(plain(said[0]).content, /You are going to \*\*Raid\*\*/);
  await sleep(20);
});

test('more people than one message can mention get several', () => {
  const ids = Array.from({ length: 120 }, (_, i) => `${100_000_000_000_000_000n + BigInt(i)}`);
  const parts = calling(ids, { content: 'Soon' });
  assert.deepEqual(parts.map((p) => p.allowedMentions.users.length), [50, 50, 20]);
  assert.deepEqual(parts.map((p) => p.content.includes('Soon')), [true, false, false]);
  assert.ok(parts.every((p) => p.content.length < 2000));
});

test('the command creates events on the server\'s clocks, and shows what it understood', async () => {
  const t = setUp();
  zoneIs(t.store, NY);
  const said: any[] = [];
  const say = async (m: any) => void said.push(plain(m));
  const by = (member: any, command: string, values: any = {}, focused: any = {}) => {
    const get = (n: string) => values[n] ?? null;
    return { member, user: member.user, guild: t.guild, guildId: '1', channelId: '21', deferReply: async () => {}, reply: say, editReply: say, respond: say, options: { getSubcommand: () => command, getString: get, getInteger: get, getFocused: () => focused } } as any;
  };
  await assert.rejects(run(by(t.person('201'), 'create'), t.desk), /Only administrators/);
  await assert.rejects(run(by(t.host, 'create', { name: 'x', starts: 'soon' }), t.desk), /valid time/);
  await run(by(t.host, 'create', { name: 'Raid', starts: 'tomorrow 8pm', length: '90m', repeats: 'weekly', positions: 'Tank: 2, Healer' }), t.desk);
  const e = find(t.desk, 1);
  assert.equal(minuteIn(NY, e.starts_at).slice(11), '20:00');
  assert.partialDeepStrictEqual(e, { length: 90, unit: 'minutes', repeats: 'weekly', positions: [{ name: 'Tank', limit: 2 }, { name: 'Healer', limit: 0 }] });
  await autocomplete(by(t.host, 'create', {}, { name: 'starts', value: 'tomorrow 8pm' }), t.desk);
  assert.match(said.at(-1)[0].name, /day, .* at 8:00 PM$/);
  await autocomplete(by(t.members['201'], 'cancel', {}, { name: 'event', value: '' }), t.desk);
  assert.deepEqual(said.at(-1), []);
  t.guild.channels.cache.get('21').permissionsFor = () => ({ has: () => true });
  await run(by(t.members['201'], 'list'), t.desk);
  assert.match(said.at(-1).content, /\[Raid\]\(https:\/\/discord\.com.*\n<t:\d+:F>, 0 going/);
  t.guild.channels.cache.get('21').permissionsFor = () => ({ has: () => false });
  await assert.rejects(run(by(t.members['201'], 'list'), t.desk), /No events are planned/);
});

test('the website creates, edits and cancels events, for those with access', async () => {
  const site = await website();
  const t = setUp({}, site, site.store);
  const [admin, member] = [await site.logIn('100'), await site.logIn('102')];
  const get = async (who: string, method = 'GET', path = '', body?: any) => { const r = await site.call(who, method, `page/1/events${path}`, body); return [r.status, (await r.json()) as any]; };
  assert.equal((await get(member))[0], 404);
  assert.equal((await get(member, 'POST', '', NEW))[0], 404);
  assert.partialDeepStrictEqual((await get(admin))[1], { fields: { starts: { help: 'Time zone: UTC' } }, entries: [] });
  assert.partialDeepStrictEqual((await get(admin, 'POST', '/preview', { ...NEW, name: '', starts: '' }))[1], { embed: { title: 'Event' }, buttons: [{ label: 'Going', style: 3 }, {}, {}] });
  await get(admin, 'POST', '', NEW);
  signUp(t.desk, t.person('201'), 1, 'yes');
  const [, one] = await get(admin, 'GET', '/1');
  assert.partialDeepStrictEqual(one, { status: 'open', lists: [{ name: 'Going', people: ['name201'] }], values: { name: 'Raid', starts: NEW.starts } });
  assert.equal((await get(admin, 'POST', '/1/edit', { ...one.values, limit: 5 }))[0], 200);
  assert.partialDeepStrictEqual((await get(admin))[1].entries, [{ count: 1, limit: 5 }]);
  assert.equal((await get(admin, 'POST', '/1/cancel', {}))[0], 200);
  assert.equal((await get(admin, 'POST', '/1/edit', one.values))[0], 400);
  assert.equal((await get(admin, 'POST', '/1/delete', {}))[0], 200);
  for (const name of ['A', 'B']) await get(admin, 'POST', '', { ...NEW, name });
  assert.equal((await get(member, 'POST', '/delete', { ids: [1] }))[0], 404);
  assert.partialDeepStrictEqual(await get(admin, 'POST', '/delete', { ids: [1, 2, 9] }), [200, { deleted: 2 }]);
  assert.equal(readLog(t.store, '1', {}).entries[0].title, 'Events Deleted');
  await sleep(20);
});
