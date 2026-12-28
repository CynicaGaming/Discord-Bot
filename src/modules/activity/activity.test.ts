import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuditLogEvent as A, Collection, PermissionFlagsBits as P } from 'discord.js';
import { readLog } from '../../core/log.ts';
import { ours } from '../../core/messages.ts';
import { fakeServer, feature, openStore, run, website, defaults } from '../../../test/fake.ts';
import { patience } from './index.ts';

patience.ms = 0;
const client: any = { user: { id: '999' }, users: { cache: new Map([['101', { displayName: 'Mod' }]]), fetch: async (id: string) => ({ displayName: `person${id}` }) } };

function setup(more: any = {}) {
  const { guild, members } = fakeServer();
  guild.client = client;
  guild.members.cache = new Map(Object.entries(members));
  const store = openStore();
  const settings = { log: '22', ...more };
  const fire = (event: string, ...args: any[]) => run('activity', event, settings, store, ...args);
  let count = 0;
  const message = (content: string, extra: any = {}): any => ({
    id: `m${++count}`, guild, client, channelId: '21', channel: guild.channels.cache.get('21'), content, partial: false, author: { id: '102', bot: false, displayName: 'user102' }, member: members[102], createdTimestamp: Date.now() - 65_000,
    editedTimestamp: Date.now(), url: 'https://discord.com/x', attachments: new Collection(), mentions: { users: new Collection(), roles: new Collection(), everyone: false }, ...extra,
  });
  const audit = (action: A, more: any) => fire('guildAuditLogEntryCreate', { action, executorId: '101', targetId: '102', changes: [], reason: null, extra: null, target: null, ...more }, guild);
  const all = () => readLog(store, '1', { moduleId: 'activity' }).entries as any[];
  return { guild, members, store, fire, message, audit, all, last: () => all()[0], posted: (id = '22') => guild.channels.cache.get(id).sent };
}

test('deleted and edited messages are logged with their text, and say who if Discord does', async () => {
  const t = setup();
  await t.fire('messageDelete', t.message('bye'));
  assert.partialDeepStrictEqual(t.last(), { title: 'Message Deleted', level: 1, userId: '102', channel: 'channel21', text: 'bye', action: '' });
  await t.audit(A.MessageDelete, { extra: { channel: { id: '21' }, count: 1 } });
  await t.fire('messageDelete', t.message('rude'));
  assert.equal(t.last().action, 'By @user101');
  await t.fire('messageDelete', t.message('hey', { mentions: { users: new Collection([['101', { id: '101', bot: false }]]), roles: new Collection(), everyone: false } }));
  assert.partialDeepStrictEqual(t.last(), { title: 'Ghost Ping', level: 2 });
  assert.match(t.last().action, /^Mentioned @user101, then deleted after 1 minute/);
  await t.fire('messageDelete', { id: 'x', partial: true, author: null, member: null, guild: t.guild, client, channelId: '21', channel: t.guild.channels.cache.get('21') });
  assert.match(t.last().action, /not known/);

  await t.fire('messageUpdate', t.message('one'), t.message('two'));
  assert.partialDeepStrictEqual(t.last(), { title: 'Message Edited', text: 'Before:\none\n\nAfter:\ntwo' });
  const before = t.all().length;
  await t.fire('messageUpdate', t.message('same'), t.message('same'));
  await t.fire('messageUpdate', { partial: true }, t.message('old', { editedTimestamp: null }));
  assert.equal(t.all().length, before, 'a link preview is not an edit');
  assert.equal(t.posted().length > 0, true);
});

test('what is ignored, turned off or in another entry is left out', async () => {
  const t = setup({ ignoredChannels: ['23'], ignoredRoles: ['12'], pins: false });
  await t.fire('messageDelete', t.message('x', { channelId: '23', channel: { id: '23', isThread: () => false } }));
  await t.fire('messageDelete', t.message('x', { channel: { id: '30', parentId: '23', isThread: () => true } }));
  await t.fire('messageDelete', t.message('x', { author: { id: '7', bot: true } }));
  await t.fire('messageDelete', t.message('x', { author: { id: '999', bot: true } }));
  const mine = t.message('spam');
  ours.set(mine.id, true);
  await t.fire('messageDelete', mine);
  await t.audit(A.MessagePin, { extra: { channel: { id: '21' }, messageId: '1' } });
  await t.audit(A.ChannelDelete, { executorId: '999', changes: [{ key: 'name', old: 'x' }] });
  t.members[102].roles.cache.set('12', {});
  await t.fire('messageDelete', t.message('x'));
  assert.equal(t.all().length, 0);
  await t.audit(A.MemberBanAdd, { targetId: '100' });
  assert.equal(t.all().length, 1, 'what is done to them counts');
});

