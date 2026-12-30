import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuditLogEvent as A, Collection, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { cases } from '../../core/cases.ts';
import { readLog } from '../../core/log.ts';
import { modules } from '../../core/modules.ts';
import { defaults, fakeServer, feature, logTo, openStore, staffIs, website, handleInteraction } from '../../../test/fake.ts';
import { lockdowns } from './data.ts';
import { endOld, joined } from './raid.ts';
import { patience, watch } from './staff.ts';
import { drawCode } from './verify.ts';

patience.ms = 0;
const MINUTE = 60_000;
let servers = 1000;

/** A server of its own, because what happened a moment ago is remembered for each. */
function setup(settings: any = {}) {
  const { guild, members } = fakeServer();
  guild.id = String(++servers);
  const store = openStore();
  const now = { ...defaults('protection'), logOnly: false, ...settings };
  const save = () => store.save(guild.id, feature('protection'), { enabled: true, settings: now });
  save();
  logTo(store, '21', guild.id);
  staffIs(store, ['13'], guild.id);
  const did: string[] = [];
  const invites: (number | null)[] = [];
  const alerts = guild.channels.cache.get('21').sent as any[];
  guild.channels.cache.get('21').send = async (m: any) => alerts.push(m);
  guild.client = { user: { id: '999' }, users: { cache: new Map() } };
  guild.setIncidentActions = async ({ invitesDisabledUntil }: any) => (invites.push(invitesDisabledUntil), (guild.incidentsData = { invitesDisabledUntil: invitesDisabledUntil && new Date(invitesDisabledUntil), dmsDisabledUntil: null }));
  guild.bans = { remove: async (id: string) => did.push(`unban ${id}`) };
  const equip = (m: any, roles: string[] = []) => {
    m.roles.cache = new Collection(roles.map((id) => [id, guild.roles.cache.get(id)]));
    m.roles.add = async (ids: string[]) => ids.forEach((id) => m.roles.cache.set(id, guild.roles.cache.get(id)));
    m.roles.remove = async (ids: string[]) => ids.forEach((id) => m.roles.cache.delete(id));
    m.kickable = true;
    m.timeout = async (ms: number | null) => did.push(`${ms ? `timeout ${ms / MINUTE}` : 'untimeout'} ${m.id}`);
    m.kick = async () => did.push(`kick ${m.id}`);
    m.ban = async () => did.push(`ban ${m.id}`);
    return m;
  };
  for (const m of Object.values(members)) equip(m);
  const fetch = guild.members.fetch;
  guild.members.fetch = async (who: any) => fetch(who).catch(() => Promise.reject(Object.assign(new Error('Unknown Member'), { code: 10007 })));
  const desk = { settings: now, store } as any;
  return {
    guild, members, store, now, save, did, invites, alerts, desk, equip,
    join: (id: string, at: number, bot = false) => {
      members[id] ??= equip({ id, guild, displayName: `user${id}`, user: { id, bot, username: `user${id}` }, roles: {} });
      return joined(desk, members[id], at);
    },
    act: (action: A, by: string, at: number, more: any = {}) => watch(desk, { action, executorId: by, targetId: '5', extra: null, ...more } as any, guild, at),
    tick: (at: number) => endOld({ guilds: { cache: new Map([[guild.id, guild]]) } } as any, store, at),
    titles: () => alerts.map((m) => m.embeds[0].data.title),
    actions: () => alerts.map((m) => m.embeds[0].data.fields?.find((f: any) => f.name === 'Action')?.value),
    /** Presses a button, or sends a form, and returns what the bot answers. */
    async press(customId: string, who: string, code?: string) {
      const answers: any[] = [];
      const isForm = code !== undefined;
      await handleInteraction({
        guild, guildId: guild.id, member: members[who], user: members[who].user, customId, client: guild.client,
        isMessageComponent: () => !isForm, isModalSubmit: () => isForm, inCachedGuild: () => true, isRepliable: () => true,
        fields: { getTextInputValue: () => code },
        reply: async (m: any) => answers.push(m), update: async (m: any) => answers.push(m), editReply: async (m: any) => answers.push(m), deferUpdate: async () => {},
      } as any, modules, store);
      return answers.at(-1);
    },
  };
}
const buttons = (message: any) => message.components.flatMap((r: any) => r.components.map((b: any) => b.data.custom_id));

