import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, SnowflakeUtil } from 'discord.js';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';
import { judge } from './index.ts';

const fields = feature('automod').settings;
let servers = 0;

function setup(rules: any[], more: any = {}) {
  const { guild, members } = fakeServer();
  // Its own id, because what members said last is remembered per server.
  guild.id = `80${++servers}`;
  const store = openStore();
  const settings: any = withDefaults(fields, { log: '22', rules: rules.map((r, i) => ({ id: `r${i}`, name: `Rule ${i + 1}`, words: 'bad', ...r })), ...more } as any);
  const channel = guild.channels.cache.get('21');
  const deleted: string[] = [];
  channel.bulkDelete = async (ids: string[]) => void deleted.push(...ids);
  const did: any[] = [];
  for (const m of Object.values<any>(members)) {
    m.user.username = `user${m.id}`;
    Object.assign(m, {
      moderatable: true, kickable: true, bannable: true, send: async (x: any) => void did.push(['dm', x]), timeout: async (ms: number) => void did.push(['timeout', ms]),
      kick: async () => void did.push(['kick']), ban: async () => void did.push(['ban']),
    });
  }
  const say = (content: string, { who = '102', now = Date.now(), edit = false, ...extra }: any = {}) =>
    judge({ settings, store }, {
      id: SnowflakeUtil.generate().toString(), guild, channel, channelId: '21', member: members[who], content, author: { id: who, bot: false }, attachments: new Collection(), mentions: { users: new Collection(), roles: new Collection() }, ...extra,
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
  assert.equal(t.logged().at(-1), 'Deleted the message, Warned in the chat');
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
  const message = { id: SnowflakeUtil.generate().toString(), guild, channel: guild.channels.cache.get('21'), channelId: '21', member: t.members[102], content: 'bad', author: { bot: false }, attachments: new Collection() };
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

test('the website wants rules that do something, and asks for what they need', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const save = async (settings: any) => (await call(admin, 'PUT', 'servers/1/modules/automod', { enabled: true, settings: withDefaults(fields, settings) })).json() as any;
  assert.match((await save({ rules: [{ name: 'x', kind: 'invites', remove: false }] })).error, /Rule 1: Pick something/);
  assert.match((await save({ joinRules: [{ name: 'x' }] })).error, /New Member Rules, Rule 1: Pick something/);
  guild.members.me.permissions = guild.members.me.permissions.remove('BanMembers', 'Administrator');
  assert.equal((await save({ rules: [{ name: 'x', kind: 'invites' }] })).warning, undefined);
  assert.match((await save({ rules: [{ name: 'x', kind: 'invites', punish: 'ban' }] })).warning, /Ban Members/);
});
