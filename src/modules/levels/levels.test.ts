import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { Collection } from 'discord.js';
import { syncCommands } from '../../core/commands.ts';
import { handleInteraction } from '../../core/interactions.ts';
import { modules } from '../../core/modules.ts';
import { personOf, withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';
import { leaderboard, showRank } from './command.ts';
import { levelAt, xpFor } from './curve.ts';
import { levels } from './data.ts';
import { giveRewards, isDue, payVoice } from './earn.ts';
import { designFor } from './personal.ts';
import { settings as fields } from './settings.ts';

const ID = '102';
let servers = 0;

function setup(more: any = {}) {
  const { guild, members } = fakeServer();
  // Its own id, because the minute between awards is remembered per server.
  guild.id = `90${++servers}`;
  const store = openStore();
  const settings: any = withDefaults(fields, { curve: 'linear', levelXp: 100, xp: 60, ...more });
  store.save(guild.id, feature('levels'), { enabled: true, settings });
  const member = members[ID];
  const roles = new Map<string, any>();
  const dms: any[] = [];
  Object.assign(member, { toString: () => `<@${ID}>` });
  Object.assign(member.user, { send: async (m: any) => dms.push(m) });
  member.roles = { cache: roles, add: async (ids: string[]) => ids.forEach((id) => roles.set(id, {})), remove: async (ids: string[]) => ids.forEach((id) => roles.delete(id)) };
  const channel = guild.channels.cache.get('21');
  const say = (more: any = {}) => run('levels', 'messageCreate', settings, store, { guild, member, author: member.user, channel, ...more });
  const xp = () => levels(store).xp(guild.id, ID);
  return { guild, members, member, store, settings, say, xp, dms, channel, roles };
}

test('both curves agree with themselves', () => {
  for (const curve of ['linear', 'exponential']) {
    for (const levelXp of [10, 100, 777]) {
      for (let level = 0; level <= 60; level++) {
        assert.equal(levelAt({ curve, levelXp }, xpFor({ curve, levelXp }, level)), level);
        if (level) assert.equal(levelAt({ curve, levelXp }, xpFor({ curve, levelXp }, level) - 1), level - 1);
      }
    }
  }
  assert.deepEqual([1, 2, 10].map((l) => xpFor({ curve: 'linear', levelXp: 100 }, l)), [100, 200, 1000]);
  assert.deepEqual([1, 2, 10].map((l) => xpFor({ curve: 'exponential', levelXp: 100 }, l)), [100, 210, 1594]);
});

test('one message per cooldown counts, and bots and ignored places do not', async () => {
  const t = setup({ ignoredChannels: ['22'] });
  await t.say({ author: { ...t.member.user, bot: true } });
  await t.say({ webhookId: '5' });
  await t.say({ system: true });
  await t.say({ channel: { id: '22', isThread: () => false } });
  await t.say({ channel: { id: '30', parentId: '22', isThread: () => true } });
  assert.equal(t.xp(), 0);
  await t.say();
  await t.say();
  assert.equal(t.xp(), 60);
  assert.ok(isDue('x', 60, 0) && !isDue('x', 60, 59_999) && isDue('x', 5, 60_000) && isDue('x', 5, 65_000));

  const ignored = setup({ ignoredRoles: ['12'] });
  ignored.roles.set('12', {});
  await ignored.say();
  assert.equal(ignored.xp(), 0);
});

test('the message goes where it should, once per level', async () => {
  const here = setup({ xp: 100, message: '{user} {level} {xp} {rank}' });
  await here.say();
  assert.deepEqual(here.channel.sent, [{ content: '<@102> 1 100 1', allowedMentions: { users: [ID] } }]);

  const half = setup();
  await half.say();
  assert.equal(half.channel.sent.length, 0, 'no level, no message');

  const other = setup({ xp: 250, destination: 'channel', channel: '22' });
  await other.say();
  assert.equal(other.channel.sent.length, 0);
  assert.match(other.guild.channels.cache.get('22').sent[0].content, /reached level 2/);

  const dm = setup({ xp: 100, destination: 'dm' });
  await dm.say();
  assert.match(dm.dms[0].content, /level 1!\n-# Sent from Test Server/);
  const closed = setup({ xp: 100, destination: 'dm' });
  closed.member.user.send = async () => Promise.reject(new Error('Cannot send messages to this user'));
  await closed.say();

  const off = setup({ xp: 100, destination: 'off' });
  await off.say();
  assert.equal(off.channel.sent.length + off.dms.length, 0);
});

test('rewards add up or replace each other, and never hold power', async () => {
  const rewards = [{ level: 1, roles: ['11'] }, { level: 2, roles: ['12', '13'] }, { level: 9, roles: ['15'] }];
  const all = setup({ rewards });
  await giveRewards(all.settings, all.member, 3);
  assert.deepEqual([...all.roles.keys()], ['11', '12'], 'a role with moderator powers is left out');

  const last = setup({ rewards, replace: true });
  last.roles.set('11', {});
  last.roles.set('99', {});
  await giveRewards(last.settings, last.member, 3);
  assert.deepEqual([...last.roles.keys()], ['99', '12'], 'only roles that are rewards are taken');

  const back = setup({ rewards });
  levels(back.store).add(back.guild.id, ID, 150);
  await run('levels', 'guildMemberAdd', back.settings, back.store, { ...back.member, pending: true });
  assert.equal(back.roles.size, 0);
  await run('levels', 'guildMemberAdd', back.settings, back.store, back.member);
  assert.deepEqual([...back.roles.keys()], ['11'], 'someone who comes back gets their roles back');
});

test('voice pays people who are there together', async () => {
  const t = setup({ voice: true, voiceXp: 7, ignoredChannels: ['43'] });
  const people = ['1', '2', '3', '4', '5', '6', '7', '8'].map((n) => ({ ...t.member, id: n, user: { ...t.member.user, bot: n === '6' } }));
  const state = (n: number, channelId: string, deaf = false) => [String(n), { channelId, deaf, member: people[n - 1] }] as [string, any];
  t.guild.afkChannelId = '44';
  t.guild.voiceStates = {
    cache: new Collection([state(1, '40'), state(2, '40'), state(3, '40', true), state(4, '41'), state(5, '42'), state(6, '42'), state(7, '43'), state(8, '43')]),
  };
  const client: any = { guilds: { cache: new Map([[t.guild.id, t.guild]]) } };
  const look = (now: number) => payVoice(client, t.store, () => ({ enabled: true, settings: t.settings }), now);
  const start = Date.now() + 3_600_000;
  await look(start);
  await look(start + 10_000);
  assert.deepEqual(people.map((p) => levels(t.store).xp(t.guild.id, p.id)), [7, 7, 0, 0, 0, 0, 0, 0]);
  await look(start + 60_000);
  assert.equal(levels(t.store).xp(t.guild.id, '1'), 14);
});

test('the leaderboard ranks, turns pages and survives people leaving', async () => {
  const t = setup();
  for (let i = 1; i <= 12; i++) levels(t.store).add(t.guild.id, String(i), i * 100);
  t.guild.members.fetch = async ({ user }: any) => new Map(user.filter((id: string) => id !== '11').map((id: string) => [id, {}]));
  const desk: any = { settings: t.settings, store: t.store };
  const first = (await leaderboard(desk, t.guild, 0)).embeds[0].data.description!.split('\n');
  assert.equal(first.length, 10);
  assert.match(first[0], /🥇 <@12>, level 12 \(1,200 XP\)/);
  assert.match(first[1], /Left the server/);
  const last = await leaderboard(desk, t.guild, 99);
  assert.match(last.embeds[0].data.description!, /^\*\*11\.\*\* <@2>.*\n\*\*12\.\*\* <@1>/);
  assert.deepEqual(last.components[0].components.map((b) => b.data.disabled), [false, true]);
  assert.equal(levels(t.store).rank(t.guild.id, 1100), 2);
});

test('custom commands can use levels, and a clash of names breaks nothing', async () => {
  const t = setup();
  await t.say();
  assert.deepEqual(t.store.facts(t.member), { level: '0', xp: '60', rank: '1' });
  t.store.save(t.guild.id, feature('commands'), { enabled: true, settings: { commands: [{ id: 'c', name: 'rank', description: 'x', message: 'mine' }] } });
  await syncCommands(t.guild, t.store);
  assert.deepEqual(t.guild.commands.published.at(-1).sort(), ['leaderboard', 'rank']);
  t.store.save(t.guild.id, feature('levels'), { enabled: false, settings: t.settings });
  assert.deepEqual(t.store.facts(t.member), {});
  await syncCommands(t.guild, t.store);
  assert.deepEqual(t.guild.commands.published.at(-1), ['rank']);

  const said: any[] = [];
  const use = (commandName: string) =>
    handleInteraction({
      commandName, guild: t.guild, guildId: t.guild.id, channelId: '21', member: { ...t.member, displayAvatarURL: () => '' }, options: {}, reply: async (m: any) => said.push(m.content),
      isMessageComponent: () => false, isModalSubmit: () => false, isChatInputCommand: () => true, isAutocomplete: () => false, inCachedGuild: () => true, isRepliable: () => true,
    } as any, modules, t.store);
  await use('rank');
  await use('leaderboard');
  assert.deepEqual(said, ['mine', 'That is turned off in this server.']);
});

test('the website saves levels and previews them', async () => {
  const { logIn, call } = await website();
  const admin = await logIn('101');
  const save = async (more: any) => (await call(admin, 'PUT', 'servers/1/modules/levels', { enabled: true, settings: withDefaults(fields, more) })).json() as any;
  assert.match((await save({ destination: 'channel' })).error, /Channel must be picked/);
  assert.match((await save({ rewards: [{ level: 5, roles: ['13'] }] })).error, /Reward 1: .*Moderator Powers/);
  assert.equal((await save({ rewards: [{ level: 5, roles: ['11'] }] })).error, undefined);
  const preview = (await (await call(admin, 'POST', 'servers/1/modules/levels/preview', { settings: withDefaults(fields, {}) })).json()) as any;
  assert.match(preview[0].content, /reached level 5/);
  assert.match(preview[1].image, /^data:image\/png/);
});

test('members design their own card, and a server decides how much of it is shown', async () => {
  const { logIn, call, store, guild, members } = await website();
  const canvas = createCanvas(1000, 280);
  const png = canvas.toBuffer('image/png');
  const levelsOn = (custom: string) => store.save('1', feature('levels'), { enabled: true, settings: withDefaults(fields, { custom, cardColor: '#111111' }) as any });
  // Not an administrator, and not let in.
  const member = await logIn('102');
  const me = async () => (await (await call(member, 'GET', 'servers/me')).json()) as any;
  assert.deepEqual((await me()).modules, [], 'no server of theirs uses levels');
  assert.equal((await call(member, 'POST', 'servers/me/modules/levels/images/cardImage', png)).status, 404);
  levelsOn('everything');
  assert.equal((await call(member, 'GET', 'servers/1')).status, 404, 'the dashboard stays closed');
  assert.deepEqual((await me()).modules.map((m: any) => [m.name, m.enabled]), [['Rank Card', false]]);

  const upload = (body: Uint8Array, key = 'cardImage') => call(member, 'POST', `servers/me/modules/levels/images/${key}`, body);
  assert.equal((await upload(Buffer.concat([png.subarray(0, 40), Buffer.alloc(500)]))).status, 400, 'the right size, but no picture');
  assert.equal((await upload(createCanvas(10, 10).toBuffer('image/png'))).status, 400);
  assert.equal((await upload(png, 'cardColor')).status, 404);
  const { value: cardImage } = (await (await upload(Buffer.concat([png, Buffer.from('<script>')]))).json()) as any;
  assert.doesNotMatch(Buffer.from(store.image(personOf('102'), cardImage)!).toString('latin1'), /script/, 'only the picture is kept');

  const save = (settings: object, enabled = true) => call(member, 'PUT', 'servers/me/modules/levels', { enabled, settings: { cardImage: null, cardColor: '#222222', cardAccent: '#333333', ...settings } });
  assert.equal((await save({ cardColor: 'red' })).status, 400);
  assert.equal((await save({ cardImage: 'made-up' })).status, 400);
  assert.equal((await save({ cardImage })).status, 200);
  const preview = (await (await call(member, 'POST', 'servers/me/modules/levels/preview', { settings: (await me()).modules[0].settings })).json()) as any;
  assert.match(preview[0].image, /^data:image\/png/);

  const design = (id = '102') => {
    const { settings } = store.get('1', feature('levels')) as any;
    const [owner, look] = designFor({ settings, store }, { ...members[id], id, guild });
    return [owner, look.cardImage, look.cardColor];
  };
  assert.deepEqual(design(), ['user:102', cardImage, '#222222']);
  assert.deepEqual(design('101'), ['1', null, '#111111'], 'who has none gets the default');
  levelsOn('colors');
  assert.deepEqual(design(), ['user:102', null, '#222222']);
  levelsOn('nothing');
  assert.deepEqual(design(), ['1', null, '#111111']);
  levelsOn('everything');
  await save({}, false);
  assert.deepEqual(design(), ['1', null, '#111111'], 'switched off');
  assert.equal(store.image(personOf('102'), cardImage), undefined, 'a picture that is removed is deleted');
});

test('/rank leads to the page only for your own card, and only while there is one', async () => {
  const { guild, members } = fakeServer();
  const store = openStore();
  const before = { ...process.env };
  const rank = async (whose: string | null, custom = 'everything') => {
    store.save('1', feature('levels'), { enabled: true, settings: withDefaults(fields, { custom }) as any });
    let reply: any;
    const pick = () => (whose ? members[whose] : null);
    await showRank(
      { guildId: '1', guild, member: members['101'], user: members['101'].user, options: { getMember: pick, getUser: pick }, deferReply: async () => {}, editReply: async (m: any) => (reply = m) } as any,
      { settings: store.get('1', feature('levels')).settings as any, store },
    );
    return reply.components.map((row: any) => row.components[0].data.url);
  };
  try {
    Object.assign(process.env, { PUBLIC_URL: 'https://Bot.example.com/', DISCORD_CLIENT_SECRET: 'x' });
    assert.deepEqual(await rank(null), ['https://bot.example.com/#me']);
    assert.deepEqual(await rank('102'), []);
    assert.deepEqual(await rank(null, 'nothing'), []);
    process.env.PUBLIC_URL = '';
    assert.deepEqual(await rank(null), []);
  } finally {
    process.env = before;
  }
});
