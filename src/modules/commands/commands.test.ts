import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import { handleInteraction } from '../../core/interactions.ts';
import { modules } from '../../core/modules.ts';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, website } from '../../../test/fake.ts';
import { register } from './run.ts';
import { settings as fields } from './settings.ts';
import { render } from './variables.ts';

const [ADMIN, MEMBER, OTHER] = ['101', '102', '103'];
const make = (command: any): any => (withDefaults(fields, { commands: [{ id: 'c', name: 'hey', description: 'x', ...command }] } as any) as any).commands[0];

function setup(command: any, more: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  store.save('1', feature('commands'), { enabled: true, settings: { ...withDefaults(fields), ...more, commands: [make(command)] } });
  members[OTHER] = { ...members[MEMBER], id: OTHER, given: [], user: { ...members[MEMBER].user, id: OTHER } };
  guild.emojis = { cache: new Collection([['7', { name: 'pog', toString: () => '<:pog:7>' }]]) };
  const dms: any[] = [];
  for (const m of Object.values<any>(members)) {
    const roles = new Map<string, any>();
    Object.assign(m, { displayName: `user${m.id}`, toString: () => `<@${m.id}>`, displayAvatarURL: () => `https://cdn.discordapp.com/${m.id}.png`, send: async (x: any) => void dms.push(x) });
    m.roles = { cache: roles, add: async (ids: string[]) => ids.forEach((id) => roles.set(id, {})), remove: async (ids: string[]) => ids.forEach((id) => roles.delete(id)) };
  }
  async function use(who: string, inputs: Record<string, any> = {}, channelId = '21') {
    const said: any[] = [];
    const say = async (m: any) => void said.push(typeof m === 'string' ? { content: m } : m);
    const i: any = {
      commandName: 'hey', guild, guildId: '1', channelId, channel: { id: channelId, isThread: () => channelId === '30', parentId: '22' }, member: members[who], user: members[who].user, deferred: false, replied: false, ephemeral: null,
      isMessageComponent: () => false, isModalSubmit: () => false, isChatInputCommand: () => true, isAutocomplete: () => false, inCachedGuild: () => true, isRepliable: () => true,
      deferReply: async () => void ((i.deferred = true), (i.ephemeral = true)), reply: async (m: any) => (await say(m), (i.replied = true)), editReply: say, followUp: say,
      options: { get: (n: string) => (n in inputs ? { value: inputs[n] } : null), getMember: (n: string) => members[inputs[n]] ?? null, getUser: (n: string) => (n in inputs ? { id: inputs[n] } : null), getRole: () => null },
    };
    await handleInteraction(i, modules, store);
    return said;
  }
  return { guild, members, use, dms, posts: guild.channels.cache.get('21').sent };
}

test('a member can not ping everyone, roles or run variables through what they type', async () => {
  const { use } = setup({ message: 'You said {words}', asks: true, inputs: [{ name: 'words', kind: 'text' }] });
  const [answer] = await use(MEMBER, { words: '@everyone <@&11> {server} :pog:' });
  assert.equal(answer.content, 'You said @\u200beveryone <@\u200b&11> {server} :pog:');
  assert.deepEqual(answer.allowedMentions, { parse: ['users'], roles: [] });
});

test('only pings the admin wrote into the reply go out', async () => {
  const [answer] = await setup({ message: '@here <@&12>, {user} needs help' }).use(MEMBER);
  assert.deepEqual(answer.allowedMentions, { parse: ['users', 'everyone'], roles: ['12'] });
});

