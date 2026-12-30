import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, Collection, GatewayIntentBits, IntentsBitField, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { dayIn } from '../../core/zone.ts';
import { defaults, fakeServer, feature, openStore, run, website, zoneIs } from '../../../test/fake.ts';
import { nameOf, syncCounters } from './counters.ts';
import { daysUntil, hours, stats } from './data.ts';
import { syncActivityRoles } from './roles.ts';
import { look } from './index.ts';
import { ofServer, report } from './show.ts';

const { Connect, SendMessages, ViewChannel } = PermissionFlagsBits;

/** A server that keeps the channels it is told to make. */
function setUp(settings: Record<string, any> = {}, isOn = true) {
  const store = openStore();
  const { guild, members } = fakeServer();
  guild.client = { options: { intents: new IntentsBitField([GatewayIntentBits.GuildMembers]) }, user: { id: '999' }, users: { fetch: async () => null } };
  guild.voiceStates = { cache: new Collection() };
  guild.members.cache = new Collection(Object.entries(members));
  guild.premiumSubscriptionCount = 14;
  const made: any[] = [];
  guild.channels.create = async (options: any) => {
    const channel = {
      ...options, id: `90${made.length}`, parentId: options.parent, edits: [] as any[], isTextBased: () => true, isThread: () => false,
      async edit(changes: any) { this.edits.push(changes); this.name = changes.name; },
      async delete() { guild.channels.cache.delete(this.id); },
    };
    made.push(channel);
    guild.channels.cache.set(channel.id, channel);
    return channel;
  };
  const desk: any = { store, settings: { ...defaults('stats'), ...settings } };
  store.save('1', { id: 'stats' }, { enabled: isOn, settings: desk.settings });
  const today = dayIn('UTC', Date.now());
  return { store, guild, members, desk, made, today, data: stats(store) };
}
const counter = (id: string, count: string, more = {}) => ({ id, count, roles: [], name: '', ...more });
const say = (t: ReturnType<typeof setUp>, more: any = {}, settings = {}) =>
  run('stats', 'messageCreate', settings, t.store, { guild: t.guild, channel: t.guild.channels.cache.get('21'), author: { id: '102', bot: false }, webhookId: null, system: false, ...more });

test('messages of members count, in the channel a thread belongs to', async () => {
  const t = setUp();
  await say(t);
  await say(t, { channel: { id: '77', isThread: () => true, parentId: '21' } });
  await say(t, { author: { id: '5', bot: true } });
  await say(t, { webhookId: '6' });
  await say(t, { system: true });
  await say(t, {}, { ignoredChannels: ['21'] });
  assert.deepEqual(t.data.top('1', 'channel', 'messages', t.today).map((u) => ({ ...u })), [{ id: '21', messages: 2, voice: 0 }]);
  assert.deepEqual(t.data.top('1', 'member', 'messages', t.today).map((u) => ({ ...u })), [{ id: '102', messages: 2, voice: 0 }]);
  assert.deepEqual(t.data.top('2', 'member', 'messages', t.today), [], 'another server');
});

test('a minute in voice counts for everyone but bots and those in the AFK channel, and old days are thrown out', async () => {
  const t = setUp({ keepDays: 7, ignoredChannels: ['34'] });
  t.guild.afkChannelId = '33';
  const states = { 100: ['31', false], 101: ['31', false], 102: ['33', false], 103: ['31', true], 104: [null, false], 105: ['34', false] } as const;
  for (const [id, [channelId, bot]] of Object.entries(states)) t.guild.voiceStates.cache.set(id, { id, channelId, member: { user: { bot } } });
  t.data.add('1', '2020-01-01', 'messages', '21', '102');
  const client: any = { guilds: { cache: new Collection([['1', t.guild]]) } };
  const now = Date.now() + 61_000;
  await look(client, t.store, now);
  await look(client, t.store, now + 10_000);
  const from = dayIn('UTC', now);
  assert.deepEqual(t.data.top('1', 'member', 'voice', from).map((u) => [u.id, u.voice]), [['100', 1], ['101', 1]]);
  assert.deepEqual(t.data.top('1', 'channel', 'voice', from).map((u) => [u.id, u.voice]), [['31', 2]]);
  assert.deepEqual(t.data.top('1', 'member', 'messages', '2000-01-01'), []);
  assert.equal(t.data.perDay('1', [from])[0].members, 1204);
});

test("days are the server's own, and one that the bot missed keeps the number of members", async () => {
  const t = setUp();
  zoneIs(t.store, 'Pacific/Kiritimati');
  await run('stats', 'guildMemberAdd', {}, t.store, { guild: t.guild });
  await run('stats', 'guildMemberRemove', {}, t.store, { guild: t.guild });
  assert.equal(t.data.since('1'), dayIn('Pacific/Kiritimati', Date.now()));
  t.data.members('2', '2026-03-07', 10);
  t.data.members('2', '2026-03-09', 12);
  const days = daysUntil('2026-03-10', 5);
  assert.deepEqual(days, ['2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10']);
  assert.deepEqual(t.data.perDay('2', days).map((d) => d.members), [10, 10, 10, 12, 12]);
  assert.deepEqual([hours(0), hours(59), hours(90), hours(74_880)], ['0 min', '59 min', '1.5 h', '1,248 h']);
});

