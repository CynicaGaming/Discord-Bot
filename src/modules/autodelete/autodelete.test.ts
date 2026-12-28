import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, SnowflakeUtil } from 'discord.js';
import { readLog } from '../../core/log.ts';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';

const fields = feature('autodelete').settings;

function setup(rule: any, more: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  const settings = withDefaults(fields, { rules: [{ id: 'r', channels: ['21'], ...rule }], ...more } as any);
  store.save('1', feature('autodelete'), { enabled: true, settings });
  const channel = guild.channels.cache.get('21');
  const deleted: string[] = [];
  channel.bulkDelete = async (ids: string[]) => void deleted.push(...ids);
  const client: any = { user: { id: '999' }, guilds: { cache: new Map([['1', guild]]) } };
  const say = async (who = '102', extra: any = {}) => {
    const id = SnowflakeUtil.generate().toString();
    const member = members[who];
    await run('autodelete', 'messageCreate', settings, store, {
      id, guild, channel, client, member, content: 'hi', author: { id: who, bot: false }, attachments: new Collection(), mentions: { users: new Collection(), roles: new Collection() }, ...extra,
    });
    return id;
  };
  return { guild, members, store, settings, channel, deleted, client, say };
}

test('fitting messages go, by anyone, except in ignored channels and by ignored roles', async () => {
  const t = setup({ channels: ['21', '22'] }, { ignoredRoles: ['12'], ignoredChannels: ['22'] });
  await t.say();
  await t.say('101');
  await t.say('102', { member: null, webhookId: '5', author: { id: '7', bot: true } });
  assert.equal(t.deleted.length, 3, 'moderators and bots are not special');
  await t.say('102', { channel: { id: '22', isThread: () => false } });
  await t.say('102', { channel: { id: '30', parentId: '22', isThread: () => true } });
  await t.say('102', { channel: { id: '23', isThread: () => false } });
  await t.say('102', { author: { id: '999', bot: true } });
  t.members[102].roles.cache.set('12', {});
  await t.say();
  assert.equal(t.deleted.length, 3, "never the bot's own messages");
});

test('a rule that is off deletes nothing, and what goes is logged', async () => {
  const off = setup({ enabled: false });
  await off.say();
  assert.equal(off.deleted.length, 0);
  const t = setup({ name: 'Clean' });
  await t.say();
  assert.partialDeepStrictEqual(readLog(t.store, '1', {}).entries, [{ title: 'Message Deleted', action: 'Clean', userId: '102', channel: 'channel21', text: 'hi' }]);
});

test('a rule that used to wait is off until someone looks at it', () => {
  const store = openStore();
  const rules = [{ id: 'a', channels: ['21'], delay: 24, unit: 'hours' }, { id: 'b', channels: ['21'], delay: 0, unit: 'seconds' }];
  store.save('1', feature('autodelete'), { enabled: true, settings: { rules } as any });
  const { settings } = store.get('1', feature('autodelete'));
  assert.deepEqual((settings.rules as any[]).map((r) => [r.id, r.enabled, 'delay' in r]), [['a', false, false], ['b', true, false]]);
  assert.deepEqual(store.get('2', feature('autodelete')).settings.rules, []);
});

test('the website checks rules and warns about missing permissions', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const save = async (rule: any) =>
    (await call(admin, 'PUT', 'servers/1/modules/autodelete', { enabled: true, settings: withDefaults(fields, { rules: [rule] } as any) })).json() as any;
  assert.match((await save({})).error, /Rule 1: Pick at least one channel/);
  assert.match((await save({ channels: ['21'], filters: [{ kind: 'words' }] })).error, /Rule 1: Filter 1: Words, One Per Line can't be empty/);
  assert.equal((await save({ channels: ['21'] })).warning, undefined);
  guild.members.me.permissions = guild.members.me.permissions.remove('ManageMessages', 'Administrator');
  assert.match((await save({ channels: ['21'] })).warning, /missing: Manage Messages/);
});
