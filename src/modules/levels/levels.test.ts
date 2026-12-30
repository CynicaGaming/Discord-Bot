import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { Collection } from 'discord.js';
import { syncCommands } from '../../core/commands.ts';
import { handleInteraction } from '../../core/interactions.ts';
import { modules } from '../../core/modules.ts';
import { personOf, withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';
import { leaderboard, rankCard, showRank } from './command.ts';
import { drawRank, STYLES } from './card.ts';
import { levelAt, xpFor } from './curve.ts';
import { levels } from './data.ts';
import { boosted, giveRewards, isDue, payVoice } from './earn.ts';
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
    for (const [levelXp, growth] of [[10, 1], [100, 5], [777, 20]]) {
      for (let level = 0; level <= 60; level++) {
        assert.equal(levelAt({ curve, levelXp, growth }, xpFor({ curve, levelXp, growth }, level)), level);
        if (level) assert.equal(levelAt({ curve, levelXp, growth }, xpFor({ curve, levelXp, growth }, level) - 1), level - 1);
      }
    }
  }
  assert.deepEqual([1, 2, 10].map((l) => xpFor({ curve: 'linear', levelXp: 100, growth: 5 }, l)), [100, 200, 1000]);
  assert.deepEqual([1, 2, 10].map((l) => xpFor({ curve: 'exponential', levelXp: 100, growth: 10 }, l)), [100, 210, 1594]);
  // Servers from before it could be changed keep their levels.
  const store = openStore();
  assert.equal(store.get('1', feature('levels')).settings.growth, 5);
  store.save('1', feature('levels'), { enabled: true, settings: { curve: 'exponential', levelXp: 100 } as any });
  assert.equal(store.get('1', feature('levels')).settings.growth, 10);
});

test('every rank card can be drawn, for any name and level', async () => {
  const seen = new Set<string>();
  for (const { value: style } of STYLES) {
    for (const [name, level] of [['Alex', 5], ['𝕸oonlit Wanderer of the Seven Tides 🌊', 1_234_567], ['', 0]] as const) {
      const png = await drawRank({ style, avatar: null, background: null, backgroundColor: '#1f3a47', accent: '#f2b84b', name, level, rank: 9999, done: level && 5, needed: 10 });
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1000, 280]);
      seen.add(png.toString('base64'));
    }
  }
  assert.equal(seen.size, STYLES.length * 3);
});

test('cards that were designed before there were styles stay as they are', () => {
  const store = openStore();
  store.save(personOf('1'), { id: 'levels' }, { enabled: true, settings: { cardColor: '#000000' } });
  const { personal } = feature('levels');
  assert.equal(store.get(personOf('1'), personal!).settings.cardStyle, 'classic');
  assert.equal(store.get(personOf('2'), personal!).settings.cardStyle, 'tide');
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
  t.guild.members.cache = new Map();
  t.guild.client = { users: { cache: new Map(), fetch: async () => ({ username: 'gone' }) } };
  t.guild.members.fetch = async ({ user }: any) => new Map(user.filter((id: string) => id !== '11').map((id: string) => [id, { displayName: `user${id}`, user: { displayAvatarURL: () => 'http://127.0.0.1:1/none.png' } }]));
  const desk: any = { settings: t.settings, store: t.store };
  const turn = async (page: number) => (await leaderboard(desk, t.guild, page)) as any;
  const first = await turn(0);
  // What the picture shows, for people who can't see it.
  const { description } = first.files[0];
  assert.match(description, /^Leaderboard\. 1\. user12, Level 12, 1,200 XP\. 2\. gone, Level 11, 1,100 XP\. 3\. user10/);
  const { width, height } = await loadImage(first.files[0].attachment);
  assert.ok(width / height > 1.55, 'any taller and Discord shows it too small to read');
  const last = await turn(99);
  assert.match(last.files[0].description, /11\. user2, .* 12\. user1, /);
  assert.deepEqual(last.components[0].components.map((b: any) => b.data.disabled), [false, true]);
  // With a website there is a way to all of it.
  Object.assign(process.env, { PUBLIC_URL: 'https://bot.example.com', DISCORD_CLIENT_SECRET: 'x' });
  assert.equal((await turn(0)).components[0].components[2].data.url, `https://bot.example.com/#page/${t.guild.id}/levels`);
  delete process.env.PUBLIC_URL;
  delete process.env.DISCORD_CLIENT_SECRET;
  assert.deepEqual(await leaderboard({ ...desk, store: openStore() }, t.guild, 0), { content: 'No XP has been earned yet.' });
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
  assert.deepEqual(said, ['mine', 'This feature is turned off in this server.']);
});