test('variables, emoji and members are filled in', async () => {
  const { use, guild } = setup({
    message: '{user} waves at {who} ({who.username}) in {server} :pog: {nope}{note}',
    asks: true,
    inputs: [{ name: 'who', kind: 'member' }, { name: 'note', kind: 'text', required: false }],
  });
  const [answer] = await use(MEMBER, { who: OTHER });
  assert.equal(answer.content, '<@102> waves at <@103> (user103) in Test Server <:pog:7> {nope}');
  assert.match((await use(MEMBER, { who: '999' }))[0].content, /That member isn't in this server/);

  const none = new Map<string, string>();
  for (let i = 0; i < 50; i++) {
    const roll = Number(render('{random:3-1}', none, guild));
    assert.ok(roll >= 1 && roll <= 3);
    assert.match(render('{choose:red| blue }', none, guild), /^(red|blue)$/);
  }
  assert.equal(render('<:pog:7> 10:30:45 {random:x}', none, guild), '<:pog:7> 10:30:45 {random:x}');
});

test('facts, roles and channels are filled in, and a role named by the admin is pinged', async () => {
  const t = setup({
    message: '{@role12} {#channel21} {@nope} {@@everyone}|{user.id} {user.joined} {channel.name} {server.boosts}|{who}{who.joined}',
    asks: true,
    inputs: [{ name: 'who', kind: 'member', required: false }],
  });
  t.members[MEMBER].joinedTimestamp = 60_000;
  const [answer] = await t.use(MEMBER);
  assert.equal(answer.content, '<@&12> <#21> {@nope} {@@everyone}|102 <t:60:D> channel21 0|');
  assert.deepEqual(answer.allowedMentions, { parse: ['users'], roles: ['12'] });

  const typed = setup({ message: '{words}', asks: true, inputs: [{ name: 'words', kind: 'text' }] });
  const [echo] = await typed.use(MEMBER, { words: '{@role12}' });
  assert.deepEqual([echo.content, echo.allowedMentions.roles], ['{@role12}', []], 'a member can not ping a role by its name');
});

test('roles are given, taken and toggled, but never ones with power', async () => {
  const roles = (kind: string, ids: string[], more = {}) => setup({ acts: true, actions: [{ kind, roles: ids, ...more }] });
  const toggle = roles('toggle', ['11']);
  assert.equal((await toggle.use(MEMBER)).at(-1).content, 'Done.');
  assert.ok(toggle.members[MEMBER].roles.cache.has('11'));
  await toggle.use(MEMBER);
  assert.ok(!toggle.members[MEMBER].roles.cache.has('11'));

  const risky = roles('give', ['11', '13']);
  assert.match((await risky.use(MEMBER)).at(-1).content, /couldn't be changed/);
  assert.deepEqual([...risky.members[MEMBER].roles.cache.keys()], ['11']);

  const other = setup({ asks: true, inputs: [{ name: 'who', kind: 'member' }], acts: true, actions: [{ kind: 'give', roles: ['11'], target: 'member' }] });
  await other.use(MEMBER, { who: OTHER });
  assert.ok(other.members[OTHER].roles.cache.has('11'));
  assert.ok(!other.members[MEMBER].roles.cache.has('11'));
});

test('limits and cooldowns hold', async () => {
  const t = setup({ message: 'hi', limited: true, allowedRoles: ['11'], blockedRoles: ['12'], channels: ['21'] });
  const said = async (who: string, channel?: string) => (await t.use(who, {}, channel))[0].content;
  assert.match(await said(MEMBER), /You don't have permission to use this command/);
  t.members[MEMBER].roles.cache.set('11', {});
  assert.equal(await said(MEMBER), 'hi');
  assert.match(await said(MEMBER, '22'), /This command only works in <#21>\./);
  t.members[MEMBER].roles.cache.set('12', {});
  assert.match(await said(MEMBER), /You don't have permission to use this command/);
  assert.equal(await said(ADMIN, '22'), 'hi', 'administrators are not limited');

  const ignored = setup({ message: 'hi', limited: true, ignoredChannels: ['22'] });
  assert.equal((await ignored.use(MEMBER, {}, '21'))[0].content, 'hi');
  assert.match((await ignored.use(MEMBER, {}, '22'))[0].content, /in this channel/);

  const each = setup({ id: 'each', message: 'hi', cools: true, cooldown: 60 });
  await each.use(MEMBER);
  assert.match((await each.use(MEMBER))[0].content, /You can use this command again/);
  assert.equal((await each.use(OTHER))[0].content, 'hi');
  const all = setup({ id: 'all', message: 'hi', cools: true, cooldown: 60, cooldownFor: 'server' });
  await all.use(MEMBER);
  assert.match((await all.use(OTHER))[0].content, /You can use this command again/);
});

test('ignored channels and roles count for every command, but not for administrators', async () => {
  const t = setup({ message: 'hi' }, { ignoredChannels: ['22'], ignoredRoles: ['12'] });
  const said = async (who: string, channelId?: string) => (await t.use(who, {}, channelId))[0].content;
  assert.equal(await said(MEMBER), 'hi');
  assert.match(await said(MEMBER, '22'), /in this channel/);
  assert.match(await said(MEMBER, '30'), /in this channel/, 'a thread belongs to its channel');
  assert.equal(await said(ADMIN, '22'), 'hi');
  t.members[MEMBER].roles.cache.set('12', {});
  assert.match(await said(MEMBER), /You don't have permission to use this command/);
});

test('messages are posted and sent, and one failed action does not stop the next', async () => {
  const t = setup({ message: 'ok', acts: true, actions: [{ kind: 'post', channel: 'gone', message: 'x' }, { kind: 'post', channel: '21', message: '{username} applied' }, { kind: 'dm', message: 'Thanks' }] });
  const said = await t.use(MEMBER);
  assert.deepEqual(said.map((m) => m.content), ['ok', "The message couldn't be posted."]);
  assert.equal(t.posts[0].content, 'user102 applied');
  assert.match(t.dms[0], /^Thanks\n-# Sent from Test Server/);
});

test('commands are registered the way Discord wants', () => {
  const data: any = register(make({ asks: true, inputs: [{ name: 'a', kind: 'text', required: false }, { name: 'b', kind: 'choice', required: true, choices: 'x\n\n x \ny' }] }));
  assert.deepEqual(data.options.map((o: any) => o.name), ['b', 'a'], 'required inputs come first');
  assert.deepEqual(data.options[0].choices, [{ name: 'x', value: 'x' }, { name: 'y', value: 'y' }]);
  assert.deepEqual((register(make({ asks: false, inputs: [{ name: 'a' }] })) as any).options, []);
});

test('the website publishes commands and explains what is wrong with them', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const save = async (...commands: any[]) => {
    const response = await call(admin, 'PUT', 'servers/1/modules/commands', { enabled: true, settings: { ...withDefaults(fields), commands: commands.map((c) => ({ ...make(c), id: undefined })) } });
    return response.ok ? 'ok' : ((await response.json()) as any).error;
  };
  assert.equal(await save({ message: 'hi' }, { name: 'größe', message: 'hi' }), 'ok');
  assert.deepEqual(guild.commands.published.at(-1), ['hey', 'größe']);
  assert.match(await save({ name: 'Two Words', message: 'x' }), /lowercase/);
  assert.match(await save({ message: 'x' }, { message: 'x' }), /Command 2: The name \/hey is used by more than one command\./);
  assert.match(await save({ name: 'ticket', message: 'x' }), /already one of the bot's own/);
  assert.match(await save({}), /Add a reply or an action/);
  assert.match(await save({ message: 'x', buttons: true, links: [{ label: 'Go', url: 'javascript:alert(1)' }] }), /must start with https/);
  assert.match(await save({ acts: true, actions: [{ kind: 'give', roles: ['13'] }] }), /Moderator Powers/);
  assert.match(await save({ acts: true, actions: [{ kind: 'give', roles: ['12'] }] }), /Above Your Role/);
  assert.match(await save({ acts: true, actions: [{ kind: 'give', roles: ['11'], target: 'member' }] }), /Add a member input to use Entered Member/);
  assert.match(await save({ message: 'x', asks: true, inputs: [{ name: 'a', description: 'a' }, { name: 'a', description: 'a' }] }), /Command 1: The input name a is used more than once\./);

  const preview = async (focus?: number) =>
    ((await (await call(admin, 'POST', 'servers/1/modules/commands/preview', { settings: { ...withDefaults(fields), commands: [make({ message: 'one' }), make({ name: 'b', message: 'two' })] }, focus })).json()) as any)[0];
  assert.equal((await preview()).content, 'one');
  assert.equal((await preview(1)).label, '/b');
  guild.commands.set = async () => Promise.reject(new Error('Rate limited'));
  const response = await call(admin, 'PUT', 'servers/1/modules/commands', { enabled: false, settings: withDefaults(fields) });
  assert.match(((await response.json()) as any).warning, /Saved, but Discord rejected the commands\. Save again in a minute/);
});

test('members can be found by administrators only', async () => {
  const { logIn, call, guild } = await website();
  guild.members.search = async ({ query }: any) => new Collection([['102', { id: '102', displayName: `${query}y`, user: { username: 'ann' } }]]);
  assert.deepEqual(await (await call(await logIn('101'), 'GET', 'servers/1/members?q=ann')).json(), [{ id: '102', name: 'anny', detail: 'ann' }]);
  assert.equal((await call(await logIn('102'), 'GET', 'servers/1/members?q=ann')).status, 404);
});