test('only channels that the viewer can see are named', () => {
  const t = setUp();
  for (const id of ['21', '22']) t.data.add('1', t.today, 'messages', id, '102');
  const { embeds } = ofServer(t.store, t.guild, t.members[102], 7) as any;
  const fields = embeds[0].data.fields as { name: string; value: string }[];
  assert.equal(fields.find((f) => f.name === 'Messages')!.value, '2');
  assert.equal(fields.find((f) => f.name === 'Top Channels')!.value, '<#21> 1');
});

test('counters are channels that nobody can join, with a number', async () => {
  const settings = { category: '40', counters: [counter('a', 'members'), counter('b', 'role', { roles: ['11', '12'] }), counter('c', 'boosts', { name: '🚀 {count} of {max}' })] };
  const t = setUp(settings);
  t.members[102].roles.cache.set('11', {});
  t.guild.memberCount = 3;
  const overwrite = (id: string, allow: bigint, deny: bigint) => [id, { id, type: 0, allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny) }] as const;
  t.guild.channels.cache.set('40', { id: '40', type: ChannelType.GuildCategory, isThread: () => false, permissionOverwrites: { cache: new Collection([overwrite('1', 0n, ViewChannel), overwrite('11', ViewChannel | Connect, SendMessages)]) } });
  assert.equal(await syncCounters(t.desk, t.guild, { isSave: true }), undefined);
  assert.deepEqual(t.made.map((c) => c.name), ['Members: 3', 'role11, role12: 1', '🚀 14 of {max}']);
  const [all, role, bot] = [0, 1, 2].map((i) => t.made[0].permissionOverwrites.find((o: any) => o.id === ['1', '11', '999'][i]));
  assert.deepEqual([all.allow, all.deny], [0n, ViewChannel | Connect], 'as hidden as the category');
  assert.deepEqual([role.allow, role.deny], [ViewChannel, SendMessages]);
  assert.ok(bot.allow & Connect, 'or the bot could not rename it');

  t.guild.memberCount = 1200;
  await syncCounters(t.desk, t.guild);
  assert.deepEqual(t.made.map((c) => c.edits.length), [1, 0, 0], 'only what changed is renamed');
  assert.equal(t.made[0].name, 'Members: 1,200');

  // Deleted in Discord: it stays away until someone saves.
  await t.made[1].delete();
  await syncCounters(t.desk, t.guild);
  assert.equal(t.made.length, 3);
  await syncCounters(t.desk, t.guild, { isSave: true });
  assert.equal(t.made.length, 4);

  t.desk.settings.counters = [settings.counters[0]];
  await syncCounters(t.desk, t.guild, { isSave: true });
  assert.deepEqual([...t.guild.channels.cache.keys()].filter((id) => id.startsWith('90')), ['900']);
  await syncCounters(t.desk, t.guild, { enabled: false, isSave: true });
  assert.deepEqual([...t.guild.channels.cache.keys()], ['21', '22', '40']);
  assert.equal(t.data.counters('1').size, 0);
});

