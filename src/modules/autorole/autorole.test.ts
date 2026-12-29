import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuditLogEvent, Collection, IntentsBitField } from 'discord.js';
import { track, usedInvite } from '../../core/invites.ts';
import { readLog } from '../../core/log.ts';
import { codeOf } from './index.ts';
import { defaults, fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';

const autorole = feature('autorole');

test("auto roles can't hand out power, or roles above the admin", async () => {
  const { logIn, call, store } = await website();
  const save = async (cookie: string, roles: any) => {
    const response = await call(cookie, 'PUT', 'servers/1/modules/autorole', { enabled: true, settings: { ...defaults('autorole'), roles } });
    return response.ok ? ((await response.json()) as any).settings.roles : ((await response.json()) as any).error;
  };
  const admin = await logIn('101');
  assert.deepEqual(await save(admin, ['11', '11', 'gone']), ['11']);
  assert.match(await save(admin, ['13']), /Moderator Powers/);
  assert.match(await save(admin, ['14']), /Above the Bot/);
  assert.match(await save(admin, ['15']), /Managed by an App/);
  assert.match(await save(admin, ['12']), /Above Your Role/);
  const owner = await logIn('100');
  assert.deepEqual(await save(owner, ['12']), ['12'], 'the owner is above every role');
  assert.deepEqual(await save(admin, ['12', '11']), ['12', '11'], 'a role the owner picked may stay');
  assert.deepEqual(store.get('1', autorole).settings.roles, ['12', '11']);
});

test('members get their roles once they accept the rules, and bots get their own', async () => {
  const { members } = fakeServer();
  const store = openStore();
  const member = members[102];
  const settings = { roles: ['11', '13', 'gone'], botRoles: ['12'] };

  member.pending = true;
  await run('autorole', 'guildMemberAdd', settings, store, member);
  await run('autorole', 'guildMemberUpdate', settings, store, member, member);
  assert.deepEqual(member.given, [], 'nothing before the rules are accepted');
  member.pending = false;
  await run('autorole', 'guildMemberUpdate', settings, store, member, member);
  assert.deepEqual(member.given, ['11'], 'without the role that has moderator powers');
  await run('autorole', 'guildMemberUpdate', settings, store, member, member);
  assert.deepEqual(member.given, ['11'], 'a later change to the member gives nothing');

  members[101].user.bot = true;
  await run('autorole', 'guildMemberAdd', settings, store, members[101]);
  assert.deepEqual(members[101].given, ['12']);
});

test('the button gives everyone who is here what newcomers get, once', async () => {
  const { logIn, call, store, guild, members } = await website();
  const admin = await logIn('101');
  const press = async () => (await call(admin, 'POST', 'servers/1/modules/autorole/run/giveMembers')).json() as any;
  assert.match((await press()).error, /Turn on Auto Roles first/);
  store.save('1', autorole, { enabled: true, settings: { ...defaults('autorole'), roles: [] } });
  assert.match((await press()).error, /Select at least one role first/);
  store.save('1', autorole, { enabled: true, settings: { ...defaults('autorole'), roles: ['11'] } });
  guild.client = { options: { intents: new IntentsBitField(['GuildMembers']) } };
  const one = guild.members.fetch;
  guild.members.fetch = async (who?: any) => (who ? one(who) : new Collection(Object.entries(members)));
  members[100].roles.cache.set('11', {});
  members[101].pending = true;
  let release = () => {};
  members[102].roles.add = (ids: string[]) => (members[102].given.push(...ids), new Promise<void>((done) => (release = done)));
  assert.match((await press()).done, /Giving roles to 1 member\./);
  assert.match((await press()).error, /Already in progress: 0 of 1 member done\./);
  release();
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual([members[102].given, members[101].given], [['11'], []], 'whoever has not accepted the rules has to wait');
  assert.partialDeepStrictEqual(readLog(store, '1', {}).entries[0], { title: 'Roles Given to Existing Members', action: '1 member received roles', userId: '101' });
  members[102].roles.cache.set('11', {});
  assert.match((await press()).done, /already has these roles/);
  assert.equal((await call(admin, 'POST', 'servers/1/modules/autorole/run/constructor')).status, 404);
});

/** A server whose invites can be changed: { code: [uses, maxUses, until] }. */
function invited(id: string, start: Record<string, any[]>) {
  const { guild, members } = fakeServer();
  const store = openStore();
  const list = { now: start, asked: 0, vanity: 0 };
  guild.id = id;
  guild.members.me.permissions.has = () => true;
  guild.invites = {
    fetch: async () => (list.asked++, new Collection(Object.entries(list.now).map(([code, [uses, maxUses = 0, until = null]]) => [code, { code, uses, maxUses, expiresTimestamp: until, inviterId: '101' }]))),
  };
  guild.fetchVanityData = async () => ({ code: 'tidepool', uses: list.vanity });
  const settings = { roles: ['11'], invites: [{ id: 'a', link: 'https://discord.gg/raid', roles: ['12'] }, { id: 'b', link: 'tidepool', roles: ['16'] }] };
  for (const role of ['12', '16']) guild.roles.cache.set(role, { ...guild.roles.cache.get('11'), id: role });
  let n = 0;
  /** Someone new, with a member of their own. */
  const join = async (more = {}) => {
    const given: string[] = [];
    const member: any = { ...members[102], id: `7${n++}`, guild, pending: false, user: { bot: false }, roles: { cache: new Map(), add: async (ids: string[]) => given.push(...ids) }, ...more };
    await run('autorole', 'guildMemberAdd', settings, store, member);
    return { member, given };
  };
  const audit = (action: AuditLogEvent, code: string) => run('autorole', 'guildAuditLogEntryCreate', settings, store, { action, changes: [{ key: 'code', old: code }] }, guild);
  return { guild, store, settings, list, join, audit, start: () => track(guild, 'autorole', true, true) };
}

test('members get the roles of the invite they came with, on top of the usual ones', async () => {
  const t = invited('201', { raid: [4], other: [9] });
  await t.start();
  t.list.now = { raid: [5], other: [9] };
  assert.deepEqual((await t.join()).given, ['11', '12']);
  assert.match((readLog(t.store, '201', {}).entries[0] as any).action, /\nInvite raid by @(user)?101$/);
  t.list.now = { raid: [5], other: [10] };
  assert.deepEqual((await t.join()).given, ['11'], 'an invite without roles of its own');
  // Three at once with the same one: each of them counts.
  t.list.now = { raid: [8], other: [10] };
  assert.deepEqual((await Promise.all([t.join(), t.join(), t.join()])).map((j) => j.given), [['11', '12'], ['11', '12'], ['11', '12']]);
  // Two at once with different ones can't be told apart, so neither gets anything for it.
  t.list.now = { raid: [9], other: [11] };
  assert.deepEqual((await Promise.all([t.join(), t.join()])).map((j) => j.given), [['11'], ['11']]);
  assert.equal(readLog(t.store, '201', {}).entries.filter((e) => e.title === 'Invite Unknown').length, 2);
  t.guild.vanityURLCode = 'tidepool';
  t.list.vanity = 50;
  assert.deepEqual((await t.join()).given, ['11'], 'it had those uses before');
  t.list.vanity = 51;
  assert.deepEqual((await t.join()).given, ['11', '16'], "the server's custom link");
});

test('an invite that is gone only counts if it was used up', async () => {
  const later = Date.now() + 60_000;
  const t = invited('202', { raid: [0, 1, later], old: [0, 1, Date.now() - 1] });
  await t.start();
  t.list.now = { raid: [0, 1, later] };
  assert.deepEqual((await t.join()).given, ['11'], 'the other one ran out of time');
  t.list.now = {};
  assert.deepEqual((await t.join()).given, ['11', '12'], 'used for the last time');

  t.list.now = { raid: [0, 1, later] };
  await t.audit(AuditLogEvent.InviteCreate, '');
  t.list.now = {};
  await t.audit(AuditLogEvent.InviteDelete, 'raid');
  assert.deepEqual((await t.join()).given, ['11'], 'someone deleted it');

  // Made and used up before anyone else joined.
  t.list.now = { raid: [0, 1, later] };
  await t.audit(AuditLogEvent.InviteCreate, '');
  t.list.now = {};
  assert.deepEqual((await t.join()).given, ['11', '12']);
});

test('nothing is given for an invite before the uses are known', async () => {
  const t = invited('203', { raid: [4] });
  assert.deepEqual((await t.join()).given, ['11']);
  t.list.now = { raid: [5] };
  assert.deepEqual((await t.join()).given, ['11', '12']);
  t.guild.invites.fetch = async () => Promise.reject(new Error('Discord is down'));
  assert.deepEqual((await t.join()).given, ['11']);
});

test('the invite is remembered until the rules are accepted, and asked for once however many modules want it', async () => {
  const t = invited('204', { raid: [4] });
  await t.start();
  t.list.now = { raid: [5] };
  t.list.asked = 0;
  const { member, given } = await t.join({ pending: true });
  assert.deepEqual(given, []);
  assert.equal((await usedInvite(member))!.code, 'raid');
  assert.equal(t.list.asked, 1);
  member.pending = false;
  await run('autorole', 'guildMemberUpdate', t.settings, t.store, member, member);
  assert.deepEqual(given, ['11', '12']);

  // One module that stops looking doesn't stop the other.
  await track(t.guild, 'activity', true);
  await track(t.guild, 'activity', false, true);
  t.list.now = { raid: [6] };
  assert.deepEqual((await t.join()).given, ['11', '12']);
});

test('invite links are read in every form Discord gives them, and checked when saved', async () => {
  for (const link of ['abc-12', 'discord.gg/abc-12', 'https://discord.gg/abc-12', ' https://discord.com/invite/abc-12/ ', 'https://discord.gg/abc-12?event=1']) assert.equal(codeOf(link), 'abc-12', link);
  for (const link of ['', 'https://example.com/abc', 'two words']) assert.equal(codeOf(link), null, link);
  const check = (invite: any) => () => autorole.check!({ invites: [invite] }, () => false, {} as any);
  assert.throws(check({ link: 'https://example.com/x', roles: ['11'] }), /Invite 1: Enter an invite link/);
  assert.throws(check({ link: 'abc', roles: [] }), /Invite 1: Select at least one role/);

  const { logIn, call } = await website();
  const response = await call(await logIn('101'), 'PUT', 'servers/1/modules/autorole', { enabled: true, settings: { ...defaults('autorole'), invites: [{ id: '', link: 'abc', roles: ['13'] }] } });
  assert.match(((await response.json()) as any).error, /Moderator Powers/, 'an invite hands out no power either');
});
