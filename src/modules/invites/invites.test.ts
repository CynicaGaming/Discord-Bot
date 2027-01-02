import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import { readLog } from '../../core/log.ts';
import { track } from '../../core/invites.ts';
import { defaults, fakeServer, feature, openStore, run as fire, website } from '../../../test/fake.ts';
import { leaderboard, run } from './command.ts';
import { findGone, ranking, syncRewards } from './count.ts';
import { invites } from './data.ts';

const [HOUR, DAY] = [3_600_000, 86_400_000];
const [ADMIN, HELPER, MEMBER] = ['100', '101', '102'];

/** A server with an invite by the helper, one by a bot, and a custom link. Everyone who joins has an old account. */
async function setUp(id: string, changes: any = {}, site: any = fakeServer(), store = openStore()) {
  const { guild, members } = site;
  guild.id = id;
  const settings = { ...(defaults('invites') as any), stay: 0, ...changes };
  store.save(id, feature('invites'), { enabled: true, settings });
  const uses: Record<string, number> = { help: 0, robot: 0 };
  const by: Record<string, string> = { help: HELPER, robot: '7' };
  guild.members.me.permissions.has = () => true;
  guild.members.cache = new Map(Object.entries(members));
  guild.invites = {
    deleted: [] as string[],
    fetch: async () => new Collection(Object.entries(uses).map(([code, n]) => [code, { code, uses: n, maxUses: 0, expiresTimestamp: null, inviterId: by[code], channel: { name: 'general' } }])),
    delete: async (code: string) => void (delete uses[code], guild.invites.deleted.push(code)),
  };
  guild.client = { ...guild.client, user: { ...guild.client?.user, id: '999' }, users: { cache: new Map(), fetch: async (who: string) => (who === '7' ? { bot: true, username: 'robot' } : members[who]?.user) } };
  await track(guild, 'invites', true, true);
  const desk = { settings, store };
  let next = 0;
  const join = async (code: string | null, more: any = {}) => {
    if (code) uses[code]++;
    const { age = 100 * DAY, ...rest } = more;
    const who = more.id ?? `5${++next}`;
    const member: any = { ...members[MEMBER], id: who, guild, user: { id: who, bot: false, username: `new${who}`, createdTimestamp: Date.now() - age }, ...rest };
    await fire('invites', 'guildMemberAdd', settings, store, member);
    return member;
  };
  const leave = (member: any) => fire('invites', 'guildMemberRemove', settings, store, member);
  const score = async (days = 0) => Object.fromEntries((await ranking(desk, guild, days)).map((s) => [s.id, [s.counted, s.waiting, s.left, s.young]]));
  return { uses, by, guild, members, store, desk, settings, join, leave, score, data: invites(store) };
}

test('whoever joins counts once, and no longer after leaving, also when they come back', async () => {
  const t = await setUp('601');
  const first = await t.join('help');
  await t.join('help');
  assert.deepEqual(await t.score(), { [HELPER]: [2, 0, 0, 0] });
  await t.leave(first);
  assert.deepEqual(await t.score(), { [HELPER]: [1, 0, 1, 0] });
  await t.join('help', { id: first.id });
  assert.deepEqual(await t.score(), { [HELPER]: [1, 0, 1, 0] }, 'the second time is no first time');

  const old = { id: '590', guild: t.guild, user: { id: '590', bot: false, createdTimestamp: 1 } };
  await t.leave(old);
  await t.join('help', { id: '590' });
  await t.join('help', { id: HELPER });
  await t.join('robot');
  await t.join(null);
  assert.deepEqual(await t.score(), { [HELPER]: [1, 0, 1, 0] }, 'not those who were there before, not oneself, not through a bot, and nobody is guessed');
  assert.equal(t.data.unknown('601'), 1);
  await fire('invites', 'guildMemberAdd', t.settings, t.store, { id: '7', guild: t.guild, user: { id: '7', bot: true } });
  assert.equal(t.store.db.prepare("SELECT COUNT(*) AS n FROM invited WHERE user_id = '7'").get()!.n, 0);
});