test('bulk deletions keep what was written', async () => {
  const t = setup();
  const channel = t.guild.channels.cache.get('21');
  Object.assign(channel, { guild: t.guild, client });
  await t.fire('messageDeleteBulk', new Collection([['2', t.message('second', { createdTimestamp: 2 })], ['1', t.message('first', { createdTimestamp: 1 })], ['3', { id: '3', partial: true }]]), channel);
  assert.partialDeepStrictEqual(t.last(), { title: 'Messages Deleted In Bulk', level: 2, action: '3 messages, 2 with known text', text: 'user102: first\nuser102: second' });
});

test('joins flag new accounts, and leaving after a kick is not logged twice', async () => {
  const t = setup();
  const joining = (days: number) => ({ guild: t.guild, id: '102', displayName: 'user102', user: { id: '102', bot: false, createdTimestamp: Date.now() - days * 86_400_000 } });
  await t.fire('guildMemberAdd', joining(400));
  assert.partialDeepStrictEqual(t.last(), { title: 'Joined', level: 1, action: 'Account is 1 year old' });
  await t.fire('guildMemberAdd', joining(3));
  assert.partialDeepStrictEqual(t.last(), { title: 'Joined With A New Account', level: 2 });
  const leaving = { ...joining(1), partial: false, joinedTimestamp: Date.now() - 86_400_000 * 45, roles: { cache: new Collection([['1', { id: '1' }], ['11', { id: '11' }]]) } };
  await t.fire('guildMemberRemove', leaving);
  assert.partialDeepStrictEqual(t.last(), { title: 'Left', action: 'Was here for 1 month\nHad @role11' });
  await t.audit(A.MemberKick, { reason: 'Spam' });
  assert.partialDeepStrictEqual(t.last(), { title: 'Kicked', level: 2, userId: '102', action: 'By @user101\nReason: Spam' });
  const count = t.all().length;
  await t.fire('guildMemberRemove', leaving);
  assert.equal(t.all().length, count);
});

test('the invite someone used is found by counting', async () => {
  const t = setup({ invited: true });
  t.guild.id = '77';
  let uses = [1, 5];
  t.guild.members.me.permissions.has = () => true;
  t.guild.invites = { fetch: async () => new Collection(uses.map((n, i) => [`code${i}`, { code: `code${i}`, uses: n, inviterId: '101' }])) };
  const join = () => t.fire('guildMemberAdd', { guild: t.guild, id: '102', displayName: 'x', user: { bot: false, createdTimestamp: 0 } });
  const said = () => (readLog(t.store, '77', {}).entries[0] as any).action.split('\n')[1];
  await join();
  uses = [1, 6];
  await join();
  assert.equal(said(), 'Invite code1 by @user101');
  uses = [2, 7];
  await join();
  assert.equal(said(), 'Invite not known', 'two at once can not be told apart');
  uses = [2];
  await join();
  assert.equal(said(), 'Invite code1 by @user101', 'gone after its last use');
});

