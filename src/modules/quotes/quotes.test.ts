import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApplicationCommandType } from 'discord.js';
import { syncCommands } from '../../core/commands.ts';
import { handleInteraction } from '../../core/interactions.ts';
import { readLog } from '../../core/log.ts';
import { modules } from '../../core/modules.ts';
import { defaults, fakeServer, feature, openStore, staffIs, website } from '../../../test/fake.ts';

const [ADMIN, MEMBER] = ['101', '102'];

function setup(settings: any = {}, enabled = true) {
  const { guild, members } = fakeServer();
  const store = openStore();
  store.save('1', feature('quotes'), { enabled, settings: { ...defaults('quotes'), ...settings } });
  guild.members.search = async ({ query }: any) => new Map(Object.values(members).filter((m) => m.displayName.startsWith(query.toLowerCase())).map((m) => [m.id, m]));
  guild.members.cache = new Map([[ADMIN, members[ADMIN]]]);
  guild.client = { users: { fetch: async (id: string) => members[id]?.user ?? Promise.reject(new Error('Unknown User')) } };
  const channel = guild.channels.cache.get('21');
  channel.send = async (message: any) => (channel.sent.push(message), { url: 'https://discord.com/q' });
  /** What the bot answers first. */
  const start = async (kind: string, more: any, who = MEMBER) => {
    const answers: any[] = [];
    const is = (name: string) => () => name === kind;
    const interaction: any = {
      guild, guildId: '1', channelId: '22', member: members[who], user: members[who].user, client: guild.client, deferred: false, replied: false,
      inCachedGuild: () => true, isRepliable: () => true, isMessageComponent: is(''), isModalSubmit: is('form'),
      isChatInputCommand: is('command'), isAutocomplete: is('autocomplete'), isMessageContextMenuCommand: is('menu'),
      reply: async (m: any) => ((interaction.replied = true), answers.push(m)), deferReply: async () => (interaction.deferred = interaction.ephemeral = true),
      editReply: async (m: any) => answers.push(m), respond: async (m: any) => answers.push(m), showModal: async (m: any) => answers.push(m.toJSON()),
      ...more,
    };
    await handleInteraction(interaction, modules, store);
    return answers[0];
  };
  const command = (commandName: string, sub: string, given: any, who?: string) =>
    start('command', { commandName, options: { getSubcommand: () => sub, getString: (key: string) => given[key], getInteger: (key: string) => given[key] ?? null } }, who);
  return {
    guild, members, store, start, sent: channel.sent,
    add: (message: string, name: string, who?: string) => command('quotes', 'add', { message, name }, who),
    show: (number?: number) => command('quote', '', { number }),
    edit: (number: number, who?: string) => command('quotes', 'edit', { number }, who),
    save: (number: number, message: string, name: string, who = ADMIN) => start('form', { customId: `quotes:edit:${number}`, fields: { getTextInputValue: (id: string) => ({ message, name })[id] } }, who),
    drop: (number: number, who?: string) => command('quotes', 'delete', { number }, who),
    pick: (targetMessage: any) => start('menu', { commandName: 'Quote', targetMessage: { content: 'Hello', author: members[ADMIN].user, webhookId: null, ...targetMessage } }),
    last: () => readLog(store, '1', {}).entries[0] as any,
  };
}
/** The text, the footer, and whether there is a picture. */
const shown = (m: any) => {
  const { description, footer, thumbnail } = m.embeds[0].toJSON();
  return [description, footer.text, !!thumbnail];
};

