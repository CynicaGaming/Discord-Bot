import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, IntentsBitField } from 'discord.js';
import { readLog } from '../../core/log.ts';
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
