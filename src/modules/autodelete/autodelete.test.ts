import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, SnowflakeUtil } from 'discord.js';
import { readLog } from '../../core/log.ts';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';
import { sweep } from './index.ts';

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

test('a delay is kept through a restart, and a pin saves a message', async () => {
  const t = setup({ delay: 2, unit: 'hours' });
  const first = await t.say();
  const pinned = await t.say();
  await sweep(t.client, t.store);
  assert.deepEqual(t.deleted, []);
  t.channel.messages = { fetchPins: async () => ({ items: [{ message: { id: pinned } }] }) };
  await run('autodelete', 'channelPinsUpdate', t.settings, t.store, t.channel);
  await sweep(t.client, t.store, Date.now() + 3 * 3_600_000);
  assert.deepEqual(t.deleted, [first]);
  assert.partialDeepStrictEqual(readLog(t.store, '1', {}).entries, [{ title: 'Message Deleted', userId: '102', channel: 'channel21', text: 'hi' }]);
  await sweep(t.client, t.store, Date.now() + 3 * 3_600_000);
  assert.equal(t.deleted.length, 1);
});

test('messages that were waiting before the log knew their text still go', async () => {
  const t = setup({ delay: 1, unit: 'hours' });
  t.store.db.exec("CREATE TABLE doomed (channel_id TEXT, message_id TEXT, guild_id TEXT, rule_id TEXT, due INTEGER); INSERT INTO doomed VALUES ('21', '1449000000000000000', '1', 'r', 5)");
  t.store.db.exec(feature('autodelete').tables!);
  t.channel.messages = { delete: async (id: string) => void t.deleted.push(id) };
  await sweep(t.client, t.store);
  assert.deepEqual(t.deleted, ['1449000000000000000']);
});

test('a rule that is off deletes nothing, not even what it had planned', async () => {
  const off = setup({ enabled: false });
  await off.say();
  assert.equal(off.deleted.length, 0);

  const t = setup({ delay: 1, unit: 'hours' });
  await t.say();
  t.store.save('1', feature('autodelete'), { enabled: true, settings: { ...t.settings, rules: [{ ...(t.settings.rules as any)[0], enabled: false }] } });
  await sweep(t.client, t.store, Date.now() + 2 * 3_600_000);
  assert.equal(t.deleted.length, 0);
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