test('the rules can be changed, and apply to everyone at once', async () => {
  const t = await setUp('602');
  await t.join('help');
  await t.join('help', { age: 2 * DAY });
  t.data.join('602', '700', { by: HELPER, code: 'help' }, 0, Date.now() - 40 * DAY);
  assert.deepEqual(await t.score(), { [HELPER]: [2, 0, 0, 1] });
  t.settings.age = 0;
  t.settings.stay = 24;
  assert.deepEqual(await t.score(), { [HELPER]: [1, 2, 0, 0] });
  assert.deepEqual(await t.score(30), { [HELPER]: [0, 2, 0, 0] });
  assert.equal(t.data.scores('602', t.settings, 0, Date.now() + 25 * HOUR)[0].counted, 3);
  t.settings.ignoredRoles = ['12'];
  t.members[HELPER].roles.cache.set('12', {});
  assert.deepEqual(await t.score(), {});
});

test('rewards come and go with the count, and roles from elsewhere stay', async () => {
  const t = await setUp('603', { rewards: [{ id: 'a', count: 1, roles: ['11'] }, { id: 'b', count: 2, roles: ['12'] }] });
  const helper = t.members[HELPER];
  t.members[HELPER].user.username = 'helper';
  const changes: string[] = [];
  t.guild.roles.cache.set('12', { ...t.guild.roles.cache.get('11'), id: '12' });
  helper.roles.add = async (ids: string[]) => ids.forEach((id) => (helper.roles.cache.set(id, {}), changes.push(`+${id}`)));
  helper.roles.remove = async (ids: string[]) => ids.forEach((id) => (helper.roles.cache.delete(id), changes.push(`-${id}`)));
  const sync = async () => (await syncRewards(t.desk, t.guild), changes.splice(0));

  await t.join('help');
  assert.deepEqual([await sync(), await sync()], [['+11'], []]);
  const second = await t.join('help');
  assert.deepEqual(await sync(), ['+12']);
  assert.partialDeepStrictEqual(readLog(t.store, '603', {}).entries[0], { title: 'Invite Rewards Changed', userId: HELPER });
  await t.leave(second);
  assert.deepEqual(await sync(), ['-12']);
  helper.roles.cache.set('12', {});
  await t.join('help', { age: 0 });
  t.data.recheck('603');
  assert.deepEqual(await sync(), [], 'given by hand, so it is not taken');

  helper.roles.cache.delete('12');
  t.settings.lose = false;
  const third = await t.join('help');
  assert.deepEqual(await sync(), ['+12']);
  await t.leave(third);
  assert.deepEqual(await sync(), []);
  t.settings.replace = true;
  await t.join('help');
  assert.deepEqual(await sync(), ['-11'], 'only the highest one');
});

test('those who left while the bot was off are found, but not when Discord gives no answer', async () => {
  const t = await setUp('604');
  const [a, b] = [await t.join('help'), await t.join('help')];
  t.guild.members.fetch = async () => Promise.reject(new Error('Timeout'));
  await findGone(t.desk, t.guild);
  assert.deepEqual(await t.score(), { [HELPER]: [2, 0, 0, 0] });
  t.guild.members.fetch = async ({ user }: any) => new Map(user.filter((id: string) => id === b.id).map((id: string) => [id, {}]));
  await findGone(t.desk, t.guild);
  assert.deepEqual(await t.score(), { [HELPER]: [1, 0, 1, 0] });
  assert.ok(a.id !== b.id);
});

test('the commands show the count, and pages of the best', async () => {
  const t = await setUp('605');
  for (let i = 0; i < 12; i++) for (let n = 0; n <= i; n++) t.data.join('605', `8${i}${n}x`, { by: `9${i}`, code: 'c' }, 0);
  const turn = async (page: number, days = 0) => (await leaderboard(t.desk, t.guild, page, days)) as any;
  const { files, components } = await turn(0);
  assert.match(files[0].description, /^Invite Leaderboard\. 1\. .*, 12 invites\. 2\. .*, 11 invites\. /);
  assert.deepEqual(components[0].components.map((b: any) => b.data.custom_id), ['invites:top:-1:0', 'invites:top:1:0']);
  assert.match((await turn(99, 7)).files[0].description, /^Invites, Last 7 Days\. 11\. .* 12\. .*, 1 invite$/);
  const said: any[] = [];
  const ask = (user: any) => run({ guild: t.guild, user: { id: '911', bot: false }, reply: async (m: any) => said.push(m), options: { getSubcommand: () => 'view', getUser: () => user } } as any, t.desk);
  await ask(null);
  assert.equal(said[0].embeds[0].data.description, '<@911> has **12 invites**, rank 1.');
  await ask({ id: '1', bot: false });
  assert.equal(said[1].embeds[0].data.description, '<@1> has **0 invites**.');
  await assert.rejects(async () => ask({ id: '7', bot: true }), /counted for bots/);
});