test('quotes are added for a member or for any name, and get a number', async () => {
  const t = setup();
  const answer = await t.add('I will be right back', '<@101>');
  assert.deepEqual(shown(answer), ['"I will be right back"\n— <@101>', 'Quote 1 | Quoted by: user102', true]);
  assert.deepEqual(answer.allowedMentions, { parse: [] }, 'nobody is notified');
  assert.partialDeepStrictEqual(t.last(), { title: 'Quote Added', userId: MEMBER, text: 'I will be right back', channel: 'channel22' });
  assert.deepEqual(shown(await t.add('"Be yourself {user}"', '@Oscar')), ['"Be yourself {user}"\n— Oscar', 'Quote 2 | Quoted by: user102', false], 'quotation marks are not doubled, and variables in a quote stay text');
  assert.equal(shown(await t.add('Hi', 'User101'))[0], '"Hi"\n— <@101>', 'a whole name is enough');
  assert.equal(shown(await t.add('Ask <@101> in <#21>', 'Oscar'))[0], '"Ask @user101 in #channel21"\n— Oscar', 'names outlive their codes');
  assert.match((await t.add('Hi', '<@555>')).content, /aren't in this server/);
  assert.match((await t.add('  ', 'Oscar')).content, /Write what they said/);
  assert.match((await t.show(5)).content, /no quote 5/, 'none of those were kept');
});

test('a message is quoted from its menu', async () => {
  const t = setup();
  assert.deepEqual(shown(await t.pick({})), ['"Hello"\n— <@101>', 'Quote 1 | Quoted by: user102', true]);
  assert.deepEqual(shown(await t.pick({ webhookId: '9', author: { id: '9', displayName: 'News' } })), ['"Hello"\n— News', 'Quote 2 | Quoted by: user102', false]);
  assert.match((await t.pick({ content: '' })).content, /no text to quote/);
  assert.match(shown(await t.pick({ content: 'x'.repeat(4000) }))[0] as string, /x…"\n— <@101>$/, 'whoever said it is never cut off');
  assert.match((await setup({}, false).pick({})).content, /turned off/);
});

test('/quote shows one by its number, or any', async () => {
  const t = setup();
  assert.match((await t.show()).content, /no quotes yet/);
  await t.add('One', 'Oscar');
  await t.add('Two', '<@101>');
  assert.equal(shown(await t.show(1))[0], '"One"\n— Oscar');
  const seen = new Set<unknown>();
  for (let i = 0; i < 60; i++) seen.add(shown(await t.show())[0]);
  assert.equal(seen.size, 2);
  delete t.members[ADMIN];
  t.guild.members.cache.clear();
  assert.deepEqual(shown(await t.show(2)), ['"Two"\n— <@101>', 'Quote 2 | Quoted by: user102', false], 'also of someone who left');
});

test('only staff edit and delete, and a number is never used again', async () => {
  const t = setup();
  staffIs(t.store, ['12']);
  await t.add('Helo', 'Oscar');
  for (const answer of [await t.edit(1), await t.save(1, 'x', 'y', MEMBER), await t.drop(1)]) assert.match(answer.content, /Only staff/);
  t.members[MEMBER].roles.cache.set('12', {});
  assert.deepEqual((await t.edit(1)).components.map((c: any) => c.component.value), ['Helo', 'Oscar'], 'staff by role is enough, and the form is filled in');

  assert.equal(shown(await t.save(1, 'Hello', 'Oscar'))[0], '"Hello"\n— Oscar');
  assert.partialDeepStrictEqual(t.last(), { title: 'Quote Edited', userId: ADMIN, text: 'Before:\nHelo\n\nAfter:\nHello' });
  assert.equal(shown(await t.save(1, 'Hello', 'user101'))[0], '"Hello"\n— <@101>');
  assert.equal(shown(await t.save(1, 'Hello you', 'user101'))[0], '"Hello you"\n— <@101>', 'the member stays');

  await t.add('Second', 'Oscar');
  assert.match((await t.drop(2)).content, /was deleted/);
  assert.partialDeepStrictEqual(t.last(), { title: 'Quote Deleted', text: 'Second' });
  for (const answer of [await t.show(2), await t.edit(2), await t.save(2, 'x', 'y'), await t.drop(2)]) assert.match(answer.content, /no quote 2/);
  assert.equal(shown(await t.add('Third', 'Oscar'))[1], 'Quote 3 | Quoted by: user102');
});

test('new quotes can have a channel of their own', async () => {
  const t = setup({ channel: '21' });
  assert.equal(await t.add('Hello', 'Oscar'), 'Quote 1 was added: https://discord.com/q');
  assert.equal(shown(t.sent[0])[0], '"Hello"\n— Oscar');
  assert.ok((await t.show(1)).embeds, 'reading one answers right there');
  t.guild.channels.cache.get('21').send = async () => Promise.reject(new Error('Missing Access'));
  assert.match(await t.add('Hello', 'Oscar'), /Quote 2 was added, but/);
  t.guild.channels.cache.delete('21');
  assert.match((await t.add('Hello', 'Oscar')).content, /no longer exists/);
});

test('not everyone may add quotes, and Auto Mod has a say', async () => {
  assert.match((await setup({ allowedRoles: ['11'] }).add('Hello', 'Oscar')).content, /can't add quotes/);
  const t = setup({ allowedRoles: ['11'], ignoredRoles: ['12'] });
  t.members[MEMBER].roles.cache.set('11', {});
  assert.ok((await t.add('Hello', 'Oscar')).embeds);
  t.members[MEMBER].roles.cache.set('12', {});
  assert.match((await t.pick({})).content, /can't add quotes/);
  assert.ok((await t.show()).embeds, 'everyone can read them');

  const strict = setup();
  const rule = { ...Object.fromEntries(Object.entries((feature('automod').settings as any).rules.fields).map(([key, f]: any) => [key, f.default ?? []])), id: 'a', name: 'No Invites', kind: 'invites' };
  strict.store.save('1', feature('automod'), { enabled: true, settings: { ...defaults('automod'), rules: [rule] } });
  const refused = await strict.add('join discord.gg/abc', 'Oscar');
  assert.ok(refused.content && !refused.embeds, 'the bot is no way around the rules');
  assert.match((await strict.show()).content, /no quotes yet/);
});

test('names are suggested, and the commands are only there while the module is on', async () => {
  const t = setup();
  const type = (name: string) => t.start('autocomplete', { commandName: 'quotes', options: { getFocused: () => name } });
  assert.deepEqual(await type('@user1'), [...['100', '101', '102'].map((id) => ({ name: `user${id}`, value: `<@${id}>` })), { name: 'user1', value: 'user1' }]);
  assert.deepEqual(await type('user101'), [{ name: 'user101', value: '<@101>' }]);
  assert.deepEqual(await type(''), []);
  const sets: any[] = [];
  t.guild.commands.set = async (list: any[]) => sets.push(list.filter((c) => /quote/i.test(c.name)).map((c) => [c.name, c.type]));
  await syncCommands(t.guild, t.store);
  await syncCommands(t.guild, setup({}, false).store);
  const { ChatInput, Message } = ApplicationCommandType;
  assert.deepEqual(sets, [[['quote', ChatInput], ['quotes', ChatInput], ['Quote', Message]], []]);
});

test('every member of the server can read the list on the website, and nobody else', async () => {
  const { store, members, logIn, call, base, realFetch } = await website();
  const member = await logIn(MEMBER);
  const get = async (path: string, who = member) => { const r = await call(who, 'GET', path); return [r.status, (await r.json()) as any]; };
  assert.equal((await get('list/1/quotes'))[0], 404, 'off');
  assert.deepEqual((await get('me'))[1].lists, []);
  store.save('1', feature('quotes'), { enabled: true, settings: defaults('quotes') });
  for (let i = 1; i <= 35; i++) store.db.prepare("INSERT INTO quote VALUES ('1', ?, ?, NULL, ?, '102', 'user102', ?)").run(i, i === 7 ? 'A 100% rare one' : `Text ${i}`, i === 9 ? 'Oscar' : 'Robin', i);
  store.db.prepare("INSERT INTO quote VALUES ('2', 1, 'Elsewhere', NULL, 'x', '1', 'x', 1), ('1', 36, NULL, NULL, '', '102', 'user102', 1)").run();

  assert.deepEqual((await get('me'))[1].lists, [{ server: 'Test Server', module: 'quotes', name: 'All Quotes', path: 'list/1/quotes' }]);
  assert.equal((await get('servers/1'))[0], 404, 'the dashboard stays closed');
  const [status, first] = await get('list/1/quotes');
  assert.deepEqual([status, first.server.name, first.total, first.entries.length, first.entries[0]], [200, 'Test Server', 35, 30, { title: 'Quote 35', text: 'Text 35', name: 'Robin', note: 'Quoted by: user102', at: 35 }]);
  assert.deepEqual((await get('list/1/quotes?skip=30'))[1].entries.map((e: any) => e.title), ['Quote 5', 'Quote 4', 'Quote 3', 'Quote 2', 'Quote 1']);
  assert.deepEqual((await get('list/1/quotes?q=100%25'))[1].entries.map((e: any) => e.title), ['Quote 7']);
  assert.deepEqual((await get('list/1/quotes?q=oscar'))[1].total, 1);

  assert.equal((await realFetch(`${base}/api/list/1/quotes`)).status, 401);
  for (const path of ['list/2/quotes', 'list/1/roll', 'list/1', 'list']) assert.equal((await get(path))[0], 404, path);
  delete members[MEMBER];
  assert.equal((await get('list/1/quotes'))[0], 404, 'not after leaving the server');
  const start = await realFetch(`${base}/login?to=list/1/quotes`, { redirect: 'manual' });
  assert.match(start.headers.getSetCookie()[0], /\.list\/1\/quotes/);
  for (const to of ['//evil.com', 'list/1/quotes/../..', 'list/1/x?y']) assert.doesNotMatch((await realFetch(`${base}/login?to=${encodeURIComponent(to)}`, { redirect: 'manual' })).headers.getSetCookie()[0], /evil|list/);
});
