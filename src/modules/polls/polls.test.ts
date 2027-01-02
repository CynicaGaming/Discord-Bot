import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { readLog } from '../../core/log.ts';
import { defaults, fakeServer, feature, handleInteraction, openStore, plain, staffIs, website } from '../../../test/fake.ts';
import { end, endDue, find, patience, remove, start, unvote, vote } from './actions.ts';
import { autocomplete, press, run } from './command.ts';
import { polls } from './data.ts';

patience.ms = 1;
const DAY = 86_400_000;
const NEW = { question: 'Which game?', description: '', choices: '🍕 Pizza Party\n\n <:blob:123456789012345678> Blobs \nChess', length: 1, unit: 'days', multiple: false, anonymous: false, hidden: false, allowedRoles: [], ignoredRoles: [], channel: '21' };

function setUp(changes: any = {}, site: any = fakeServer(), store = openStore()) {
  const { guild, members } = site;
  const settings = { ...(defaults('polls') as any), ...changes };
  store.save('1', feature('polls'), { enabled: true, settings });
  const channel = guild.channels.cache.get('21');
  const [edits, deleted]: any[][] = [[], []];
  channel.messages = { edit: async (id: string, message: any) => void edits.push({ id, ...message }), delete: async (id: string) => void deleted.push(id) };
  channel.send = async (message: any) => (channel.sent.push(message), { id: `m${channel.sent.length}`, url: 'https://discord.com/x' });
  const person = (id: string, ...roles: string[]) => (members[id] = { ...members[102], id, guild, roles: { cache: new Map(roles.map((r) => [r, {}])) }, user: { id, username: `name${id}` } });
  guild.members.cache = new Map();
  guild.client ??= { users: { cache: new Map(), fetch: async (id: string) => members[id]?.user } };
  const fields = (message: any) => message.embeds[0].data.fields.map((f: any) => `${f.name}: ${f.value}`);
  const parts = (message: any) => message.components.flatMap((r: any) => r.toJSON().components);
  return { desk: { settings, store, guild }, guild, members, store, channel, edits, deleted, person, fields, parts, data: polls(store), host: members[100] };
}

