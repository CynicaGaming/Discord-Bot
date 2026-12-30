import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, SnowflakeUtil } from 'discord.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cases } from '../../core/cases.ts';
import { modules } from '../../core/modules.ts';
import { openStore as open, withDefaults } from '../../core/store.ts';
import { fakeServer, feature, logTo, openStore, run, website, plain } from '../../../test/fake.ts';
import { judge } from './index.ts';

const client = { user: { id: '999' } };
const fields = feature('automod').settings;
let servers = 0;

function setup(rules: any[], more: any = {}) {
  const { guild, members } = fakeServer();
  // Its own id, because what members said last is remembered per server.
  guild.id = `80${++servers}`;
  const store = openStore();
  logTo(store, '22', guild.id);
  const settings: any = withDefaults(fields, { rules: rules.map((r, i) => ({ id: `r${i}`, name: `Rule ${i + 1}`, words: 'bad', ...r })), ...more } as any);
  const channel = guild.channels.cache.get('21');
  const deleted: string[] = [];
  channel.bulkDelete = async (ids: string[]) => void deleted.push(...ids);
  const did: any[] = [];
  for (const m of Object.values<any>(members)) {
    m.user.username = `user${m.id}`;
    Object.assign(m, {
      moderatable: true, kickable: true, bannable: true, send: async (x: any) => void did.push(['dm', plain(x).content]), timeout: async (ms: number) => void did.push(['timeout', ms]),
      kick: async () => void did.push(['kick']), ban: async () => void did.push(['ban']),
    });
  }
  const say = (content: string, { who = '102', now = Date.now(), edit = false, ...extra }: any = {}) =>
    judge({ settings, store }, {
      id: SnowflakeUtil.generate().toString(), guild, client, channel, channelId: '21', member: members[who], content, author: { id: who, bot: false }, attachments: new Collection(), mentions: { users: new Collection(), roles: new Collection() }, ...extra,
    } as any, edit, now);
  const log = guild.channels.cache.get('22').sent;
  const logged = () => log.map((m: any) => m.embeds[0].data.fields.at(-1).value);
  return { guild, members, settings, store, say, deleted, did, log, logged };
}

test('a broken rule is acted on, told and logged', async () => {
  const t = setup([{ punish: 'timeout', minutes: 5, tell: true }]);
  await t.say('all good');
  assert.equal(t.log.length, 0);
  await t.say('so BAD');
  assert.equal(t.deleted.length, 1);
  assert.deepEqual(t.did, [['dm', 'You broke a rule in Test Server: Rule 1.\n-# Sent from Test Server'], ['timeout', 300_000]]);
  assert.deepEqual(t.logged(), ['Deleted the message, Timed out for 5 minutes']);
  assert.match(t.log[0].embeds[0].data.description, /so BAD/);
});

test('only bots, ignored roles and ignored channels are left alone', async () => {
  const t = setup([{}], { ignoredRoles: ['12'], ignoredChannels: ['30'] });
  await t.say('bad', { author: { id: '5', bot: true } });
  await t.say('bad', { channel: { id: '30', isThread: () => false } });
  await t.say('bad', { channel: { id: '31', parentId: '30', isThread: () => true } });
  t.members[102].roles.cache.set('12', {});
  await t.say('bad');
  assert.equal(t.deleted.length + t.log.length, 0);
  await t.say('bad', { who: '101' });
  assert.equal(t.deleted.length, 1, 'administrators follow the rules too');
});

test('the first fitting rule decides', async () => {
  const t = setup([{ remove: false, tell: true }, { punish: 'ban' }]);
  await t.say('bad');
  assert.deepEqual(t.did.map((d) => d[0]), ['dm']);
});

test('a rule that is off is passed over', async () => {
  const t = setup([{ enabled: false, punish: 'ban' }, { punish: 'kick' }]);
  await t.say('bad');
  assert.deepEqual(t.did, [['kick']]);
});

