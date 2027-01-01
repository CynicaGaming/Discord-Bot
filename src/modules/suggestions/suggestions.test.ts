import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, logTo, openStore, staffIs, plain } from '../../../test/fake.ts';
import { suggestions } from './data.ts';

const module = feature('suggestions');
const [ADMIN, HELPER, MEMBER] = ['100', '101', '102'];

async function setup(more: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  logTo(store, '22');
  staffIs(store, ['12']);
  const sentTo: any[] = [];
  guild.client = { users: { cache: new Map(), fetch: async (id: string) => ({ id, displayName: `user${id}`, send: async (m: any) => void sentTo.push(plain(m).content) }) } };
  // A helper is staff by role, not an administrator.
  members[HELPER].permissions = members[MEMBER].permissions;
  members[HELPER].roles.cache.set('12', {});
  for (const m of Object.values<any>(members)) m.displayAvatarURL = () => 'https://cdn.discordapp.com/a.png';
  const messages = new Map<string, any>();
  const threads: string[] = [];
  let next = 0;
  const channel = guild.channels.cache.get('21');
  channel.send = async (payload: any) => {
    const id = `m${++next}`;
    const message: any = {
      id, url: `https://discord.com/${id}`, ...payload, embeds: payload.embeds?.map((e: any) => e.toJSON?.() ?? e),
      async edit(changes: any) { Object.assign(message, changes, { embeds: changes.embeds.map((e: any) => e.toJSON?.() ?? e) }); return message; },
      async startThread({ name }: any) { threads.push(name); guild.channels.cache.set(id, { id, name, async delete() { guild.channels.cache.delete(id); } }); },
    };
    messages.set(id, message);
    return message;
  };
  const gone = () => Promise.reject({ code: 10008 });
  channel.messages = {
    fetch: async ({ message }: any) => messages.get(message) ?? gone(),
    edit: async (id: string, changes: any) => messages.get(id)?.edit(changes) ?? gone(),
    delete: async (id: string) => (messages.delete(id) ? undefined : gone()),
  };
  const save = async (changes: any, enabled = true) => {
    const settings: any = withDefaults(module.settings, { channel: '21', ...more, ...changes });
    store.save('1', module, { enabled, settings });
    return module.saved!({ settings, store, enabled } as any, guild, {} as any);
  };
  await save({});
  /** Uses a button, menu, form or the command. Returns what the person was told or shown. */
  const use = async (who: string, kind: 'Button' | 'StringSelectMenu' | 'ModalSubmit' | 'command', id = '', input: any = {}) => {
    const said: any[] = [];
    const say = async (m: any) => void said.push(plain(m));
    const [action, ...args] = id.split(':');
    const interaction: any = {
      guild, member: members[who], values: input, inCachedGuild: () => true, fields: { getTextInputValue: (key: string) => input[key] ?? '' },
      isButton: () => kind === 'Button', isStringSelectMenu: () => kind === 'StringSelectMenu', isModalSubmit: () => kind === 'ModalSubmit',
      deferReply: async () => {}, deferUpdate: async () => {}, reply: say, editReply: say, showModal: say, update: say,
    };
    const context: any = { settings: store.get('1', module).settings, store, guild };
    if (kind === 'command') await module.commands![0].run(interaction, context);
    else await module.component!(interaction, context, action, ...args);
    return said.at(-1);
  };
  const suggest = (who: string, title: string, details = '') => use(who, 'ModalSubmit', 'sent', { title, details });
  const labels = (message: any) => message.components.flatMap((r: any) => r.components.map((c: any) => c.data.label ?? c.data.custom_id));
  const lines = () => store.db.prepare("SELECT title FROM log_entry WHERE module_id = 'suggestions' ORDER BY id").all().map((l: any) => l.title);
  return { guild, members, store, data: suggestions(store), messages, threads, sentTo, save, use, suggest, labels, lines, all: () => [...messages.values()] };
}