test('a wave of joins starts a lockdown, which ends once it is quiet', async () => {
  const t = setup({ joins: 3, joinSeconds: 30, calm: 10, minutes: 60 });
  await t.join('1', 0);
  await t.join('2', 31_000);
  await t.join('9', 31_500, true);
  await t.join('3', 32_000);
  assert.deepEqual([t.alerts.length, t.did], [0, []], 'the first was too long ago, and a bot does not count');
  await t.join('4', 33_000);
  assert.deepEqual(t.did, ['timeout 60 2', 'timeout 60 3', 'timeout 60 4']);
  assert.deepEqual(t.invites, [33_000 + 10 * MINUTE]);
  assert.equal(t.alerts[0].content, '<@&13>');
  assert.match(t.actions()[0], /^3 joins within 30 seconds\nInvites are paused\nNew members are timed out for 1 hour$/);
  await t.join('5', 5 * MINUTE);
  assert.equal(t.did.at(-1), 'timeout 60 5');
  assert.equal(t.invites.at(-1), 15 * MINUTE);
  await t.tick(14 * MINUTE);
  assert.ok(lockdowns(t.store).get(t.guild.id));
  await t.tick(15 * MINUTE);
  assert.equal(t.invites.at(-1), null);
  assert.deepEqual([t.titles(), t.actions()[1]], [['Raid Detected', 'Lockdown Ended'], '4 members timed out']);
  assert.equal(cases(t.store).of(t.guild.id, '5', 1)[0].by_name, 'Server Protection');
  await t.join('6', 16 * MINUTE);
  assert.equal(t.did.length, 4, 'and is over');
});

test('joins at the same instant start one lockdown', async () => {
  const t = setup({ joins: 3 });
  await Promise.all(['1', '2', '3', '4', '5', '6', '7', '8'].map((id) => t.join(id, 0)));
  assert.deepEqual(t.titles(), ['Raid Detected']);
  assert.equal(new Set(t.did).size, 8);
});

test('an administrator ends a lockdown and undoes its punishments, and nobody else', async () => {
  const t = setup({ joins: 3, punish: 'ban' });
  for (const id of ['1', '2', '3']) await t.join(id, Date.now());
  const [endIt, undoIt] = buttons(t.alerts[0]);
  t.members[102].roles.cache.set('13', {});
  assert.match((await t.press(endIt, '102')).content, /Only members with the \*\*Administrator\*\* permission/);
  assert.match((await t.press(undoIt, '102')).content, /Only members with the \*\*Administrator\*\* permission/);
  assert.deepEqual(await t.press(endIt, '101'), { components: [] });
  assert.equal(lockdowns(t.store).get(t.guild.id), undefined);
  assert.equal(t.invites.at(-1), null);
  await t.press(undoIt, '101');
  assert.deepEqual(t.did.slice(3), ['unban 1', 'unban 2', 'unban 3']);
  assert.match((await t.press(undoIt, '101')).content, /already undone/);
  assert.match((await t.press('protection:undo:12345', '101')).content, /already undone/, 'of another server');
});

test('Log Only reports a raid or a person once, and does nothing', async () => {
  const t = setup({ logOnly: true, joins: 3, deletions: 2 });
  for (const id of ['1', '2', '3', '4', '5']) await t.join(id, 0);
  for (let i = 0; i < 9; i++) await t.act(A.ChannelDelete, '101', i);
  t.equip(t.members[101], ['11']);
  assert.deepEqual([t.did, t.invites, t.titles()], [[], [], ['Raid Detected', 'Mass Deletion Detected']]);
  assert.ok(t.actions().every((a) => /Log Only: no action was taken$/.test(a)) && t.alerts.every((m) => !m.components.length));
  await t.tick(11 * MINUTE);
  assert.equal(t.actions()[2], '5 members joined\nLog Only: no action was taken');
});