test('the website saves levels and previews them', async () => {
  const { logIn, call } = await website();
  const admin = await logIn('101');
  const save = async (more: any) => (await call(admin, 'PUT', 'servers/1/modules/levels', { enabled: true, settings: withDefaults(fields, more) })).json() as any;
  assert.match((await save({ destination: 'channel' })).error, /Channel must be selected before turning this on\./);
  assert.match((await save({ rewards: [{ level: 5, roles: ['13'] }] })).error, /Reward 1: .*Moderator Powers/);
  assert.equal((await save({ rewards: [{ level: 5, roles: ['11'] }] })).error, undefined);
  const own = (curvePoints: any) => save({ curve: 'custom', curvePoints });
  assert.match((await own([])).error, /XP Curve needs at least two points/);
  for (const points of [[[2, 10], [5, 20]], [[1, 10], [1, 20]], [[1, 10]]]) assert.match((await own(points)).error, /must start at level 1 and go up/);
  for (const points of [[[1, 0], [5, 20]], [[1, 1.5], [5, 20]], [[1, 10], [5, 'x']], 'x', Array.from({ length: 10 }, (_, i) => [i + 1, 5])]) assert.match((await own(points)).error, /can have at most 9 points/);
  assert.deepEqual((await own([[1, 10], [5, 20]])).settings.curvePoints, [[1, 10], [5, 20]]);
  const look = async (more = {}) => (await (await call(admin, 'POST', 'servers/1/modules/levels/preview', { settings: withDefaults(fields, { message: '{username} {level}' }), ...more })).json()) as any;
  assert.equal((await look())[0].content, 'user101 5');
  const preview = (await (await call(admin, 'POST', 'servers/1/modules/levels/preview', { settings: withDefaults(fields, {}) })).json()) as any;
  assert.match(preview[0].content, /reached level 5/);
  assert.match(preview[1].image, /^data:image\/png/);
});

test('everyone has one rank card in their profile, whatever servers they are in', async () => {
  const { logIn, call, store } = await website();
  const png = createCanvas(1000, 280).toBuffer('image/png');
  // Not an administrator, not let in, and no server has levels on.
  const member = await logIn('102');
  const card = async () => ((await (await call(member, 'GET', 'servers/me')).json()) as any).modules[0];
  assert.equal((await call(member, 'GET', 'servers/1')).status, 404, 'the dashboard stays closed');
  assert.deepEqual([(await card()).name, (await card()).settings], ['Rank Card', { cardImage: null, cardStyle: 'tide', cardColor: '#1f3a47', cardAccent: '#f2b84b' }], 'the default until it is changed');

  const upload = (body: Uint8Array, key = 'cardImage') => call(member, 'POST', `servers/me/modules/levels/images/${key}`, body);
  assert.equal((await upload(Buffer.concat([png.subarray(0, 40), Buffer.alloc(500)]))).status, 400, 'the right size, but no picture');
  assert.equal((await upload(createCanvas(10, 10).toBuffer('image/png'))).status, 400);
  assert.equal((await upload(png, 'cardColor')).status, 404);
  const { value: cardImage } = (await (await upload(Buffer.concat([png, Buffer.from('<script>')]))).json()) as any;
  assert.doesNotMatch(Buffer.from(store.image(personOf('102'), cardImage)!).toString('latin1'), /script/, 'only the picture is kept');

  const look = async (who: typeof member) => (await call(who, 'GET', `servers/me/modules/levels/images/${cardImage}`)).status;
  assert.deepEqual([await look(member), await look(await logIn('101'))], [200, 404], 'only its owner can open it');

  const save = (settings: object) => call(member, 'PUT', 'servers/me/modules/levels', { settings: { cardImage: null, cardStyle: 'orbit', cardColor: '#222222', cardAccent: '#333333', ...settings } });
  assert.equal((await save({ cardColor: 'red' })).status, 400);
  assert.equal((await save({ cardStyle: 'made-up' })).status, 400);
  assert.equal((await save({ cardImage: 'made-up' })).status, 400);
  assert.equal((await save({ cardImage })).status, 200);
  assert.deepEqual((await card()).settings, { cardImage, cardStyle: 'orbit', cardColor: '#222222', cardAccent: '#333333' });
  const preview = (await (await call(member, 'POST', 'servers/me/modules/levels/preview', { settings: (await card()).settings })).json()) as any;
  assert.match(preview[0].image, /^data:image\/png/);
  assert.equal(((await (await call(await logIn('101'), 'GET', 'servers/me')).json()) as any).modules[0].settings.cardColor, '#1f3a47', "someone else's is their own");
  await save({});
  assert.equal(store.image(personOf('102'), cardImage), undefined, 'a picture that is removed is deleted');
});