test('a punishment can wait for repeat offenders, and forgets old ones', async () => {
  const t = setup([{ punish: 'kick', strikes: 3, window: 1 }]);
  const start = Date.now();
  for (const minutes of [0, 10, 65, 71]) await t.say('bad', { now: start + minutes * 60_000 });
  assert.equal(t.did.length, 0);
  await t.say('bad', { now: start + 71.5 * 60_000 });
  assert.deepEqual(t.did, [['kick']]);
  await t.say('bad', { now: start + 71.6 * 60_000 });
  assert.equal(t.did.length, 1, 'it starts over after a punishment');
  assert.equal(t.deleted.length, 6);
});

test('a warning is posted where the rule was broken', async () => {
  const t = setup([{ punish: 'warn', strikes: 2 }]);
  const channel = t.guild.channels.cache.get('21');
  t.members[102].toString = () => '<@102>';
  // A real channel answers with the message.
  channel.send = async (m: any) => (channel.sent.push(m), m);
  await t.say('bad');
  assert.equal(channel.sent.length, 0, 'only at the second time');
  await t.say('bad');
  assert.deepEqual(channel.sent, [{ content: '<@102>, please follow the rules: Rule 1.', allowedMentions: { users: ['102'] } }]);
  assert.equal(t.logged().at(-1), 'Deleted the message, Warned in the channel');
  channel.send = async () => Promise.reject(new Error('Missing Access'));
  await t.say('bad');
  await t.say('bad');
  assert.match(t.logged().at(-1), /Couldn't warn/);
});

test('speed and repetition remove the whole burst', async () => {
  const start = Date.now();
  const fast = setup([{ kind: 'spam', count: 3, seconds: 5 }]);
  for (const s of [0, 4, 8]) await fast.say(`m${s}`, { now: start + s * 1000 });
  assert.equal(fast.deleted.length, 0);
  await fast.say('m9', { now: start + 9000 });
  assert.equal(fast.deleted.length, 3);
  assert.deepEqual(fast.logged(), ['Deleted 3 messages']);

  const same = setup([{ kind: 'repeat', count: 2, seconds: 60 }]);
  for (const text of ['Buy now', 'hello', '', '']) await same.say(text);
  assert.equal(same.deleted.length, 0);
  await same.say('buy now ');
  assert.equal(same.deleted.length, 2);
  await same.say('buy now', { edit: true });
  assert.equal(same.deleted.length, 2, 'an edit is not another message');
});

test('edits are judged too, but not link previews', async () => {
  const t = setup([{}]);
  const { guild } = t;
  const message = { id: SnowflakeUtil.generate().toString(), guild, client, channel: guild.channels.cache.get('21'), channelId: '21', member: t.members[102], content: 'bad', author: { bot: false }, attachments: new Collection() };
  await run('automod', 'messageUpdate', t.settings, t.store, { content: 'bad' }, message);
  assert.equal(t.deleted.length, 0);
  await run('automod', 'messageUpdate', t.settings, t.store, { content: 'fine' }, message);
  assert.equal(t.deleted.length, 1);
});

test('what does not work is said in the log', async () => {
  const t = setup([{ punish: 'ban' }]);
  t.members[102].bannable = false;
  t.guild.channels.cache.get('21').bulkDelete = async () => Promise.reject(new Error('Missing Permissions'));
  await t.say('bad');
  assert.match(t.logged()[0], /Couldn't delete.*Couldn't ban/);
});

test('new members are checked by age, picture and name', async () => {
  const join = async (rule: any, user: any) => {
    const t = setup([], { joinRules: [{ id: 'j', name: 'Gate', punish: 'ban', ...rule }] });
    const member = t.members[102];
    Object.assign(member.user, { createdTimestamp: Date.now() - 10 * 86_400_000, avatar: 'x' }, user);
    await run('automod', 'guildMemberAdd', t.settings, t.store, member);
    return t.did.length + t.log.length;
  };
  assert.equal(await join({ kind: 'age', days: 7 }, {}), 0);
  assert.equal(await join({ kind: 'age', days: 11 }, {}), 2);
  assert.equal(await join({ kind: 'age', days: 11, enabled: false }, {}), 0);
  assert.equal(await join({ kind: 'picture' }, {}), 0);
  assert.equal(await join({ kind: 'picture' }, { avatar: null }), 2);
  assert.equal(await join({ kind: 'words', words: 'free nitro' }, { displayName: 'FREE Nitro here' }), 2);
  assert.equal(await join({ kind: 'age', days: 11 }, { bot: true }), 0);
});

test("punishments go on the member's record, if they worked", async () => {
  const t = setup([{ punish: 'timeout', minutes: 5 }]);
  await t.say('bad');
  assert.partialDeepStrictEqual(cases(t.store).of(t.guild.id, '102', 9), [{ number: 1, kind: 'timeout', by_id: null, by_name: 'Auto Mod', reason: 'Rule 1', length: 300_000 }]);
  t.members[102].moderatable = false;
  await t.say('bad');
  assert.equal(cases(t.store).of(t.guild.id, '102', 9).length, 1);
});

test('a rule can be for certain channels, and turned around', async () => {
  const t = setup([{ kind: 'files', not: true, channels: ['21'] }]);
  await t.say('just text', { channel: { id: '23', isThread: () => false } });
  await t.say('a picture', { attachments: new Collection([['1', { name: 'a.png' }]]) as any });
  await t.say('just text', { author: { id: '7', bot: true } });
  assert.equal(t.deleted.length, 0);
  await t.say('just text');
  assert.equal(t.deleted.length, 1);
  const fast = setup([{ kind: 'spam', count: 2, seconds: 5, channels: ['21'] }]);
  await fast.say('a', { channel: { id: '23', isThread: () => false } });
  await fast.say('b');
  assert.equal(fast.deleted.length, 0, 'other channels do not count');
  await fast.say('c');
  assert.equal(fast.deleted.length, 2);
});

test('any message and messages by bots go, but bots are never punished', async () => {
  const bot = { member: null, webhookId: '5', author: { id: '7', bot: true, displayName: 'Hook' } };
  const all = setup([{ kind: 'any', channels: ['21'], punish: 'kick', tell: true }]);
  await all.say('hi', bot);
  await all.say('hi', { author: { id: '102', bot: true, displayName: 'Bot' } });
  await all.say('hi', { author: { id: '999', bot: true } });
  await all.say('hi', { edit: true });
  assert.deepEqual([all.deleted.length, all.did.length], [2, 0], "not the bot's own, and nothing old that is edited");
  await all.say('hi');
  assert.deepEqual([all.deleted.length, all.did.length], [3, 2]);
  const bots = setup([{ kind: 'bots', not: true }]);
  await bots.say('hi', bot);
  await bots.say('hi');
  assert.equal(bots.deleted.length, 1);
  await bots.say('hi', { ...bot, applicationId: '999', client: { user: { id: '999' }, application: { id: '999' } } } as any);
  assert.equal(bots.deleted.length, 1, 'not an answer to a ticket from the website');
});

test("Auto Delete's rules move in once, and none deletes more than before", () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bot-')), 'bot.db');
  const start = (put: Record<string, any> = {}) => {
    const store = open(path, modules);
    for (const [id, state] of Object.entries(put)) store.save('1', { id }, state);
    return store;
  };
  const words = { kind: 'words', words: 'bad', not: false };
  const old = {
    ignoredChannels: ['22'], ignoredRoles: [] as string[], log: '30',
    rules: [
      { id: 'a', enabled: true, name: '', channels: ['21', '22'], filters: [], matchAll: 'all' },
      { id: 'b', name: 'Either', channels: ['21'], filters: [{ id: 'f', ...words }, { id: 'g', kind: 'files', not: true }], matchAll: 'any' },
      { id: 'c', name: 'Both', channels: ['21'], filters: [words, { kind: 'links' }], matchAll: 'all' },
      { id: 'd', name: 'Ignored', channels: ['22'], filters: [] },
      { id: 'e', name: 'Late', channels: ['21'], filters: [], delay: 5 },
      { id: 'f', name: 'People', channels: ['21'], filters: [{ kind: 'bots', not: true }] },
    ],
  };
  const read = (store: any) => {
    const { enabled, settings } = store.get('1', feature('automod'));
    return { enabled, settings, rules: settings.rules.map((r: any) => [r.name, r.kind, r.not, r.channels.join(), r.enabled]) };
  };
  const moved = [
    ['Auto Delete 1', 'any', false, '21', true], ['Either', 'words', false, '21', true], ['Either', 'files', true, '21', true],
    ['Both', 'words', false, '21', false], ['Ignored', 'any', false, '22', false], ['Late', 'any', false, '21', false], ['People', 'bots', true, '21', false],
  ];
  start({ autodelete: { enabled: true, settings: old } }).close();
  start().close();
  const alone = start();
  assert.deepEqual([read(alone).enabled, read(alone).rules], [true, moved]);
  assert.equal(alone.db.prepare("SELECT COUNT(*) AS n FROM module_state WHERE module_id = 'autodelete'").get()!.n, 0);

  // Auto Mod was off, so its own rules stay out of use, and the roles Auto Delete spared are spared.
  const mine = { rules: [{ id: 'm', name: 'Mine', kind: 'caps' }], ignoredRoles: ['11'] };
  const again = (enabled: boolean, on: boolean) => {
    start({ automod: { enabled, settings: mine }, autodelete: { enabled: on, settings: { ...old, ignoredRoles: ['12'] } } }).close();
    const { enabled: isOn, settings, rules } = read(start());
    return [isOn, settings.ignoredRoles, rules[0][4], rules.slice(1).filter((r: any) => r[4]).length];
  };
  assert.deepEqual(again(false, true), [true, ['11', '12'], false, 3]);
  assert.deepEqual(again(true, true), [true, ['11'], true, 0], 'a role that would lose its exception turns the rules off');
  assert.deepEqual(again(true, false), [true, ['11'], true, 0]);
  assert.deepEqual(again(false, false), [false, ['11'], true, 0]);
});