test("Discord's audit log is told in words", async () => {
  const t = setup({ events: true });
  t.guild.roles.cache.get('11').permissions = { bitfield: P.BanMembers };
  const say = async (action: A, more: any) => {
    const before = t.all().length;
    await t.audit(action, more);
    const [entry] = t.all();
    return t.all().length === before ? null : [entry.title, entry.level, entry.action, entry.userId];
  };
  assert.deepEqual(await say(A.MemberRoleUpdate, { changes: [{ key: '$add', new: [{ id: '11', name: 'Mod' }] }, { key: '$remove', new: [{ id: '12', name: 'New' }] }] }), ['Roles Changed', 2, 'Added @Mod\nRemoved @New\nBy @user101', '102']);
  assert.deepEqual(await say(A.MemberUpdate, { changes: [{ key: 'communication_disabled_until', new: new Date(Date.now() + 3_599_000).toISOString() }] }), ['Timed Out', 2, 'For 1 hour\nBy @user101', '102']);
  assert.deepEqual(await say(A.MemberUpdate, { executorId: '102', changes: [{ key: 'nick', old: 'A', new: 'B' }] }), ['Nickname Changed', 1, 'A → B', '102']);
  assert.deepEqual(await say(A.MemberUpdate, { changes: [{ key: 'mute', new: true }] }), ['Muted In Voice', 1, 'By @user101', '102']);
  assert.deepEqual(await say(A.ChannelCreate, { targetId: '50', changes: [{ key: 'name', new: 'raids' }, { key: 'type', new: 0 }, { key: 'nsfw', new: false }, { key: 'rate_limit_per_user', new: 5 }] }), ['Channel Created', 1, '#raids\nSlowmode Seconds: 5', '101']);
  assert.deepEqual(await say(A.ChannelUpdate, { targetId: '21', target: { name: 'raids' }, changes: [{ key: 'topic', new: 'Hi' }] }), ['Channel Changed', 1, '#raids\nTopic: None → Hi', '101']);
  assert.equal(await say(A.ChannelUpdate, { targetId: '21', target: { name: 'raids' }, changes: [{ key: 'position', old: 1, new: 2 }] }), null, 'moving something is not news');
  assert.deepEqual(await say(A.ChannelDelete, { changes: [{ key: 'name', old: 'raids' }, { key: 'topic', old: 'Hi' }] }), ['Channel Deleted', 2, '#raids', '101']);
  assert.deepEqual(await say(A.ChannelOverwriteUpdate, { targetId: '21', extra: { id: '1', name: '@everyone', type: '0' }, changes: [{ key: 'allow', old: '0', new: String(P.SendMessages) }, { key: 'deny', old: String(P.SendMessages), new: '0' }] }), ['Channel Permissions Changed', 1, 'For @everyone\nAllowed: Send Messages\nNo Longer Denied: Send Messages', '101']);
  assert.deepEqual(await say(A.RoleUpdate, { target: { name: 'Mod' }, changes: [{ key: 'permissions', old: '0', new: String(P.BanMembers) }] }), ['Role Changed', 2, '@Mod\nAllowed: Ban Members', '101']);
  assert.deepEqual(await say(A.GuildUpdate, { changes: [{ key: 'name', old: 'A', new: 'B' }, { key: 'icon_hash', old: 'x', new: 'y' }, { key: 'owner_id', old: '100', new: '101' }] }), ['Server Settings Changed', 1, 'Name: A → B\nIcon Changed\nOwner: @user100 → @user101', '101']);
  assert.deepEqual(await say(A.BotAdd, { targetId: '555' }), ['Bot Added', 2, 'By @user101', '555']);
  assert.deepEqual(await say(A.AutoModerationBlockMessage, { executorId: '102', extra: { autoModerationRuleName: 'Slurs', channel: { id: '21' } } }), ["Blocked By Discord's AutoMod", 2, 'Rule: Slurs', '102']);
  assert.equal(await say(A.InviteCreate, {}), null, 'off unless someone wants it');
  assert.equal(await say(A.HomeSettingsUpdate, {}), null);
});

test('voice and each page can have a channel of their own', async () => {
  const t = setup({ voice: true, voiceLog: '21' });
  const state = (channelId: string | null) => ({ guild: t.guild, member: t.members[102], channelId });
  await t.fire('voiceStateUpdate', state(null), state('21'));
  await t.fire('voiceStateUpdate', state('21'), state('22'));
  assert.partialDeepStrictEqual(t.last(), { title: 'Switched Voice Channels', action: 'From #channel21', channel: 'channel22' });
  await t.fire('voiceStateUpdate', state('22'), state('22'));
  assert.equal(t.all().length, 2);
  assert.deepEqual([t.posted('21').length, t.posted('22').length], [2, 0]);
});

test('the website says which permission is missing', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const save = async () => (await (await call(admin, 'PUT', 'servers/1/modules/activity', { enabled: true, settings: defaults('activity') })).json()) as any;
  assert.equal((await save()).warning, undefined);
  guild.members.me.permissions = guild.members.me.permissions.remove('ViewAuditLog', 'Administrator');
  assert.match((await save()).warning, /missing: View Audit Log/);
});