test('a welcome message can name the inviter, and only then asks', async () => {
  const t = await setUp('606', { stay: 24 });
  const greet = async (joinText: string) => {
    const { sent } = t.guild.channels.cache.get('21');
    const settings = { ...(defaults('welcome') as any), channel: '21', joinType: 'plain', joinText, card: false };
    const id = `6${sent.length}`;
    const member: any = { ...t.members[MEMBER], id, guild: t.guild, user: { ...t.members[MEMBER].user, id, bot: false, createdTimestamp: 1 } };
    await fire('welcome', 'guildMemberAdd', settings, t.store, member);
    return JSON.stringify(sent.at(-1));
  };
  await t.join('help');
  assert.match(await greet('Hi, by {invitername} ({invites})'), /by Unknown \(0\)/);
  const { fetch } = t.guild.invites;
  t.guild.invites.fetch = async () => Promise.reject(new Error('not needed'));
  assert.match(await greet('Hi {username}'), /Hi/);
  // The next one uses the helper's invite.
  t.guild.invites.fetch = async () => (await fetch()).map((i: any) => (i.code === 'help' ? { ...i, uses: i.uses + 1 } : i));
  assert.match(await greet('Hi, by {inviter} {invitername} ({invites})'), /by <@101> user101 \(2\)/, 'whoever just joined is in it');
});

test('members read the leaderboard, those with dashboard access the rest, and only administrators delete invites', async () => {
  const site = await website();
  const t = await setUp('1', {}, site, site.store);
  await t.join('help');
  const [admin, member] = [await site.logIn(ADMIN), await site.logIn(MEMBER)];
  const get = async (who: string, path = '', method = 'GET') => { const r = await site.call(who, method, `page/1/invites${path}`); return [r.status, (await r.json()) as any]; };
  const [status, seen] = await get(member);
  assert.deepEqual([status, seen.isManager, seen.total], [200, false, 1]);
  assert.deepEqual([(await get(member, '/links'))[0], (await get(member, `/by/${HELPER}`))[0]], [404, 404], 'only the leaderboard');
  const [, top] = await get(admin);
  assert.deepEqual([top.total, top.entries], [1, [{ id: HELPER, counted: 1, waiting: 0, left: 0, young: 0, name: 'name101' }]]);
  assert.partialDeepStrictEqual((await get(admin, `/by/${HELPER}`))[1].people, [{ code: 'help', status: 'counted' }]);
  assert.partialDeepStrictEqual((await get(admin, '/links'))[1], { canManage: true, links: [{ code: 'help', by: 'name101', uses: 1, stayed: 1 }, { code: 'robot' }] });

  const channel = t.guild.channels.cache.get('21');
  const asked: any[] = [];
  channel.createInvite = async (options: any) => (asked.push(options), { code: 'fresh' });
  const wipe = async (who: string, ids: any) => { const r = await site.call(who, 'POST', 'page/1/invites/links/delete', { ids }); return [r.status, ((await r.json()) as any).deleted]; };
  const make = (who: string, body: any) => site.call(who, 'POST', 'page/1/invites/links', { channel: '21', age: 3600, uses: 5, ...body });
  for (const bad of [{ channel: '404' }, { age: -1 }, { age: 604_801 }, { uses: 1.5 }]) assert.equal((await make(admin, bad)).status, 400);
  t.guild.channels.cache.get('22').createInvite = channel.createInvite;
  assert.equal((await make(admin, { channel: '22' })).status, 403);
  assert.deepEqual(await (await make(admin, {})).json().then((r: any) => r.code), 'fresh');
  assert.partialDeepStrictEqual(asked, [{ maxAge: 3600, maxUses: 5, unique: true }]);
  // Discord says the bot made it. It counts for the administrator.
  t.uses.fresh = 0;
  t.by.fresh = '7';
  await t.join('fresh');
  assert.equal((await t.score())[ADMIN][0], 1);

  site.store.save('1', { id: 'dashboard' }, { enabled: true, settings: { ...site.store.get('1', { id: 'dashboard', settings: {} } as any).settings, members: [MEMBER] } as any });
  assert.deepEqual([(await get(member))[0], (await get(member, '/links'))[1].canManage, (await wipe(member, ['help']))[0], (await make(member, {})).status], [200, false, 403, 403]);
  assert.deepEqual([(await wipe(admin, ['a/b']))[0], (await wipe(admin, [7]))[0], await wipe(admin, ['help', 'robot', 'help']), t.guild.invites.deleted], [400, 400, [200, 2], ['help', 'robot']]);
});
