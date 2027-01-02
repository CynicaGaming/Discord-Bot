import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApplicationCommandType, Collection, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { syncCommands } from '../../core/commands.ts';
import { readLog } from '../../core/log.ts';
import { modules } from '../../core/modules.ts';
import { defaults, fakeServer, feature, openStore, staffIs, website, zoneIs, handleInteraction, plain } from '../../../test/fake.ts';
import { quotes } from './data.ts';

const [ADMIN, MEMBER] = ['101', '102'];
const SENT = Date.UTC(2026, 2, 5, 14, 30);
/** A day as the form shows it. */
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

function setup(settings: any = {}, enabled = true) {
  const { guild, members } = fakeServer();
  const store = openStore();
  store.save('1', feature('quotes'), { enabled, settings: { ...defaults('quotes'), ...settings } });
  for (const m of Object.values(members)) m.user.username = `${m.id}_account`;
  guild.members.search = async ({ query }: any) => new Map(Object.values(members).filter((m) => [m.displayName, m.user.username].some((n) => n.startsWith(query.toLowerCase()))).map((m) => [m.id, m]));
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
      inCachedGuild: () => true, isRepliable: () => true, isMessageComponent: is('press'), isStringSelectMenu: () => !!more.values, isModalSubmit: is('form'), isFromMessage: () => false,
      isChatInputCommand: is('command'), isAutocomplete: is('autocomplete'), isMessageContextMenuCommand: is('menu'),
      reply: async (m: any) => ((interaction.replied = true), answers.push(plain(m))), deferReply: async () => (interaction.deferred = interaction.ephemeral = true),
      editReply: async (m: any) => answers.push(m), update: async (m: any) => answers.push({ ...plain(m), isUpdate: true }), respond: async (m: any) => answers.push(m), showModal: async (m: any) => answers.push(m.toJSON()),
      ...more,
    };
    await handleInteraction(interaction, modules, store);
    return answers[0];
  };
  const command = (commandName: string, sub: string, given: any, who?: string) =>
    start('command', { commandName, options: { getSubcommand: () => sub, getString: (key: string) => given[key] ?? null, getInteger: (key: string) => given[key] ?? null } }, who);
  const send = (customId: string, message: string, picked: string, who?: string, date = '') =>
    start('form', { customId, fields: { getTextInputValue: (id: string) => ({ message, date })[id], getSelectedUsers: () => (picked ? new Collection([[picked, members[picked].user]]) : null) } }, who);
  return {
    guild, members, store, start, sent: channel.sent,
    /** by: the id of a member, or any name. */
    add: (message?: string, by?: string, date?: string) => command('quote', 'add', { message, source: by && by in members ? `<@${by}>` : by, date }),
    suggest: (typed: string) => start('autocomplete', { commandName: 'quote', options: { getFocused: () => typed } }),
    send: (message: string, picked = '', date = '', id = 'quotes:add::') => send(id, message, picked, undefined, date),
    show: (number?: number) => command('quote', 'view', { number }),
    random: () => command('quote', 'random', {}),
    edit: (number?: number, who?: string) => command('quote', 'edit', { number }, who),
    save: (number: number, message: string, picked = '', who = ADMIN, date = '') => send(`quotes:edit:${number}`, message, picked, who, date),
    drop: (number?: number, who?: string) => command('quote', 'delete', { number }, who),
    press: (customId: string, value?: string, who = ADMIN) => start('press', { customId, ...(value && { values: [value] }) }, who),
    pick: (targetMessage: any) => start('menu', { commandName: 'Quote', targetMessage: { content: 'Hello', author: members[ADMIN].user, createdTimestamp: SENT, ...targetMessage } }),
    last: () => readLog(store, '1', {}).entries[0] as any,
  };
}
/** What a form starts with: the text, the source, and the date. Someone who can't be picked is named under the picker. */
const filled = (form: any) => {
  const [text, source, date] = form.components;
  assert.equal(source.component.required, !source.description, 'someone has to be picked, unless there is a name');
  return [text.component.value ?? null, source.component.default_values?.[0].id ?? source.description ?? null, date.component.value ?? null];
};
/** The text without its date, the footer, and whether there is a picture. */
const shown = (m: any) => {
  const { description, footer, thumbnail } = m.embeds[0].toJSON();
  return [description.replace(/, <t:-?\d+:D>$/, ''), footer.text, !!thumbnail];
};
/** The ids of the buttons under a message that can be pressed. */
const buttons = (m: any) => m.components.flatMap((row: any) => row.toJSON().components).filter((c: any) => c.type === 2 && !c.disabled).map((c: any) => c.custom_id);
const options = (m: any) => JSON.parse(JSON.stringify(m.components[0])).components[0].options;
/** The date, in milliseconds. */
const dated = (m: any) => Number(/<t:(-?\d+):D>$/.exec(m.embeds[0].toJSON().description)![1]) * 1000;