test('a server can hide the pictures behind rank cards, but not their colors', async () => {
  const { member, settings, store } = setup();
  const paint = createCanvas(1000, 280);
  const ctx = paint.getContext('2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 1000, 280);
  const design = { cardImage: store.saveImage(personOf(ID), paint.toBuffer('image/png')), cardColor: '#0000ff', cardAccent: '#00ff00' };
  store.save(personOf(ID), { id: 'levels' }, { enabled: true, settings: design });
  const corner = async (more: object) => {
    const { attachment } = await rankCard({ settings: { ...settings, ...more }, store }, member, 60, 1);
    const canvas = createCanvas(1000, 280);
    canvas.getContext('2d').drawImage(await loadImage(attachment as Buffer), 0, 0);
    return [...canvas.getContext('2d').getImageData(2, 2, 1, 1).data.slice(0, 3)].map((n) => n > 0);
  };
  assert.deepEqual(await corner({}), [true, false, false], 'the picture');
  assert.deepEqual(await corner({ cardImages: false }), [false, false, true], 'the color');
  // What a server chose while it still had a card of its own.
  store.save('1', { id: 'levels' }, { enabled: true, settings: { custom: 'colors' } });
  assert.equal(store.get('1', feature('levels')).settings.cardImages, false);
});

test('/rank leads to the profile only for your own card, and only while there is a website', async () => {
  const { guild, members } = fakeServer();
  const store = openStore();
  const before = { ...process.env };
  const rank = async (whose: string | null) => {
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
    process.env.PUBLIC_URL = '';
    assert.deepEqual(await rank(null), []);
  } finally {
    process.env = before;
  }
});

test('the leaderboard on the website goes on after a page, and is for every member', async () => {
  const { store, guild, call, logIn } = await website();
  store.save('1', feature('levels'), { enabled: true, settings: withDefaults(fields, { curve: 'linear', levelXp: 100, growth: 5 }) });
  for (let i = 0; i < 60; i++) levels(store).add('1', `9${i}`, 1000 - i);
  guild.members.cache = new Map();
  const { fetch } = guild.members;
  guild.members.fetch = async (who: any) => (Array.isArray(who.user) ? new Map(who.user.filter((id: string) => id !== '91').map((id: string) => [id, {}])) : fetch(who));
  store.db.prepare("INSERT INTO person VALUES ('90', 'robin')").run();
  const [admin, member] = [await logIn('100'), await logIn(ID)];
  const get = async (query = '') => (await (await call(admin, 'GET', `page/1/levels${query}`)).json()) as any;
  const first = await get();
  assert.deepEqual([first.total, first.entries.length], [60, 50]);
  const level = levelAt({ curve: 'linear', levelXp: 100, growth: 5 }, 1000);
  assert.deepEqual(first.entries[0], { rank: 1, name: 'robin', level, xp: 1000, next: xpFor({ curve: 'linear', levelXp: 100, growth: 5 }, level + 1) - 1000, hasLeft: false });
  assert.equal(first.entries[1].hasLeft, true);
  const rest = await get('?skip=50');
  assert.deepEqual([rest.entries.length, rest.entries[0].rank], [10, 51]);
  assert.equal((await call(member, 'GET', 'page/1/levels')).status, 200);
  const me = (await (await call(member, 'GET', 'me')).json()) as any;
  assert.deepEqual([me.rolePages, me.lists], [[], [{ server: 'Test Server', module: 'levels', name: 'Leaderboard', path: 'page/1/levels' }]]);
});

test('the highest boost that applies counts, by role, channel and day', async () => {
  const boost = (id: string, percent: number, more: any = {}) => ({ id, name: id, percent, days: 'every', roles: [], channels: [], ...more });
  const t = setup({ boosts: [boost('a', 50, { roles: ['7'] }), boost('b', 100, { channels: ['21'] }), boost('c', 200, { days: 'weekends' })] });
  t.store.save(t.guild.id, { id: 'dashboard' } as any, { enabled: true, settings: { timeZone: 'America/New_York' } });
  const desk = { settings: t.settings, store: t.store };
  // Monday, 3:00 in UTC, is still Sunday in New York.
  const [sunday, monday] = ['2026-01-05T03:00Z', '2026-01-05T08:00Z'].map((d) => Date.parse(d));
  const at = (place: string, when: number) => boosted(desk, t.member, place, 20, when);
  assert.deepEqual([at('22', monday), at('21', monday), at('22', sunday), at('21', sunday)], [20, 40, 60, 60]);
  t.roles.set('7', {});
  assert.deepEqual([at('22', monday), at('21', monday)], [30, 40]);
  t.settings.boosts = [boost('b', 100, { channels: ['21'] })];
  await t.say();
  assert.equal(t.xp(), 120);
});