test('the website wants rules that do something, and asks for what they need', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const save = async (settings: any) => (await call(admin, 'PUT', 'servers/1/modules/automod', { enabled: true, settings: withDefaults(fields, settings) })).json() as any;
  assert.match((await save({ rules: [{ name: 'x', kind: 'invites', remove: false }] })).error, /Message Rules, Rule 1: Select at least one action\./);
  assert.match((await save({ joinRules: [{ name: 'x' }] })).error, /New Member Rules, Rule 1: Select at least one action\./);
  assert.match((await save({ rules: [{ name: 'x', kind: 'any' }] })).error, /Select at least one channel\. Otherwise, this affects nearly every message/);
  assert.match((await save({ rules: [{ name: 'x', kind: 'files', not: true }] })).error, /Select at least one channel\. Otherwise, this affects nearly every message/);
  assert.match((await save({ rules: [{ name: 'x', kind: 'bots', remove: false, punish: 'kick' }] })).error, /Bots can't be punished/);
  assert.match((await save({ rules: [{ name: 'x', kind: 'invites', channels: ['404'] }] })).error, /Rule 1: The selected channels no longer exist\. Select another, or remove this entry\./);
  assert.equal((await save({ rules: [{ name: 'x', kind: 'any', channels: ['21'] }] })).error, undefined);
  guild.members.me.permissions = guild.members.me.permissions.remove('BanMembers', 'Administrator');
  assert.equal((await save({ rules: [{ name: 'x', kind: 'invites' }] })).warning, undefined);
  assert.match((await save({ rules: [{ name: 'x', kind: 'invites', punish: 'ban' }] })).warning, /Ban Members/);
});