test('a suggestion is posted with a thread, and the box stays below it', async () => {
  const t = await setup();
  assert.deepEqual(t.all().map((m) => m.embeds[0].title), ['Suggestion Box']);
  assert.equal((await t.use(MEMBER, 'command')).data.custom_id, 'suggestions:sent');
  assert.match((await t.suggest(MEMBER, ' Movie night ', 'On Fridays')).content, /https:\/\/discord\.com\/m2/);
  const [suggestion, box] = t.all();
  assert.deepEqual([suggestion.embeds[0].title, suggestion.embeds[0].description, suggestion.embeds[0].author.name, box.embeds[0].title, t.all().length], ['Movie night', 'On Fridays', 'user102', 'Suggestion Box', 2]);
  assert.deepEqual(t.labels(suggestion), ['0', '0', 'Manage']);
  assert.deepEqual(t.threads, ['Movie night']);
  await t.save({ boxTitle: 'Ideas' });
  assert.deepEqual([t.all().length, box.embeds[0].title], [2, 'Ideas'], 'a change edits the box');
  await t.save({}, false);
  assert.deepEqual(t.all().map((m) => m.embeds[0].title), ['Movie night'], 'turned off, only the box goes');
});

test('everyone has one vote, and can change it or take it back', async () => {
  const t = await setup({ ignoredRoles: ['11'] });
  await t.suggest(ADMIN, 'Idea');
  const press = async (who: string, way: string) => t.labels(await t.use(who, 'Button', `${way}:1`)).slice(0, 2);
  assert.deepEqual(await press(MEMBER, 'up'), ['1', '0']);
  assert.deepEqual(await press(HELPER, 'up'), ['2', '0']);
  assert.deepEqual(await press(MEMBER, 'down'), ['1', '1']);
  assert.deepEqual(await press(MEMBER, 'down'), ['1', '0']);
  t.members[MEMBER].roles.cache.set('11', {});
  await assert.rejects(press(MEMBER, 'up'), /Your roles don't let you vote/);
});

test('staff decide, with a reason, and the member hears about it', async () => {
  const t = await setup();
  await t.suggest(MEMBER, 'Idea', 'Good one');
  await t.use(ADMIN, 'Button', 'up:1');
  const panel = await t.use(HELPER, 'Button', 'manage:1');
  assert.match(panel.content, /By <@102>/);
  assert.equal(panel.components.length, 2);
  assert.equal((await t.use(HELPER, 'StringSelectMenu', 'status:1', ['approved'])).data.custom_id, 'suggestions:decided:1:approved');
  await t.use(HELPER, 'ModalSubmit', 'decided:1:approved', { reason: 'Love it' });
  const [suggestion] = t.all();
  assert.deepEqual(suggestion.embeds[0].fields, [{ name: 'Approved', value: 'By <@101>\nLove it' }]);
  assert.deepEqual([suggestion.embeds[0].description, t.labels(suggestion), suggestion.components[0].components.map((c: any) => !!c.data.disabled)], ['Good one', ['1', '0', 'Manage'], [true, true, false]]);
  assert.deepEqual(t.sentTo, ['Good news, <@102>: your suggestion "Idea" in Test Server was approved.\n**Reason:** Love it\n[View your suggestion](https://discord.com/m2)\n-# Sent from Test Server']);
  await assert.rejects(t.use(MEMBER, 'Button', 'up:1'), /already decided, so votes are closed/);
  await assert.rejects(t.use(MEMBER, 'Button', 'delete:1'), /Only administrators can change it now/);
  await t.use(HELPER, 'StringSelectMenu', 'status:1', ['open']);
  assert.deepEqual([t.all()[0].embeds[0].fields, t.sentTo.length], [[], 1]);
  assert.deepEqual(t.lines(), ['New Suggestion', 'Suggestion Approved', 'Suggestion Reopened']);
});

test('only staff decide, and only the author can take back their own', async () => {
  const t = await setup();
  await t.suggest(ADMIN, 'Not yours');
  for (const id of ['manage:1', 'delete:1']) await assert.rejects(t.use(MEMBER, 'Button', id), /Only the author and administrators/);
  await t.suggest(MEMBER, 'Mine');
  assert.equal((await t.use(MEMBER, 'Button', 'manage:2')).components.length, 1, 'nothing to decide with');
  await assert.rejects(t.use(MEMBER, 'ModalSubmit', 'decided:2:approved'), /Only administrators can/);
  await assert.rejects(t.use(MEMBER, 'StringSelectMenu', 'status:2', ['approved']), /Only administrators can/);
  await t.use(MEMBER, 'Button', 'delete:2');
  assert.deepEqual(t.all().map((m) => m.embeds[0].title), ['Not yours', 'Suggestion Box']);
  assert.ok(![...t.guild.channels.cache.values()].some((c: any) => c.name === 'Mine'), 'its thread goes too');
  await assert.rejects(t.use(MEMBER, 'Button', 'up:2'), /was deleted/);
  await assert.rejects(t.suggest(MEMBER, 'Again'), /You can submit another suggestion <t:/, 'deleting is no way around the wait');
  t.store.db.exec('UPDATE suggestion SET at = 0');
  await t.suggest(MEMBER, 'Later');
  assert.equal(t.data.get('1', 3)!.author_id, MEMBER, 'and the number is not used again');
});

test('each decision has a message of its own, which can be off', async () => {
  const t = await setup({ tellApproved: false, deniedMessage: '{username}, {title} ({number}) is a no.' });
  const decide = async (status: string) => {
    await t.use(ADMIN, 'ModalSubmit', `decided:1:${status}`);
    return t.sentTo.splice(0).map((m) => m.split('\n')[0]);
  };
  await t.suggest(MEMBER, 'Idea');
  assert.deepEqual([await decide('approved'), await decide('denied'), await decide('completed')], [[], ['user102, Idea (1) is a no.'], []]);
  assert.equal(t.lines().at(-2), 'Suggestion Rejected');
  const read = (settings: any) => (t.store.save('1', module, { enabled: true, settings }), t.store.get('1', module).settings);
  assert.deepEqual([read({ tell: false }), read({ tell: true })].map((s) => [s.tellApproved, s.tellDenied]), [[false, false], [true, true]], 'one switch used to be for both');
});

test('someone can only have so many open at once', async () => {
  const t = await setup({ maxOpen: 1, wait: 0 });
  const again = (title: string) => t.suggest(MEMBER, title);
  await again('One');
  await assert.rejects(again('Two'), /already have a suggestion open/);
  await t.use(ADMIN, 'ModalSubmit', 'decided:1:denied');
  await again('Two');
  await assert.rejects(again('Three'), /already have/);
  // A moderator deletes it by hand.
  await module.events!.messageDelete!({ settings: {}, store: t.store } as any, { id: t.data.get('1', 2)!.message_id } as any);
  await again('Three');
  const free = await setup({ wait: 0 });
  for (let i = 0; i < 5; i++) await free.suggest(MEMBER, `${i}`);
  assert.equal(free.threads.length, 5, '0 means no limit');
});

test('roles decide who can suggest, and names can be hidden', async () => {
  const t = await setup({ allowedRoles: ['13'], anonymous: true, threads: false });
  await assert.rejects(t.use(MEMBER, 'Button', 'new'), /Your roles don't let you submit suggestions/);
  t.members[MEMBER].roles.cache.set('13', {});
  await t.suggest(MEMBER, 'Secret');
  assert.deepEqual([t.all()[0].embeds[0].author, t.threads], [undefined, []]);
  assert.match((await t.use(HELPER, 'Button', 'manage:1')).content, /<@102>/);
});

test('Auto Mod has a say, although the bot is the one posting', async () => {
  const t = await setup();
  const automod = feature('automod');
  const rule = { enabled: true, kind: 'words', words: 'darn', remove: true };
  const rules = [{ ...rule, id: 'a', name: 'Elsewhere', channels: ['22'], words: 'nice' }, { ...rule, id: 'b', name: 'Files only', kind: 'files', words: '', not: true, channels: ['21'] }, { ...rule, id: 'c', name: 'Language' }];
  const settings: any = withDefaults(automod.settings, { rules } as any);
  t.store.save('1', automod, { enabled: true, settings });
  await assert.rejects(t.suggest(MEMBER, 'A darn idea', 'Really'), /Blocked by a server rule: Language\.\n\nYou wrote:\n>>> A darn idea\nReally/);
  await t.suggest(MEMBER, 'A nice idea');
  t.store.save('1', automod, { enabled: false, settings });
  await t.suggest(ADMIN, 'A darn idea');
  assert.equal(t.all().length, 3);
});
