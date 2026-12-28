import assert from 'node:assert/strict';
import { test } from 'node:test';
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
  assert.match(await save(admin, ['14']), /Above The Bot/);
  assert.match(await save(admin, ['15']), /Managed By An App/);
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