test('one vote each, which can be changed and taken back', async () => {
  const t = setUp();
  const { number } = await start(t.desk, t.host, NEW);
  const [menu, button] = t.parts(t.channel.sent[0]);
  assert.partialDeepStrictEqual(menu, { max_values: 1, placeholder: 'Select One (Votes Are Public)', options: [{ label: 'Pizza Party', emoji: { name: '🍕' } }, { label: 'Blobs', emoji: { id: '123456789012345678' } }, { label: 'Chess', value: '2' }] });
  assert.equal(button.label, 'View Votes');
  vote(t.desk, t.person('201'), number, ['0']);
  vote(t.desk, t.person('202'), number, ['2']);
  vote(t.desk, t.members['201'], number, ['2']);
  await sleep(20);
  assert.deepEqual(t.fields(t.edits.at(-1)), ['🍕 Pizza Party: ▱▱▱▱▱▱▱▱▱▱ 0% (0 votes)', '<:blob:123456789012345678> Blobs: ▱▱▱▱▱▱▱▱▱▱ 0% (0 votes)', 'Chess: ▰▰▰▰▰▰▰▰▰▰ 100% (2 votes)']);
  // A message can be tampered with.
  for (const bad of [[], ['0', '1'], ['3'], ['-1'], ['x'], ['0.5'], ['length']]) assert.throws(() => vote(t.desk, t.members['201'], number, bad), /Select one/);
  unvote(t.desk, '201', number);
  assert.throws(() => unvote(t.desk, '201', number), /haven't voted/);
  assert.deepEqual(t.data.tally(find(t.desk, number)), { voters: 1, counts: [0, 0, 1] });
});

test('voting with the menu is answered in private, with a way back', async () => {
  const t = setUp();
  const { number } = await start(t.desk, t.host, { ...NEW, multiple: true, anonymous: true });
  const said: any[] = [];
  const say = async (m: any) => said.push(m);
  const use = (customId: string, values?: string[]) => handleInteraction({ customId, values, guild: t.guild, guildId: '1', member: t.person('201'), user: { id: '201' }, inCachedGuild: () => true, isMessageComponent: () => true, isModalSubmit: () => false, isStringSelectMenu: () => !!values, isRepliable: () => true, reply: say, update: say }, [feature('polls')], t.store);
  await use(`polls:vote:${number}`, ['0', '2']);
  assert.partialDeepStrictEqual(said[0], { content: 'You voted for **🍕 Pizza Party**, **Chess**. You can change your vote until the poll ends. Nobody can see what you voted for.', flags: 64 });
  await use(said[0].components[0].toJSON().components[0].custom_id);
  assert.match(said[1].content, /vote again/);
  assert.equal(t.data.tally(find(t.desk, number)).voters, 0);
  await sleep(20);
});

test('several choices count as one voter, and shares are of the voters', async () => {
  const t = setUp();
  const { number } = await start(t.desk, t.host, { ...NEW, multiple: true });
  assert.equal(t.parts(t.channel.sent[0])[0].max_values, 3);
  vote(t.desk, t.person('201'), number, ['2', '0', '0']);
  vote(t.desk, t.person('202'), number, ['0']);
  assert.deepEqual(t.data.tally(find(t.desk, number)), { voters: 2, counts: [2, 0, 1] });
  assert.equal(await end(t.desk, number, t.host), '**🍕 Pizza Party** won with 2 votes (100%).');
});

test('roles are those the poll was started with', async () => {
  const t = setUp();
  const { number } = await start(t.desk, t.host, { ...NEW, allowedRoles: ['11'], ignoredRoles: ['12'] });
  t.desk.settings.allowedRoles = [];
  assert.throws(() => vote(t.desk, t.person('201'), number, ['0']), /roles don't let you/);
  assert.throws(() => vote(t.desk, t.person('202', '11', '12'), number, ['0']), /roles don't let you/);
  assert.ok(vote(t.desk, t.person('203', '11'), number, ['0']));
  assert.deepEqual(t.fields(t.channel.sent[0]).slice(-2), ['Allowed Roles: <@&11>', 'Ignored Roles: <@&12>']);
  // Its message is edited before the next test, which has a poll with the same number.
  await sleep(20);
});

test('hidden results show when it ends, and anonymous votes never', async () => {
  const t = setUp();
  const said: any[] = [];
  const by = (id: string) => ({ member: t.members[id], user: { id }, isMessageComponent: () => true, isStringSelectMenu: () => false, reply: async (m: any) => said.push(plain(m)) }) as any;
  const { number } = await start(t.desk, t.host, { ...NEW, hidden: true });
  const secret = (await start(t.desk, t.host, { ...NEW, anonymous: true })).number;
  for (const n of [number, secret]) vote(t.desk, t.person('201'), n, ['1']);
  await sleep(20);
  const [now] = t.edits.filter((e) => e.id === 'm1');
  assert.deepEqual(t.fields(now).slice(1), ['<:blob:123456789012345678> Blobs: ▱▱▱▱▱▱▱▱▱▱', 'Chess: ▱▱▱▱▱▱▱▱▱▱', 'Results: Shown when the poll ends']);
  assert.equal(t.parts(now).length, 1);
  for (const n of [number, secret]) await assert.rejects(press(t.desk, by('201'), 'voters', String(n)), /doesn't show who voted/);
  await end(t.desk, number, null);
  await end(t.desk, secret, null);
  await assert.rejects(press(t.desk, by('201'), 'voters', String(secret)), /doesn't show who voted/);
  assert.deepEqual(t.parts(t.edits.at(-1)), []);
  await press(t.desk, by('201'), 'voters', String(number));
  assert.match(said.pop().content, /^\*\*<:blob:123456789012345678> Blobs\*\* \(1 vote\)\n<@201>$/);
});

test('it ends once, by itself, and says who won', async () => {
  const t = setUp();
  const { number } = await start(t.desk, t.host, NEW);
  vote(t.desk, t.person('201'), number, ['0']);
  vote(t.desk, t.person('202'), number, ['1']);
  endDue(t.desk, Date.now() + DAY / 2);
  assert.equal(find(t.desk, number).status, 'open');
  endDue(t.desk, Date.now() + 2 * DAY);
  endDue(t.desk, Date.now() + 2 * DAY);
  await sleep(20);
  assert.equal(t.channel.sent.length, 2);
  assert.partialDeepStrictEqual(t.channel.sent[1], { content: "**Which game?** has ended.\nIt's a tie between **🍕 Pizza Party** and **<:blob:123456789012345678> Blobs**, with 1 vote (50%) each.", reply: { messageReference: 'm1' }, allowedMentions: { parse: [] } });
  assert.match(t.fields(t.edits.at(-1))[0], /^🍕 Pizza Party 🏆: ▰▰▰▰▰▱/);
  assert.throws(() => vote(t.desk, t.members['201'], number, ['2']), /has ended/);
  await assert.rejects(end(t.desk, number, t.host), /already ended/);
  assert.equal(readLog(t.store, '1', {}).entries[0].title, 'Poll Ended');

  t.desk.settings.announce = false;
  const forever = await start(t.desk, t.host, { ...NEW, length: 0 });
  assert.equal(forever.ends_at, null);
  assert.equal(await end(t.desk, forever.number, t.host), 'Nobody voted.');
  assert.equal(t.channel.sent.length, 3);
  await remove(t.desk, forever.number, t.host);
  assert.deepEqual(t.deleted, ['m3']);
  assert.throws(() => find(t.desk, forever.number), /was deleted/);
});

test('polls that Discord would not take are not kept', async () => {
  const t = setUp();
  const long = Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(100, 'x')).join('\n');
  for (const [bad, why] of [[{ choices: 'One' }, /2 to 20/], [{ choices: 'x'.repeat(101) + '\ny' }, /100 characters/], [{ choices: 'Yes\nyes' }, /different/], [{ choices: Array.from({ length: 21 }, (_, i) => i).join('\n') }, /2 to 20/], [{ question: '' }, /Question/], [{ length: 400 }, /365/], [{ channel: null }, /Select a channel/]] as [any, RegExp][]) await assert.rejects(start(t.desk, t.host, { ...NEW, ...bad }), why);
  await start(t.desk, t.host, { ...NEW, choices: long });
  await assert.rejects(start({ ...t.desk, settings: { ...t.desk.settings, postType: 'plain' } }, t.host, { ...NEW, choices: long }), /too long for a plain/);
  t.channel.send = async () => Promise.reject(new Error('no'));
  await assert.rejects(start(t.desk, t.host, NEW), /rejected the poll/);
  assert.equal(t.data.list('1', 10).length, 1);
});

test('the command uses the defaults, unless told otherwise, and is for administrators', async () => {
  const t = setUp({ anonymous: true, length: 3, allowedRoles: ['11'] });
  const said: any[] = [];
  const say = async (m: any) => said.push(plain(m));
  const by = (member: any, command: string, values: any = {}) => {
    const get = (n: string) => values[n] ?? null;
    return { member, user: member.user, guild: t.guild, guildId: '1', channelId: '21', deferReply: async () => {}, editReply: say, respond: say, options: { getSubcommand: () => command, getString: get, getInteger: get, getBoolean: get, getRole: get, getFocused: () => ({ name: 'poll', value: '' }) } } as any;
  };
  await assert.rejects(run(by(t.person('201'), 'start'), t.desk), /Only administrators/);
  await run(by(t.host, 'start', { question: 'Tea?', choices: 'Yes, No' }), t.desk);
  assert.partialDeepStrictEqual(find(t.desk, 1), { choices: ['Yes', 'No'], anonymous: true, multiple: false, allowedRoles: ['11'] });
  assert.ok(Math.abs(find(t.desk, 1).ends_at! - Date.now() - 3 * DAY) < 5000);
  await run(by(t.host, 'start', { question: 'Tea?', choices: 'Yes, No', anonymous: false, multiple: true, length: '2h', allowed: { id: '12' } }), t.desk);
  assert.partialDeepStrictEqual(find(t.desk, 2), { anonymous: false, multiple: true, allowedRoles: ['12'] });
  await assert.rejects(run(by(t.host, 'start', { length: 'soon' }), t.desk), /valid duration/);
  await run(by(t.host, 'end', { poll: 2 }), t.desk);
  said.length = 0;
  staffIs(t.store, ['12']);
  await autocomplete(by(t.members['201'], 'end'), t.desk);
  await autocomplete(by(t.person('202', '12'), 'end'), t.desk);
  await autocomplete(by(t.members['202'], 'delete'), t.desk);
  assert.deepEqual(said.map((s) => s.map((o: any) => o.value)), [[], [1], [2, 1]]);
});

test('the website starts, shows and ends polls, for those with access', async () => {
  const site = await website();
  const t = setUp({ multiple: true }, site, site.store);
  const [admin, member] = [await site.logIn('100'), await site.logIn('102')];
  const get = async (who: string, method = 'GET', path = '', body?: any) => { const r = await site.call(who, method, `page/1/polls${path}`, body); return [r.status, (await r.json()) as any]; };
  assert.equal((await get(member))[0], 404);
  assert.equal((await get(member, 'POST', '', NEW))[0], 404);
  assert.partialDeepStrictEqual((await get(admin))[1], { values: { multiple: true, channel: null }, entries: [] });
  assert.partialDeepStrictEqual((await get(admin, 'POST', '/preview', { ...NEW, question: '', choices: 'One' }))[1], { embed: { title: 'Question', fields: [{ name: 'First Choice' }, { name: 'Second Choice' }] }, buttons: [{ style: 0 }, { label: 'View Votes' }] });
  await get(admin, 'POST', '', NEW);
  await get(admin, 'POST', '', { ...NEW, anonymous: true });
  for (const n of [1, 2]) vote(t.desk, t.person('201'), n, ['0']);
  assert.partialDeepStrictEqual((await get(admin, 'GET', '/1'))[1], { total: 1, choices: [{ share: 1, voters: ['name201'] }, {}, {}] });
  const [, secret] = await get(admin, 'GET', '/2');
  assert.deepEqual(secret.choices[0], { name: '🍕 Pizza Party', count: 1, share: 1, voters: null });
  assert.doesNotMatch(JSON.stringify([secret, (await get(admin))[1].entries]), /201/);
  assert.equal((await get(admin, 'POST', '/1/end', {}))[0], 200);
  assert.equal((await get(admin, 'POST', '/1/end', {}))[0], 400);
  assert.equal((await get(admin, 'POST', '/1/delete', {}))[0], 200);
  assert.deepEqual((await get(admin))[1].entries.map((e: any) => [e.number, e.status, e.leading]), [[2, 'open', ['🍕 Pizza Party']]]);
  await get(admin, 'POST', '', NEW);
  assert.partialDeepStrictEqual(await get(admin, 'POST', '/delete', { numbers: [2, 3, 9] }), [200, { deleted: 2 }]);
  assert.deepEqual((await get(admin))[1].entries, []);
  assert.equal((await get(member, 'POST', '/delete', { numbers: [1] }))[0], 404);
});