test('staff who delete too much lose their roles, and get them back with Undo', async () => {
  const t = setup({ deletions: 3, staffSeconds: 60 });
  const [, bad] = [t.members[101], t.members[102]];
  t.equip(bad, ['11', '12', '14', '15']);
  await t.act(A.ChannelDelete, '102', 0);
  await t.act(A.RoleDelete, '102', 1000);
  await t.act(A.ChannelDelete, '102', 61_500);
  assert.equal(t.alerts.length, 0, 'spread out');
  await t.act(A.ChannelDelete, '102', 61_600);
  await t.act(A.ChannelDelete, '102', 61_700);
  assert.deepEqual([...bad.roles.cache.keys()], ['14', '15'], 'not one above the bot, or of an app');
  assert.match(t.actions()[0], /^3 channels and roles deleted within 60 seconds\nRemoved <@&11> <@&12>$/);
  await t.press(buttons(t.alerts[0])[0], '101');
  assert.deepEqual([...bad.roles.cache.keys()].sort(), ['11', '12', '14', '15']);
});

test('a role with powers that the bot cannot take is pointed out', async () => {
  const t = setup({ deletions: 1 });
  t.guild.roles.cache.get('14').permissions = new PermissionsBitField(P.ManageChannels);
  t.equip(t.members[102], ['14']);
  await t.act(A.RoleDelete, '102', 0);
  assert.match(t.actions()[0], /Couldn't remove <@&14>/);
  assert.deepEqual(t.alerts[0].components, []);
});

test('the owner, trusted people, and the bot itself are left alone', async () => {
  const t = setup({ deletions: 1, creations: 1, removals: 1, trustedMembers: ['101'], trustedRoles: ['12'] });
  t.equip(t.members[102], ['12']);
  for (const by of ['100', '101', '102', '999']) for (const action of [A.ChannelDelete, A.RoleCreate, A.MemberBanAdd]) await t.act(action, by, 0);
  assert.deepEqual([t.alerts, t.did], [[], []]);
});

test('bans through the commands of this bot count for whoever used them, and pruning counts everyone', async () => {
  const t = setup({ removals: 2 });
  t.equip(t.members[102], ['11']);
  const now = Date.now();
  for (const targetId of ['51', '52']) {
    cases(t.store).add(t.guild.id, 'ban', { id: targetId, displayName: 'x' }, { id: '102', displayName: 'user102' }, '', null, now);
    await t.act(A.MemberBanAdd, '999', now, { targetId });
  }
  assert.deepEqual([...t.members[102].roles.cache.keys()], []);
  cases(t.store).add(t.guild.id, 'ban', { id: '53', displayName: 'x' }, 'Auto Mod', '', null, now);
  await t.act(A.MemberBanAdd, '999', now, { targetId: '53' });
  t.equip(t.members[101], ['11']);
  await t.act(A.MemberPrune, '101', now, { targetId: null, extra: { removed: 40 } });
  assert.match(t.actions()[1], /^40 members kicked or banned/);
  assert.equal(t.alerts.length, 2);
});

test('bots that go wild are kicked, and those nobody approved too', async () => {
  const t = setup({ creations: 2, bots: true, trustedMembers: ['101'] });
  const bot = t.equip({ id: '7', guild: t.guild, displayName: 'Nuker', user: { id: '7', bot: true, username: 'nuker' }, roles: {} });
  t.members[7] = bot;
  await t.act(A.ChannelCreate, '7', 0);
  await t.act(A.ChannelCreate, '7', 1);
  assert.deepEqual(t.did, ['kick 7']);
  await t.act(A.BotAdd, '101', 2, { targetId: '7' });
  await t.act(A.BotAdd, '100', 2, { targetId: '7' });
  assert.equal(t.did.length, 1);
  await t.act(A.BotAdd, '102', 3, { targetId: '7' });
  assert.deepEqual([t.did.length, t.titles().at(-1)], [2, 'Unapproved Bot Added']);
});

test('Verify gives the roles, but not during a lockdown', async () => {
  const t = setup({ verify: true, channel: '21', verifiedRoles: ['11', '13'], joins: 3, logOnly: false });
  assert.equal((await t.press('protection:verify', '102')).content, 'You now have access to this server.');
  assert.deepEqual([...t.members[102].roles.cache.keys()], ['11'], 'not one with powers');
  t.now.verifiedRoles = ['11'];
  t.save();
  assert.match((await t.press('protection:verify', '102')).content, /already have access/);
  for (const id of ['1', '2', '3']) await t.join(id, Date.now());
  assert.match((await t.press('protection:verify', '101')).content, /paused while the server/);
  t.now.verify = false;
  t.save();
  assert.match((await t.press('protection:verify', '101')).content, /doesn't use verification/);
});

test('a picture code works once, and five wrong ones make someone wait', async () => {
  const t = setup({ verify: true, channel: '21', verifiedRoles: ['11'], picture: true });
  assert.match((await t.press('protection:answer', '102', 'AAAAA')).content, /for a new code/);
  const asked = await t.press('protection:verify', '102');
  assert.equal(asked.files.length, 1);
  assert.deepEqual(buttons(asked), ['protection:code']);
  // 1 is never in a code.
  assert.match((await t.press('protection:answer', '102', '11111')).content, /didn't match/);
  assert.match((await t.press('protection:answer', '102', '11111')).content, /for a new code/);
  for (let i = 0; i < 4; i++) {
    await t.press('protection:verify', '102');
    await t.press('protection:answer', '102', '11111');
  }
  assert.match((await t.press('protection:verify', '102')).content, /too many incorrect codes/);
  assert.equal(t.members[102].roles.cache.size, 0);
  assert.equal((await drawCode('ACDEF')).subarray(1, 4).toString(), 'PNG');
});

test('saving posts the message once, and says what is missing', async () => {
  const { logIn, call, guild, store } = await website();
  const admin = await logIn('101');
  const channel = guild.channels.cache.get('21');
  const texts: any[] = [];
  Object.assign(guild, { incidentsData: null });
  Object.assign(guild.members.me.permissions, {});
  guild.roles.everyone = guild.roles.cache.get('1');
  channel.send = async (m: any) => (texts.push(m), { id: '77' });
  channel.messages = { edit: async (id: string, m: any) => texts.push([id, m]), delete: async (id: string) => texts.push(`delete ${id}`) };
  const save = async (more: any) => {
    const response = await call(admin, 'PUT', 'servers/1/modules/protection', { enabled: true, settings: { ...defaults('protection'), ...more } });
    return (await response.json()) as any;
  };
  assert.match((await save({ verify: true, channel: '21' })).error, /Select at least one verified role/);
  const { warning } = await save({ verify: true, channel: '21', verifiedRoles: ['11'] });
  assert.match(warning, /Log Channel/);
  await save({ verify: true, channel: '21', verifiedRoles: ['11'] });
  await save({ verify: false });
  assert.deepEqual([texts.length, texts[1][0], texts[2]], [3, '77', 'delete 77']);
  assert.equal(readLog(store, '1', { modules: ['protection'] }).entries.length > 0, true);
});

test('handing out moderator powers is reported each time, and stopped when it goes on', async () => {
  const t = setup({ grants: 2, trustedMembers: ['101'] });
  t.equip(t.members[102], ['11']);
  const give = (by: string, role: string) => t.act(A.MemberRoleUpdate, by, 0, { changes: [{ key: '$add', new: [{ id: role, name: 'x' }] }] });
  // 13 can manage roles, 12 can't do anything special.
  await give('102', '12');
  await give('101', '13');
  await give('100', '13');
  assert.equal(t.alerts.length, 0);
  await give('102', '13');
  assert.deepEqual([t.titles(), t.actions()[0], t.members[102].roles.cache.size], [['Moderator Powers Granted'], 'Gave <@&13> to <@5>', 1]);
  const permissions = (old: bigint, now: bigint) => ({ targetId: '12', changes: [{ key: 'permissions', old: String(old), new: String(now) }] });
  await t.act(A.RoleUpdate, '102', 1, permissions(P.BanMembers, P.BanMembers | P.SendMessages));
  assert.equal(t.alerts.length, 1, 'nothing a moderator needs');
  await t.act(A.RoleUpdate, '102', 2, permissions(0n, P.Administrator | P.SendMessages));
  assert.equal(t.actions()[1], 'Added Administrator to <@&12>');
  assert.equal(t.titles()[2], 'Mass Power Grant Detected');
  assert.equal(t.members[102].roles.cache.size, 0);
});