test('a counter that fails leaves the others alone, and the admin hears about it', async () => {
  const t = setUp({ counters: [counter('a', 'boosts'), counter('b', 'members')] });
  const { create } = t.guild.channels;
  t.guild.channels.create = async (options: any) => (options.name.startsWith('Boosts') ? Promise.reject(new Error('no')) : create(options));
  assert.match((await syncCounters(t.desk, t.guild, { isSave: true }))!, /couldn't be updated/);
  assert.deepEqual(t.made.map((c) => c.name), ['Members: 1,204']);
  t.guild.members.me.permissions = new PermissionsBitField(0n);
  assert.match((await syncCounters(t.desk, t.guild, { isSave: true }))!, /missing permissions: Manage Channels, View Channel, Connect/);
});

test('members are only told apart when Discord says who they are', async () => {
  const t = setUp();
  let asked = 0;
  t.guild.id = '77';
  t.guild.members.fetch = async () => void asked++;
  t.members[101].user.bot = true;
  assert.equal(await nameOf(t.guild, counter('a', 'people') as any, t.store), 'Members: 2');
  assert.equal(await nameOf(t.guild, counter('a', 'bots') as any, t.store), 'Bots: 1');
  assert.equal(asked, 1, 'once, not for every counter');
  t.guild.client.options.intents = new IntentsBitField();
  assert.equal(await nameOf(t.guild, counter('a', 'bots') as any, t.store), null);
});

test('a counter needs its number, and roles if it counts them', () => {
  const check = (entry: any) => () => feature('stats').check!({ ...defaults('stats'), counters: [entry] }, () => false, {} as any);
  assert.throws(check(counter('a', 'role')), /Counter 1: Select at least one role/);
  assert.throws(check(counter('a', 'members', { name: 'Members' })), /must include \{count\}/);
  check(counter('a', 'members', { name: '{count} here' }))();
});

test('the website gets the statistics, for those with access to the server', async () => {
  const { store, logIn, call, guild } = await website();
  const today = dayIn('UTC', Date.now());
  store.save('1', { id: 'stats' }, { enabled: true, settings: defaults('stats') });
  guild.members.cache = new Collection();
  for (let i = 0; i < 3; i++) stats(store).add('1', today, 'messages', '21', '102');
  stats(store).members('1', today, 1204);
  const cookie = await logIn('100');
  const found: any = await (await call(cookie, 'GET', 'servers/1/modules/stats/report?days=30')).json();
  assert.equal(found.charts[0].value, '3');
  assert.equal(found.charts[0].points.length, 30);
  assert.deepEqual(found.charts[0].tops.map((top: any) => top.rows), [[{ name: '#channel21', value: '3', share: 1 }], [{ name: 'user102', value: '3', share: 1 }]]);
  assert.equal((await call(await logIn('102'), 'GET', 'servers/1/modules/stats/report?days=30')).status, 404);
  assert.equal((await call(cookie, 'GET', 'servers/1/modules/roll/report')).status, 404);

  const lengths = [];
  for (const days of [1, 91, 364]) lengths.push((await report(store, guild, days)).charts[0].points.length);
  assert.deepEqual(lengths, [1, 13, 13], 'weeks, then four at a time');
});

test('the preview shows counters as channels, with the open one lit up', async () => {
  const t = setUp({ category: '40', counters: [counter('a', 'members'), counter('b', 'boosts', { name: '🚀 {count}' })] });
  t.guild.channels.cache.set('40', { id: '40', name: 'Stats', type: ChannelType.GuildCategory, isThread: () => false });
  const shown = async (...where: any[]) => (await feature('stats').messages!(t.desk, { guild: t.guild } as any, ...where))[0].channels;
  assert.deepEqual(await shown(1), { category: 'Stats', channels: [{ name: 'Members: 1,204', isOpen: false }, { name: '🚀 14', isOpen: true }] });
  assert.ok((await shown(0, 'Counters'))!.channels.every((c) => !c.isOpen));
});

test('activity roles come and go, and only those the bot gave', async () => {
  const rule = (kind: string, role: string, more: any = {}) => ({ id: role, name: role, kind, roles: [role], messages: 3, voice: 1, days: 7, ...more });
  const t = setUp({ activity: [rule('active', '12'), rule('inactive', '13')], activityIgnored: ['99'] });
  const now = Date.now();
  const day = (ago: number) => dayIn('UTC', now - ago * 86_400_000);
  const has: Record<string, Map<string, any>> = {};
  const person = (id: string, joined = 0, bot = false) => {
    const cache = (has[id] = new Map());
    t.guild.members.cache.set(id, { ...t.members['102'], id, guild: t.guild, joinedTimestamp: joined, user: { id, bot }, roles: { cache, add: async (ids: string[]) => ids.forEach((r) => cache.set(r, {})), remove: async (ids: string[]) => ids.forEach((r) => cache.delete(r)) } });
  };
  t.guild.roles.cache.set('13', { ...t.guild.roles.cache.get('12'), id: '13' });
  t.guild.members.cache.clear();
  person('201');
  person('202');
  person('203', now - 86_400_000);
  person('204', 0, true);
  person('205');
  person('206');
  has['205'].set('99', {});
  t.guild.members.fetch = async () => t.guild.members.cache;
  const roles = () => Object.fromEntries(Object.entries(has).map(([id, r]) => [id, [...r.keys()].join()]));
  for (let i = 0; i < 3; i++) t.data.add('1', day(2), 'messages', '21', '201');
  for (let i = 0; i < 60; i++) t.data.add('1', day(6), 'voice', '21', '206');
  t.data.add('1', day(8), 'messages', '21', '202');
  t.data.members('1', day(1), 5);
  await syncActivityRoles(t.desk, t.guild, now);
  assert.deepEqual(roles(), { 201: '12', 202: '', 203: '', 204: '', 205: '99', 206: '12' }, 'nobody is inactive before a week was counted');
  t.data.members('1', day(6), 5);
  await syncActivityRoles(t.desk, t.guild, now);
  assert.deepEqual(roles(), { 201: '12', 202: '13', 203: '', 204: '', 205: '99', 206: '12' });

  // Given by hand, so it stays.
  has['202'].set('12', {});
  const later = now + 5.5 * 86_400_000;
  await syncActivityRoles(t.desk, t.guild, later);
  assert.deepEqual(roles(), { 201: '13', 202: '13,12', 203: '', 204: '', 205: '99', 206: '13' });
  t.desk.settings.activity = [];
  await syncActivityRoles(t.desk, t.guild, later);
  assert.deepEqual(roles(), { 201: '', 202: '12', 203: '', 204: '', 205: '99', 206: '' }, 'a rule that is gone takes its roles along');
});
