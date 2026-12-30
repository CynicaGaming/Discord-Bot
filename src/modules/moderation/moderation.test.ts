import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuditLogEvent as A, PermissionsBitField } from 'discord.js';
import { cases } from '../../core/cases.ts';
import { syncCommands } from '../../core/commands.ts';
import { handleInteraction } from '../../core/interactions.ts';
import { readLog } from '../../core/log.ts';
import { modules } from '../../core/modules.ts';
import { parseLength } from '../../core/time.ts';
import { defaults, fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';
import { bans, liftBans } from './bans.ts';

const [ADMIN, MEMBER, OTHER] = ['101', '102', '103'];
const HOUR = 3_600_000;

function setup(more: any = {}) {
  const { guild, members } = fakeServer();
  const did: any[] = [];
  const dms: string[] = [];
  members[OTHER] = { ...members[MEMBER], id: OTHER, displayName: 'user103', user: { ...members[MEMBER].user, id: OTHER } };
  const rank: Record<string, number> = { 100: 1, 101: 40, 102: 10, 103: 10 };
  for (const [id, m] of Object.entries<any>(members)) {
    m.user = { ...m.user, id, username: `user${id}`, displayName: `user${id}`, toString: () => `<@${id}>`, displayAvatarURL: () => 'https://cdn.discordapp.com/x.png', send: async (text: string) => void dms.push(text) };
    m.roles = { cache: new Map(), highest: { position: rank[id], comparePositionTo: (other: any) => rank[id] - other.position } };
    Object.assign(m, {
      moderatable: true, kickable: true, bannable: true, isCommunicationDisabled: () => id === OTHER,
      timeout: async (ms: number | null, why: string) => void did.push(['timeout', ms, why]), kick: async (why: string) => void did.push(['kick', why]),
    });
  }
  guild.members.cache = new Map(Object.entries(members));
  guild.client = { user: { id: '999' }, users: { cache: new Map(), fetch: async (id: string) => members[id]?.user ?? { id, displayName: `user${id}` } } };
  guild.bans = { create: async (id: string, options: any) => void did.push(['ban', id, options.deleteMessageSeconds]), remove: async (id: string) => void did.push(['unban', id]) };
  const store = openStore();
  const settings = { ...defaults('moderation'), ...more };
  store.save('1', feature('moderation'), { enabled: true, settings });
  async function use(who: string, commandName: string, inputs: Record<string, any> = {}) {
    const said: any[] = [];
    const say = async (m: any) => void said.push(typeof m === 'string' ? m : (m.content ?? m.embeds[0].data));
    const user = (id: string) => (id ? (members[id]?.user ?? { id, displayName: `user${id}`, toString: () => `<@${id}>`, displayAvatarURL: () => 'https://cdn.discordapp.com/x.png' }) : null);
    const i: any = {
      commandName, guild, guildId: '1', member: members[who], user: members[who].user, deferred: false, replied: false, ephemeral: null, channelId: '21',
      isMessageComponent: () => false, isModalSubmit: () => false, isChatInputCommand: () => true, isAutocomplete: () => false, inCachedGuild: () => true, isRepliable: () => true,
      deferReply: async ({ flags }: any) => void Object.assign(i, { deferred: true, ephemeral: !!flags }), reply: say, editReply: say, followUp: say,
      options: { getUser: () => user(inputs.member), getMember: () => members[inputs.member] ?? null, getString: (n: string) => inputs[n] ?? null, getInteger: () => inputs.number, getSubcommand: () => inputs.sub },
    };
    await handleInteraction(i, modules, store);
    return said.at(-1);
  }
  /** Uses the menu of a history, a button, or the form. Returns what the bot sends, one after the other. */
  async function press(who: string, customId: string, { values, reason }: { values?: string[]; reason?: string } = {}) {
    const said: any[] = [];
    const say = async (m: any) => void said.push(m);
    await handleInteraction({
      customId, values, guild, guildId: '1', member: members[who], user: members[who].user, channelId: '21',
      isMessageComponent: () => reason === undefined, isButton: () => !values && reason === undefined, isStringSelectMenu: () => !!values, isModalSubmit: () => reason !== undefined,
      isFromMessage: () => true, inCachedGuild: () => true, isRepliable: () => true, reply: say, update: say, followUp: say, showModal: async (m: any) => say(m.toJSON()), fields: { getTextInputValue: () => reason },
    } as any, modules, store);
    return said;
  }
  const all = () => cases(store).of('1', MEMBER, 100);
  return { guild, members, store, settings, use, press, did, dms, all };
}

test('a length of time can be written in many ways', () => {
  assert.deepEqual(['10m', '2 h', '1h 30m', '7days', '1 week, 2 days', '90 sec', '28d'].map((t) => parseLength(t)! / 1000), [600, 7200, 5400, 604800, 777600, 90, 2419200]);
  assert.deepEqual(['', 'soon', '10', '10x', '5m soon', '-5m', '0m'].map(parseLength), [null, null, null, null, null, null, null]);
});

test('each command does its job, tells the member and is put on record', async () => {
  const t = setup();
  const warned = await t.use(ADMIN, 'warn', { member: MEMBER, reason: 'Spam' });
  assert.deepEqual([warned.description, warned.footer.text, warned.fields.map((f: any) => f.value)], ['**Warned** <@102>', 'Case 1', ['Spam', '1 warning']]);
  assert.deepEqual(t.dms, ['You were warned in Test Server.\nReason: Spam\n-# Sent from Test Server']);
  assert.match((await t.use(ADMIN, 'timeout', { member: MEMBER, length: '2h' })).description, /for 2 hours$/);
  await t.use(ADMIN, 'kick', { member: MEMBER });
  await t.use(ADMIN, 'ban', { member: MEMBER, length: '7d', delete: '3600', reason: 'Again' });
  assert.deepEqual(t.did, [['timeout', 2 * HOUR, 'user101: No reason given'], ['kick', 'user101: No reason given'], ['ban', MEMBER, 3600]]);
  assert.deepEqual(t.all().map((c) => [c.number, c.kind, c.by_id, c.reason, c.length]), [[4, 'ban', ADMIN, 'Again', 168 * HOUR], [3, 'kick', ADMIN, '', null], [2, 'timeout', ADMIN, '', 2 * HOUR], [1, 'warn', ADMIN, 'Spam', null]]);
  assert.partialDeepStrictEqual(readLog(t.store, '1', {}).entries[0], { title: 'User Banned', level: 2, action: 'Case 4\nFor 7 days\nBy @user101\nReason: Again', userId: MEMBER });
  const { description } = await t.use(ADMIN, 'history', { member: MEMBER });
  assert.match(description, /^1 ban, 1 kick, 1 timeout, 1 warning\n\n\*\*4\. Banned\*\* for 7 days, <t:\d+:R> by <@101>\nAgain/);
});

test('moderators need permission, and can not touch their equals, betters or the protected', async () => {
  const t = setup({ allowedRoles: ['50'], protectedRoles: ['60'] });
  assert.match(await t.use(MEMBER, 'warn', { member: OTHER }), /You don't have permission to use this command/);
  t.members[MEMBER].permissions = new PermissionsBitField('KickMembers');
  assert.match(await t.use(MEMBER, 'ban', { member: OTHER }), /You don't have permission to use this command/, 'each command has its own permission');
  assert.match(await t.use(MEMBER, 'kick', { member: OTHER }), /same role as you/);
  t.members[MEMBER].roles.cache.set('50', {});
  assert.match(await t.use(MEMBER, 'ban', { member: ADMIN }), /has the same role as you or a higher one/);
  assert.match(await t.use(ADMIN, 'ban', { member: ADMIN }), /You can't use this on yourself/);
  assert.match(await t.use(ADMIN, 'ban', { member: '999' }), /This can't be used on the bot/);
  assert.match(await t.use(ADMIN, 'ban', { member: '100' }), /This can't be used on the server owner/);
  assert.match(await t.use(ADMIN, 'kick', { member: '555' }), /isn't in this server/);
  t.members[OTHER].roles.cache.set('60', {});
  assert.match(await t.use(ADMIN, 'warn', { member: OTHER }), /protected role/);
  t.members[MEMBER].bannable = false;
  assert.match(await t.use(ADMIN, 'ban', { member: MEMBER }), /can't ban user102/);
  assert.match(await t.use(ADMIN, 'timeout', { member: MEMBER, length: 'soon' }), /isn't a valid duration\. Use a format such as 10m, 2h or 7d/);
  assert.match(await t.use(ADMIN, 'timeout', { member: MEMBER, length: '29d' }), /The maximum duration is 28 days\./);
  assert.deepEqual([t.did, t.dms, t.all()], [[], [], []], 'nothing was done or said');
  await t.use(ADMIN, 'ban', { member: '555' });
  assert.deepEqual(t.did, [['ban', '555', 0]], 'someone who is not here can be banned');
});

test('a number of warnings leads to a punishment, once', async () => {
  const t = setup({ warnDays: 30, escalation: [{ id: 'a', warnings: 2, punish: 'timeout', hours: 2, days: 0 }, { id: 'b', warnings: 4, punish: 'ban', hours: 1, days: 7 }] });
  const long = Date.now() - 40 * 24 * HOUR;
  cases(t.store).add('1', 'warn', t.members[MEMBER], t.members[ADMIN], 'Expired', null, long);
  cases(t.store).add('1', 'warn', t.members[MEMBER], 'Auto Mod', 'Spam');
  const punished = async () => (await t.use(ADMIN, 'warn', { member: MEMBER })).fields.find((f: any) => f.name === 'Punishment')?.value;
  assert.equal(await punished(), undefined, 'neither old ones nor those of Auto Mod count');
  assert.equal(await punished(), 'Timed Out for 2 hours. Reached 2 warnings.');
  assert.match(t.dms.at(-1)!, /You were timed out/);
  assert.equal(await punished(), undefined);
  t.members[MEMBER].bannable = false;
  assert.match(await punished(), /couldn't ban/);
  cases(t.store).remove('1', t.all()[0].number);
  t.members[MEMBER].bannable = true;
  assert.equal(await punished(), 'Banned for 7 days. Reached 4 warnings.');
  assert.deepEqual(t.did, [['timeout', 2 * HOUR, 'Reached 2 warnings'], ['ban', MEMBER, 0]]);
  assert.partialDeepStrictEqual({ ...t.all()[0] }, { kind: 'ban', by_id: null, by_name: 'Moderation' });
});

test('a server can insist on reasons, and a refusal by Discord is not put on record', async () => {
  const t = setup({ requireReason: true, tell: false });
  assert.match(await t.use(ADMIN, 'warn', { member: MEMBER }), /This server requires a reason/);
  t.members[MEMBER].kick = async () => Promise.reject(new Error('Missing Permissions'));
  assert.match(await t.use(ADMIN, 'kick', { member: MEMBER, reason: 'x' }), /Discord rejected this action\. Check the bot's permissions/);
  assert.deepEqual([t.dms, t.all()], [[], []]);
});

test('temporary bans end, also once the module is off, but not for those who were banned again', async () => {
  const t = setup();
  const client: any = { ...t.guild.client, guilds: { cache: new Map([['1', t.guild]]) } };
  const tick = () => feature('moderation').tick!(client, t.store);
  await t.use(ADMIN, 'ban', { member: MEMBER, length: '1h' });
  await tick();
  assert.equal(t.did.length, 1);
  bans(t.store).set('1', MEMBER, Date.now() - 1);
  t.store.save('1', feature('moderation'), { enabled: false, settings: t.settings });
  await tick();
  await tick();
  assert.deepEqual(t.did.slice(1), [['unban', MEMBER]]);
  assert.partialDeepStrictEqual(t.all()[0], { kind: 'unban', by_id: null, reason: 'The ban was temporary' });
  bans(t.store).set('1', MEMBER, Date.now() - 1);
  await run('moderation', 'guildAuditLogEntryCreate', t.settings, t.store, { action: A.MemberBanAdd, executorId: ADMIN, targetId: MEMBER, reason: null, changes: [] }, t.guild);
  await tick();
  assert.equal(t.did.length, 2);
});

test('what others do goes on record, and mistakes can be corrected', async () => {
  const t = setup();
  const audit = (more: any) => run('moderation', 'guildAuditLogEntryCreate', t.settings, t.store, { action: A.MemberKick, executorId: ADMIN, targetId: MEMBER, reason: 'By hand', changes: [], ...more }, t.guild);
  await audit({});
  await audit({ executorId: '999' });
  await audit({ action: A.MemberUpdate, changes: [{ key: 'communication_disabled_until', new: new Date(Date.now() + HOUR - 500).toISOString() }] });
  await audit({ action: A.MemberUpdate, changes: [{ key: 'nick', new: 'x' }] });
  assert.deepEqual(t.all().map((c) => [c.kind, c.reason, c.length]), [['timeout', 'By hand', HOUR], ['kick', 'By hand', null]]);

  const [again, entry] = await t.press(ADMIN, `moderation:pick:${MEMBER}:0`, { values: ['1'] });
  assert.deepEqual(again.components[0].toJSON().components[0].options.map((o: any) => [o.label, o.description]), [['2. Timed Out', 'By hand'], ['1. Kicked', 'By hand']]);
  assert.match(entry.embeds[0].data.description, /^\*\*1\. Kicked/);
  assert.deepEqual(entry.components[0].toJSON().components.map((c: any) => c.custom_id), ['moderation:reason:1', 'moderation:remove:1']);
  const [form] = await t.press(ADMIN, 'moderation:reason:1');
  assert.deepEqual([form.custom_id, form.components[0].component.value], ['moderation:reason:1', 'By hand']);
  assert.match((await t.press(ADMIN, 'moderation:reason:1', { reason: ' ' }))[0].content, /Enter a reason/);
  assert.match((await t.press(ADMIN, 'moderation:reason:1', { reason: 'Raid' }))[0].content, /Case 1 updated\./);
  assert.equal(cases(t.store).get('1', 1)!.reason, 'Raid');
  assert.match((await t.press(ADMIN, 'moderation:remove:2'))[0].content, /Case 2 removed\. The action itself wasn't reversed\./);
  assert.match((await t.press(ADMIN, 'moderation:remove:2'))[0].content, /no longer exists/);

  assert.match((await t.press(OTHER, 'moderation:remove:1'))[0].content, /You don't have permission to use this command/);
  t.members[MEMBER].permissions = new PermissionsBitField('ModerateMembers');
  for (const id of ['moderation:remove:1', 'moderation:reason:1']) assert.match((await t.press(MEMBER, id))[0].content, /your own history/);
  assert.equal(t.all().length, 1);
  await t.use(ADMIN, 'warn', { member: MEMBER });
  assert.deepEqual(t.all().map((c) => c.number), [3, 1], 'a number is never used twice');
});

test('commands are hidden from those who can not use them, unless roles are allowed', async () => {
  const t = setup();
  const sent: any[] = [];
  t.guild.commands = { set: async (commands: any[]) => void sent.push(Object.fromEntries(commands.map((c) => [c.name, c.default_member_permissions]))) };
  await syncCommands(t.guild, t.store);
  assert.deepEqual([sent[0].ban, sent[0].warn], ['4', String(1n << 40n)]);
  t.store.save('1', feature('moderation'), { enabled: true, settings: { ...t.settings, allowedRoles: ['50'] } });
  await syncCommands(t.guild, t.store);
  assert.equal(sent[1].ban, null);
});

test('a temporary ban is lifted once Discord answers again', async () => {
  const { guild } = fakeServer();
  const store = openStore();
  const answers: any[] = [Object.assign(new Error('Service Unavailable'), { status: 503 }), null, Object.assign(new Error('Missing Permissions'), { code: 50013 })];
  guild.bans = { remove: async () => { const error = answers.shift(); if (error) throw error; } };
  const client: any = { guilds: { cache: new Map([['1', guild]]) } };
  const lifted: string[] = [];
  const lift = () => liftBans(client, store, async (_, id) => void lifted.push(id), 10);
  bans(store).set('1', '5', 1);
  await lift();
  assert.deepEqual([lifted, bans(store).due(10).length], [[], 1], 'tried again later');
  await lift();
  assert.deepEqual([lifted, bans(store).due(10).length], [['5'], 0]);
  bans(store).set('1', '6', 1);
  await lift();
  assert.deepEqual([lifted, bans(store).due(10).length], [['5'], 0], 'without the permission there is no point');
});

test('a banned user appeals on the website, and whoever may unban decides', async () => {
  const w = await website();
  const banned = new Set(['555', '556']);
  const unknown = Object.assign(new Error('Unknown Ban'), { code: 10026 });
  w.guild.bans = { fetch: async ({ user }: any) => (banned.has(user) ? {} : Promise.reject(unknown)), remove: async (id: string) => (banned.delete(id) ? undefined : Promise.reject(unknown)) };
  w.guild.client.users.fetch = async (id: string) => ({ id, username: `user${id}`, displayName: `user${id}` });
  const posted: any[] = [];
  const edits: any[] = [];
  Object.assign(w.guild.channels.cache.get('21'), { isSendable: () => true, isTextBased: () => true, send: async (m: any) => (posted.push(m), { id: '9' }), messages: { edit: async (_: string, m: any) => void edits.push(m) } });
  const save = (more: any) => w.store.save('1', feature('moderation'), { enabled: true, settings: { ...defaults('moderation'), ...more } });
  const [user, other, stranger, admin, member] = await Promise.all(['555', '556', '557', '100', MEMBER].map(w.logIn));
  const ask = async (who: string, path: string, method = 'GET', body?: any) => {
    const response = await w.call(who, method, path, body);
    return { status: response.status, body: (await response.json()) as any };
  };
  save({});
  assert.equal((await ask(user, 'appeal/1')).status, 404, 'off');
  save({ appeals: true, appealChannel: '21', appealWait: 30 });
  assert.deepEqual([await ask(stranger, 'appeal/1'), await ask(user, 'appeal/2')], [{ status: 404, body: { error: 'Not found.' } }, { status: 404, body: { error: 'Not found.' } }], 'nobody learns where the bot is');
  assert.partialDeepStrictEqual((await ask(user, 'appeal/1')).body, { server: { name: 'Test Server' }, canAppeal: true, last: null });

  assert.equal((await ask(user, 'appeal/1', 'POST', { text: '  ' })).status, 400);
  assert.equal((await ask(user, 'appeal/1', 'POST', { text: 'x'.repeat(2001) })).status, 400);
  const both = await Promise.all([1, 2].map(() => ask(user, 'appeal/1', 'POST', { text: 'Sorry @everyone' })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400], 'one at a time');
  assert.equal(posted.length, 1);
  assert.deepEqual(posted[0].allowedMentions, { parse: [] });
  assert.ok(!Buffer.from((w.store.db.prepare('SELECT text FROM ban_appeal').get() as any).text).includes('Sorry'), 'encrypted');
  await ask(other, 'appeal/1', 'POST', { text: 'Me too' });

  assert.equal((await ask(member, 'page/1/moderation')).status, 404);
  assert.equal((await ask(member, 'page/1/moderation/1', 'POST', { approve: true, reason: '' })).status, 404);
  const list = (await ask(admin, 'page/1/moderation')).body;
  assert.deepEqual([list.open, list.entries.map((e: any) => [e.user, e.text, e.status])], [2, [['user556', 'Me too', 'open'], ['user555', 'Sorry @everyone', 'open']]]);
  const [second, first] = list.entries.map((e: any) => e.id);

  assert.equal((await ask(admin, `page/1/moderation/${first}`, 'POST', { approve: false, reason: 'Not yet' })).status, 200);
  assert.match((await ask(admin, `page/1/moderation/${first}`, 'POST', { approve: true, reason: '' })).body.error, /already decided/);
  const told = (await ask(user, 'appeal/1')).body;
  assert.partialDeepStrictEqual(told, { canAppeal: false, last: { status: 'rejected', reason: 'Not yet' } });
  assert.ok(told.againAt > Date.now() + 29 * 24 * HOUR);
  assert.equal((await ask(user, 'appeal/1', 'POST', { text: 'Again' })).status, 400);
  assert.deepEqual([edits[0].components, banned.has('555')], [[], true]);
  save({ appeals: true, appealWait: 0 });
  assert.equal((await ask(user, 'appeal/1')).body.canAppeal, true);

  assert.equal((await ask(admin, `page/1/moderation/${second}`, 'POST', { approve: true, reason: '' })).status, 200);
  assert.ok(!banned.has('556'));
  assert.partialDeepStrictEqual({ ...cases(w.store).of('1', '556', 1)[0] }, { kind: 'unban', by_id: '100', reason: 'Appeal approved' });
});

test('the message about a ban has the link to appeal', async () => {
  process.env.PUBLIC_URL = 'https://bot.example.com';
  process.env.DISCORD_CLIENT_SECRET = 'x';
  try {
    const t = setup({ appeals: true });
    await t.use(ADMIN, 'kick', { member: MEMBER });
    await t.use(ADMIN, 'ban', { member: MEMBER });
    assert.ok(!t.dms[0].includes('Appeal'));
    assert.match(t.dms[1], /Appeal this ban: https:\/\/bot\.example\.com\/#appeal\/1/);
  } finally {
    delete process.env.PUBLIC_URL;
    delete process.env.DISCORD_CLIENT_SECRET;
  }
});