test('quotes are added for a member or for any name, and get a number', async () => {
  const t = setup();
  const answer = await t.add('I will be right back', ADMIN);
  assert.deepEqual(shown(answer), ['"I will be right back"\n— <@101>', 'Quote 1 | Quoted by: user102', true]);
  assert.deepEqual(answer.allowedMentions, { parse: [] }, 'nobody is notified');
  assert.partialDeepStrictEqual(t.last(), { title: 'Quote Added', userId: MEMBER, text: 'I will be right back', channel: 'channel22' });
  assert.deepEqual(shown(await t.add('"Be yourself {user}"', '@Oscar')), ['"Be yourself {user}"\n— Oscar', 'Quote 2 | Quoted by: user102', false], 'quotation marks are not doubled, and variables in a quote stay text');
  assert.equal(shown(await t.add('Ask <@101> in <#21>', 'Oscar'))[0], '"Ask @user101 in #channel21"\n— Oscar', 'names outlive their codes');
  assert.match((await t.add('  ', 'Oscar')).content, /The quote is empty/);
  assert.match((await t.show(4)).content, /There is no quote 4/, 'that one was not kept');
});

test('a source is a member who was suggested or tagged, or any name', async () => {
  const t = setup();
  const said = async (source: string) => shown(await t.add('Hi', source))[0];
  assert.equal(await said('<@101>'), '"Hi"\n— <@101>');
  for (const name of ['user101', '@User101', '101_account']) assert.equal(await said(name), '"Hi"\n— <@101>', `${name} is a whole name`);
  assert.equal(await said('user1'), '"Hi"\n— user1', 'a part of one could be anyone');
  assert.match((await t.add('Hi', '<@555>')).content, /isn't a member of the server\. Enter their name instead/);
  t.members[MEMBER].displayName = 'user101';
  assert.equal(await said('user101'), '"Hi"\n— user101', 'with two of the same name, it takes a pick');
  t.members[MEMBER].displayName = 'user102';

  const pick = (id: string) => ({ name: `user${id} (${id}_account)`, value: `<@${id}>` });
  assert.deepEqual(await t.suggest('@user10'), [pick('100'), pick('101'), pick('102'), { name: 'user10', value: 'user10' }]);
  assert.deepEqual(await t.suggest('User101'), [pick('101')]);
  assert.deepEqual(await t.suggest('<@102>'), [pick('102')], 'tagged by Discord');
  assert.deepEqual(await t.suggest('Oscar'), [{ name: 'Oscar', value: 'Oscar' }]);
  assert.deepEqual(await t.suggest(''), [pick('101')], 'a few to start with');
});

test('a form asks for whatever is missing', async () => {
  const t = setup();
  const form = await t.add();
  assert.deepEqual(form.components.map((c: any) => c.label), ['Quote', 'Source', 'Date']);
  assert.deepEqual(filled(form), [null, null, null]);
  assert.deepEqual(filled(await t.add('Hello')), ['Hello', null, null]);
  assert.deepEqual(filled(await t.add(undefined, ADMIN)), [null, ADMIN, null]);
  assert.equal(shown(await t.send('Hello', ADMIN, '', form.custom_id))[0], '"Hello"\n— <@101>');

  const named = await t.add(undefined, 'Oscar: The Great', 'May 4, 2020');
  assert.deepEqual(filled(named), [null, 'Leave empty for Oscar: The Great.', 'May 4, 2020']);
  assert.equal(shown(await t.send('Hello', '', '', named.custom_id))[0], '"Hello"\n— Oscar: The Great');
  assert.equal(shown(await t.send('Hello', ADMIN, '', named.custom_id))[0], '"Hello"\n— <@101>', 'a member comes before the name');

  assert.match((await t.send('A long story')).content, /^Select the member who said it, or enter a name\.\n\nYou wrote:\n>>> A long story$/);
  const strict = setup({ allowedRoles: ['11'] });
  for (const answer of [await strict.add(), await strict.send('Hello', ADMIN)]) assert.match(answer.content, /Your roles don't let you add quotes/);
});

test('the menu of a message opens the form with everything in it', async () => {
  const t = setup();
  const form = await t.pick({ content: 'Ask <@101>' });
  assert.deepEqual([form.custom_id, filled(form)], [`quotes:add:${SENT}:`, ['Ask @user101', ADMIN, dayOf(SENT)]]);
  assert.match((await t.show()).content, /Add the first one with `\/quote add`/, 'nothing is added before it is sent');
  const added = await t.send('Ask @user101', ADMIN, dayOf(SENT), form.custom_id);
  assert.deepEqual([...shown(added), dated(added)], ['"Ask @user101"\n— <@101>', 'Quote 1 | Quoted by: user102', true, SENT], 'to the second, as long as nobody changes the day');
  assert.equal(dated(await t.send('Hello', ADMIN, '2026-03-01', form.custom_id)), Date.UTC(2026, 2, 1, 12));

  const news = await t.pick({ author: { id: '9', displayName: 'N'.repeat(69) + '🎉🎉' } });
  assert.ok(news.custom_id.length <= 100);
  assert.match(filled(news)[1], /^Leave empty for N{69}/, 'a webhook or someone who left has only a name');
  assert.match(shown(await t.send('Hello', '', dayOf(SENT), news.custom_id))[0] as string, /— N{69}/);
  assert.match((await t.pick({ content: '' })).content, /has no text/);
  assert.match(filled(await t.pick({ content: 'x'.repeat(4000) }))[0], /^x{1499}…$/);
  assert.match((await setup({ allowedRoles: ['11'] }).pick({})).content, /Your roles don't let you add quotes/);
  assert.match((await setup({}, false).pick({})).content, /isn't installed/);
});

test('a date can be typed in many ways, and none means now', async () => {
  const t = setup();
  const now = dated(await t.add('Hello', 'Oscar'));
  assert.ok(Math.abs(now - Date.now()) < 5000);
  for (const date of ['2020-05-04', 'May 4, 2020', '4 May 2020', '5/4/2020', ' 2020-05-04 ']) assert.equal(dated(await t.add('Hello', 'Oscar', date)), Date.UTC(2020, 4, 4, 12), date);
  assert.equal(dated(await t.add('Hello', 'Oscar', 'March 15, 1865')), Date.UTC(1865, 2, 15, 12));
  for (const date of ['yesterday', 'May 4', '2020', 'Feb 31, 2020', '31/12/2020', '2199-01-01']) assert.match((await t.send('Hello', ADMIN, date)).content, /^Enter a date such as.+You wrote:\n>>> Hello$/s, date);

  staffIs(t.store, ['12']);
  assert.equal(filled(await t.edit(2, ADMIN))[2], dayOf(Date.UTC(2020, 4, 4, 12)));
  assert.equal(dated(await t.save(1, 'Hello', '', ADMIN, dayOf(now))), now, 'an edit that leaves the day alone leaves the time alone');
  assert.equal(dated(await t.save(1, 'Hello', '', ADMIN, '2019-01-02')), Date.UTC(2019, 0, 2, 12));
});

test('days are those of the server', async () => {
  const t = setup();
  zoneIs(t.store, 'America/New_York');
  // Eight in the evening there.
  const evening = Date.UTC(2026, 2, 6, 1);
  const form = await t.pick({ createdTimestamp: evening });
  assert.equal(filled(form)[2], '2026-03-05');
  assert.equal(dated(await t.send('Hello', ADMIN, '2026-03-05', form.custom_id)), evening);
  assert.equal(dated(await t.send('Hello', ADMIN, '2026-03-04', form.custom_id)), Date.UTC(2026, 2, 4, 17), 'noon there');
  zoneIs(t.store, 'Pacific/Auckland');
  await t.add('Hello', 'Oscar', '2020-05-04');
  assert.equal(filled(await t.edit(3, ADMIN))[2], '2020-05-04');
  const [day] = new Date(Date.now()).toLocaleString('sv', { timeZone: 'Pacific/Auckland' }).split(' ');
  assert.ok((await t.add('Hello', 'Oscar', day)).embeds, 'today is never in the future');
});

test('a message from before there were dates gets one, unless it was changed', () => {
  const store = openStore();
  const text = (postText: string) => (store.save('1', { id: 'quotes' }, { enabled: true, settings: { postText } }), store.get('1', feature('quotes')).settings.postText);
  assert.equal(text('"{quote}"\n— {author}'), '"{quote}"\n— {author}, {date}');
  assert.equal(text('{quote}!'), '{quote}!');
});

test('/quote view shows one by its number, and /quote random any', async () => {
  const t = setup();
  assert.match((await t.show()).content, /Add the first one with `\/quote add`/);
  await t.add('One', 'Oscar');
  await t.add('Two', ADMIN);
  assert.equal(shown(await t.show(1))[0], '"One"\n— Oscar');
  const seen = new Set<unknown>();
  for (let i = 0; i < 60; i++) seen.add(shown(await t.random())[0]);
  assert.equal(seen.size, 2);
  delete t.members[ADMIN];
  t.guild.members.cache.clear();
  assert.deepEqual(shown(await t.show(2)), ['"Two"\n— <@101>', 'Quote 2 | Quoted by: user102', false], 'also of someone who left');
  t.members[MEMBER].permissions = new PermissionsBitField(PermissionFlagsBits.Administrator);
  assert.deepEqual(filled(await t.edit(2)).slice(0, 2), ['Two', 'Leave empty for user101.']);
  assert.equal(shown(await t.save(2, 'Too', '', MEMBER))[0], '"Too"\n— <@101>', 'and it stays theirs');
});

test('anyone can go through the quotes, past the deleted ones', async () => {
  const t = setup();
  for (const text of ['One', 'Two', 'Three', 'Four']) await t.add(text, 'Oscar');
  const drop = (number: number) => t.press(`quotes:drop:${number}`);
  const at = (m: any) => [shown(m)[0].split('"')[1], buttons(m).filter(Boolean)];
  await drop(1);
  await drop(3);
  const first = await t.show();
  assert.deepEqual(at(first), ['Two', ['quotes:next:3']]);
  const next = await t.press('quotes:next:3', undefined, MEMBER);
  assert.deepEqual([next.isUpdate, ...at(next)], [true, 'Four', ['quotes:previous:3']]);
  assert.deepEqual(at(await t.press('quotes:previous:3', undefined, MEMBER)), ['Two', ['quotes:next:3']]);
  await drop(4);
  assert.deepEqual(at(await t.press('quotes:next:3', undefined, MEMBER)), ['Two', []], 'nothing is left on that side');
  await drop(2);
  for (const answer of [await t.press('quotes:next:3'), await t.show(), await t.random()]) assert.match(answer.content, /Add the first one/);
});

test('only staff edit and delete, and its number goes to the next quote', async () => {
  const t = setup();
  staffIs(t.store, ['12']);
  await t.add('Helo', 'Oscar');
  const tries = [t.edit(1), t.edit(), t.save(1, 'x', '', MEMBER), t.drop(1), t.drop(), t.press('quotes:page:edit:0', undefined, MEMBER), t.press('quotes:pick:edit', '1', MEMBER), t.press('quotes:drop:1', undefined, MEMBER)];
  for (const answer of await Promise.all(tries)) assert.match(answer.content, /Only administrators/);
  t.members[MEMBER].roles.cache.set('12', {});
  assert.deepEqual(filled(await t.edit(1)).slice(0, 2), ['Helo', 'Leave empty for Oscar.'], 'staff by role is enough, and the form is filled in');

  assert.equal(shown(await t.save(1, 'Hello'))[0], '"Hello"\n— Oscar');
  assert.partialDeepStrictEqual(t.last(), { title: 'Quote Edited', userId: ADMIN, text: 'Before:\nHelo\n\nAfter:\nHello' });
  assert.equal(shown(await t.save(1, 'Hello', ADMIN))[0], '"Hello"\n— <@101>');
  assert.deepEqual(filled(await t.edit(1)).slice(0, 2), ['Hello', ADMIN], 'the member is picked already');

  await t.add('Second', 'Oscar');
  const question = await t.drop(2);
  assert.deepEqual([question.embeds[0].data.title, question.embeds[1].data.description.split(',')[0], buttons(question)], ['Delete Quote 2?', '"Second"\n— Oscar', ['quotes:drop:2', 'quotes:page:delete:0']]);
  assert.ok((await t.show(2)).embeds, 'nothing is gone before it is confirmed');
  assert.match((await t.press('quotes:drop:2')).content, /Quote 2 was deleted/);
  assert.partialDeepStrictEqual(t.last(), { title: 'Quote Deleted', text: 'Second' });
  for (const answer of [await t.show(2), await t.edit(2), await t.save(2, 'x'), await t.drop(2), await t.press('quotes:drop:2'), await t.press('quotes:pick:edit', '2')]) assert.match(answer.content, /There is no quote 2/);
  assert.equal(shown(await t.add('Third', 'Oscar'))[1], 'Quote 2 | Quoted by: user102');
});

test('new quotes fill the gaps first, and the list still starts with the newest', async () => {
  const t = setup();
  for (const text of ['One', 'Two', 'Three']) await t.add(text, 'Oscar');
  t.store.db.prepare("INSERT INTO quote VALUES ('2', 1, 'Elsewhere', NULL, 'x', '1', 'x', 1)").run();
  for (const number of [1, 2]) await t.press(`quotes:drop:${number}`);
  for (const text of ['Four', 'Five', 'Six']) await t.add(text, 'Oscar');
  assert.deepEqual(quotes(t.store).find('1', '', 0).quotes.map((q) => [q.number, q.text]), [[4, 'Six'], [2, 'Five'], [1, 'Four'], [3, 'Three']]);
});

test('without a number, staff pick a quote from a list', async () => {
  const t = setup();
  const [member] = [t.members[MEMBER]];
  member.permissions = t.members[ADMIN].permissions;
  assert.match((await t.edit()).content, /no quotes to change/);
  for (let i = 1; i <= 27; i++) await t.add(i === 27 ? `Long\n${'x'.repeat(200)}` : `Text ${i}`, 'Oscar', '2020-05-04');

  const first = await t.edit();
  assert.deepEqual([first.content, first.flags, options(first).length, buttons(first)], ['Select a quote to edit.', 64, 25, ['quotes:page:edit:1']]);
  assert.deepEqual(options(first)[1], { value: '26', label: '26. Text 26', description: 'Oscar, 2020-05-04' });
  assert.match(options(first)[0].label, /^27\. Long x{91}$/);
  const second = await t.press('quotes:page:edit:1');
  assert.deepEqual([second.isUpdate, options(second).map((o: any) => o.value), buttons(second)], [true, ['2', '1'], ['quotes:page:edit:0']]);

  assert.deepEqual(filled(await t.press('quotes:pick:edit', '2')), ['Text 2', 'Leave empty for Oscar.', '2020-05-04']);
  const edited = await t.start('form', { customId: 'quotes:edit:2', isFromMessage: () => true, fields: { getTextInputValue: (id: string) => ({ message: 'Better', date: '2020-05-04' })[id], getSelectedUsers: () => null } }, ADMIN);
  assert.deepEqual([edited.isUpdate, edited.content.split('\n')[0], edited.components, shown(edited)[0]], [true, 'Quote 2 now looks like this.', undefined, '"Better"\n— Oscar'], 'it takes the place of the list');

  const question = await t.press('quotes:pick:delete', '2');
  assert.deepEqual([question.isUpdate, question.embeds[0].data.title], [true, 'Delete Quote 2?']);
  assert.equal((await t.press('quotes:page:delete:0')).content, 'Select a quote to delete.', 'Cancel goes back');
  await t.press('quotes:drop:2');
  await t.press('quotes:drop:1');
  assert.deepEqual([options(await t.press('quotes:page:delete:1')).length, buttons(await t.drop())], [25, []], 'a page that is gone shows the last one');

  t.store.save('1', feature('quotes'), { enabled: true, settings: { ...t.store.get('1', feature('quotes')).settings, postType: 'plain' } });
  assert.match((await t.drop(5)).content, /^"Text 5"[^]*This can't be undone/, 'also when quotes are plain messages');
});

test('new quotes can have a channel of their own', async () => {
  const t = setup({ channel: '21' });
  assert.deepEqual(await t.add('Hello', 'Oscar'), { content: '[View quote 1](https://discord.com/q)' });
  assert.equal(shown(t.sent[0])[0], '"Hello"\n— Oscar');
  assert.ok((await t.show(1)).embeds, 'reading one answers right there');
  t.guild.channels.cache.get('21').send = async () => Promise.reject(new Error('Missing Access'));
  assert.match((await t.add('Hello', 'Oscar')).content, /Quote 2 was added, but/);
  t.guild.channels.cache.delete('21');
  assert.match((await t.add('Hello', 'Oscar')).content, /was deleted/);
});

test('not everyone may add quotes, and Auto Mod has a say', async () => {
  assert.match((await setup({ allowedRoles: ['11'] }).add('Hello', 'Oscar')).content, /Your roles don't let you add quotes/);
  const t = setup({ allowedRoles: ['11'], ignoredRoles: ['12'] });
  t.members[MEMBER].roles.cache.set('11', {});
  assert.ok((await t.add('Hello', 'Oscar')).embeds);
  t.members[MEMBER].roles.cache.set('12', {});
  assert.match((await t.pick({})).content, /Your roles don't let you add quotes/);
  assert.ok((await t.show()).embeds, 'everyone can read them');

  const strict = setup();
  const rule = { ...Object.fromEntries(Object.entries((feature('automod').settings as any).rules.fields).map(([key, f]: any) => [key, f.default ?? []])), id: 'a', name: 'No Invites', kind: 'invites' };
  strict.store.save('1', feature('automod'), { enabled: true, settings: { ...defaults('automod'), rules: [rule] } });
  const refused = await strict.add('join discord.gg/abc', 'Oscar');
  assert.ok(refused.content && !refused.embeds, 'the bot is no way around the rules');
  assert.match((await strict.show()).content, /Add the first one with `\/quote add`/);
});

test('the commands are only there while the module is on', async () => {
  const t = setup();
  const sets: any[] = [];
  t.guild.commands.set = async (list: any[]) => sets.push(list.filter((c) => /quote/i.test(c.name)).map((c) => [c.name, c.type]));
  await syncCommands(t.guild, t.store);
  await syncCommands(t.guild, setup({}, false).store);
  const { ChatInput, Message } = ApplicationCommandType;
  assert.deepEqual(sets, [[['quote', ChatInput], ['Quote', Message]], []]);
});

test('every member of the server can read the quotes on the website, and nobody else', async () => {
  const { store, members, logIn, call, base, realFetch } = await website();
  const member = await logIn(MEMBER);
  const get = async (path: string, who = member) => { const r = await call(who, 'GET', path); return [r.status, (await r.json()) as any]; };
  assert.equal((await get('page/1/quotes'))[0], 404, 'off');
  assert.deepEqual((await get('me'))[1].lists, []);
  store.save('1', feature('quotes'), { enabled: true, settings: defaults('quotes') });
  for (let i = 1; i <= 35; i++) store.db.prepare("INSERT INTO quote VALUES ('1', ?, ?, NULL, ?, '102', 'user102', ?)").run(i, i === 7 ? 'A 100% rare one' : `Text ${i}`, i === 9 ? 'Oscar' : 'Robin', i);
  store.db.prepare("INSERT INTO quote VALUES ('2', 1, 'Elsewhere', NULL, 'x', '1', 'x', 1)").run();

  assert.deepEqual((await get('me'))[1].lists, [{ server: 'Test Server', module: 'quotes', name: 'Quotes', path: 'page/1/quotes' }]);
  assert.equal((await get('servers/1'))[0], 404, 'the dashboard stays closed');
  const [status, first] = await get('page/1/quotes');
  assert.deepEqual([status, first.total, first.canAdd, first.canManage, first.entries.length, first.entries[0]], [200, 35, true, false, 30, { number: 35, text: 'Text 35', source: 'Robin', by: 'user102', day: '1970-01-01' }]);
  const numbers = async (query: string) => (await get(`page/1/quotes?${query}`))[1].entries.map((e: any) => e.number);
  assert.deepEqual([await numbers('skip=30'), await numbers('q=100%25'), await numbers('q=oscar')], [[5, 4, 3, 2, 1], [7], [9]]);

  assert.equal((await realFetch(`${base}/api/page/1/quotes`)).status, 401);
  for (const path of ['page/2/quotes', 'page/1/roll', 'page/1', 'page', 'page/1/quotes/7']) assert.equal((await get(path))[0], 404, path);
  delete members[MEMBER];
  assert.equal((await get('page/1/quotes'))[0], 404, 'not after leaving the server');
  const start = await realFetch(`${base}/login?to=page/1/quotes`, { redirect: 'manual' });
  assert.match(start.headers.getSetCookie()[0], /\.page\/1\/quotes/);
  for (const to of ['//evil.com', 'page/1/quotes/../..', 'page/1/x?y']) assert.doesNotMatch((await realFetch(`${base}/login?to=${encodeURIComponent(to)}`, { redirect: 'manual' })).headers.getSetCookie()[0], /evil|page/);
});

test('quotes can be added on the website like in Discord, and administrators edit and delete them', async () => {
  const { store, guild, members, logIn, call } = await website();
  const settings = { ...(defaults('quotes') as any), channel: '21' };
  const set = (more: any) => store.save('1', feature('quotes'), { enabled: true, settings: { ...settings, ...more } });
  set({});
  guild.members.cache = new Map();
  guild.members.search = async ({ query }: any) => new Map(Object.entries(members).filter(([, m]: any) => m.user.username.startsWith(query)));
  const [admin, member] = [await logIn('100'), await logIn(MEMBER)];
  const ask = async (who: string, method: string, path = '', body?: any) => { const r = await call(who, method, `page/1/quotes${path}`, body); return [r.status, (await r.json()) as any]; };
  const sent: any[] = [];
  guild.channels.cache.get('21').send = async (m: any) => (sent.push(m), { url: 'x' });

  assert.deepEqual((await ask(member, 'POST', '', { text: ' Hello there ', source: 'name101', date: '2026-01-05' })), [200, { server: { id: '1', name: 'Test Server', icon: null }, name: 'Quotes', number: 1, problem: null }]);
  assert.equal(sent.length, 1);
  assert.partialDeepStrictEqual(store.db.prepare('SELECT * FROM quote').get(), { text: 'Hello there', author_id: '101', by_id: MEMBER });
  assert.deepEqual((await ask(member, 'GET', '/sources?q=name10'))[1].sources.length, 3);
  for (const bad of [{ text: ' ' }, { source: '' }, { date: '2999-01-01' }, { text: 'x'.repeat(1501) }, { text: { a: 1 } }]) assert.equal((await ask(member, 'POST', '', { text: 'Hi', source: 'Oscar', date: '', ...bad }))[0], 400, JSON.stringify(bad).slice(0, 40));

  assert.equal((await ask(member, 'PUT', '/1', { text: 'Changed', source: '', date: '' }))[0], 400);
  assert.equal((await ask(member, 'DELETE', '/1'))[0], 400);
  assert.equal((await ask(admin, 'PUT', '/1', { text: 'Changed', source: '', date: '2026-01-05' }))[0], 200);
  assert.partialDeepStrictEqual((await ask(admin, 'GET'))[1], { canManage: true, entries: [{ text: 'Changed', source: 'user101', day: '2026-01-05' }] });

  // Without a channel it is only kept, and a channel that refuses it loses nothing.
  set({ channel: null });
  assert.equal((await ask(member, 'POST', '', { text: 'Two', source: 'Oscar', date: '' }))[1].problem, null);
  set({});
  guild.channels.cache.get('21').send = async () => Promise.reject(new Error('no'));
  assert.match((await ask(member, 'POST', '', { text: 'Three', source: 'Oscar', date: '' }))[1].problem, /couldn't be posted in #channel21/);
  set({ allowedRoles: ['12'] });
  assert.equal((await ask(member, 'POST', '', { text: 'Four', source: 'Oscar', date: '' }))[0], 400);
  assert.equal((await ask(member, 'GET', '/sources?q=n'))[0], 404);
  assert.equal((await ask(admin, 'DELETE', '/1'))[0], 200);
  assert.deepEqual((await ask(admin, 'GET'))[1].entries.map((e: any) => e.number), [3, 2]);
  assert.equal((await ask(member, 'POST', '/delete', { ids: [2] }))[0], 400);
  assert.partialDeepStrictEqual(await ask(admin, 'POST', '/delete', { ids: [2, 3, 9] }), [200, { deleted: 2 }]);
  assert.deepEqual((await ask(admin, 'GET'))[1].entries, []);
});
