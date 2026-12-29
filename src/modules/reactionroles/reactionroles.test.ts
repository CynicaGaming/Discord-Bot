import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import { handleInteraction } from '../../core/interactions.ts';
import { modules } from '../../core/modules.ts';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';
import { places } from './data.ts';
import { emojiKey, emojiOf } from '../../core/emoji.ts';

const fields = feature('reactionroles').settings;
const ID = '102';
const strip = (e: string) => e.replaceAll('\uFE0F', '');

function setup(post: any = {}, more: any = {}) {
  const { guild, members } = fakeServer();
  guild.emojis = { cache: new Collection([['7', { id: '7', name: 'pog', toString: () => '<:pog:7>' }]]) };
  guild.client = { user: { id: '999' } };
  guild.members.fetch = async ({ user }: any) => members[user];
  const member = members[ID];
  const roles = new Map<string, any>();
  member.roles = { cache: roles, add: async (ids: string[]) => ids.forEach((id) => roles.set(id, {})), remove: async (ids: string[]) => ids.forEach((id) => roles.delete(id)) };
  const store = openStore();
  const options = [{ id: 'a', emoji: '🎮', roles: ['11'], label: 'Gamer' }, { id: 'b', emoji: ':pog:', roles: ['12'] }, { id: 'c', emoji: '❤', roles: ['11', '12'] }];
  const settings: any = withDefaults(fields, { posts: [{ id: 'p', channel: '21', options, ...post }], ...more } as any);
  store.save('1', feature('reactionroles'), { enabled: true, settings });

  const removed: string[] = [];
  const reaction = (message: any, emoji: string): any => ({
    message, me: true, count: 1, remove: async () => void removed.push(`all ${emojiKey(emoji)}`), emoji: emoji.startsWith('<') ? { id: '7', name: 'pog' } : { id: null, name: strip(emoji) },
    users: { remove: async (who: string) => { removed.push(`${who} ${emojiKey(emoji)}`); if (who === '999') message.reactions.cache.delete(emojiKey(emoji)); } },
  });
  let count = 0;
  const messages = new Map<string, any>();
  function add(channelId: string, content: any) {
    const message: any = { id: `${900 + ++count}`, channelId, guild, content, client: guild.client, reactions: { cache: new Map() }, edits: 0 };
    message.fetch = async () => message;
    message.edit = async (c: any) => void ((message.content = c), message.edits++);
    message.delete = async () => messages.delete(message.id);
    message.react = async (e: string) => message.reactions.cache.set(emojiKey(e), reaction(message, e));
    messages.set(message.id, message);
    return message;
  }
  for (const channel of guild.channels.cache.values()) {
    channel.send = async (c: any) => add(channel.id, c);
    channel.messages = { fetch: async ({ message }: any) => messages.get(message) ?? Promise.reject(new Error('Unknown Message')) };
  }
  const save = () => feature('reactionroles').saved!({ settings, store, enabled: true } as any, guild);
  const only = () => [...messages.values()].at(-1);
  const event = (name: string) => (emoji: string) => run('reactionroles', name, settings, store, reaction(only(), emojiOf(guild, emoji)!), { id: ID });
  const said: any[] = [];
  const press = async (customId: string, values?: string[]) => {
    const i: any = {
      customId, guild, guildId: '1', member, values, deferred: false, replied: false,
      isMessageComponent: () => true, isModalSubmit: () => false, isButton: () => !values, isStringSelectMenu: () => !!values, inCachedGuild: () => true, isRepliable: () => true,
      deferReply: async () => {}, deferUpdate: async () => {}, reply: async (m: any) => void said.push(m), editReply: async (m: any) => void said.push(m),
    };
    await handleInteraction(i, modules, store);
    return said.at(-1);
  };
  return { guild, member, store, settings, post: settings.posts[0], messages, add, removed, save, only, react: event('messageReactionAdd'), unreact: event('messageReactionRemove'), press, has: () => [...roles.keys()].sort(), roles };
}

test('emoji can be pasted or named, in any form', () => {
  const { guild } = setup();
  assert.deepEqual([':pog:', '<:pog:7>', '🎮', '❤', '❤️', '👨‍👩‍👧', 'hi', ':nope:', '🎮🎮', '<:x:8>'].map((e) => emojiOf(guild, e)), ['<:pog:7>', '<:pog:7>', '🎮', '❤️', '❤️', '👨‍👩‍👧', null, null, null, null]);
});

test('every emoji the website offers can be saved', () => {
  const { guild } = setup();
  const groups: [string, [string, string, string, string[]?][]][] = JSON.parse(readFileSync(new URL('../../../web/emoji.json', import.meta.url), 'utf8'));
  const offered = groups.flatMap(([, list]) => list.flatMap(([value, , , tones = []]) => [value, ...tones]));
  assert.ok(offered.length > 3500);
  assert.deepEqual(offered.filter((e) => emojiOf(guild, e) !== e), []);
});

test('saving posts once, then edits, moves and cleans up', async () => {
  const t = setup();
  assert.equal(await t.save(), undefined);
  const first = t.only();
  assert.match(first.content.embeds[0].data.description, /Choose the roles you want\.\n\n🎮 \*\*Gamer\*\* <@&11>\n<:pog:7> <@&12>\n/);
  assert.deepEqual([...first.reactions.cache.keys()], ['🎮', '7', '❤']);

  t.post.options.splice(0, 1);
  await t.save();
  assert.deepEqual([t.messages.size, first.edits], [1, 1]);
  assert.deepEqual(t.removed, ['999 🎮'], "only the bot's own reaction goes");

  t.post.enabled = false;
  await t.save();
  assert.equal(t.messages.size, 1, 'turning it off keeps the message');
  t.post.enabled = true;
  t.post.channel = '22';
  await t.save();
  assert.equal(t.messages.size, 1);
  assert.equal(t.only().channelId, '22');
  t.settings.posts.length = 0;
  await t.save();
  assert.equal(t.messages.size, 0);
  assert.deepEqual(places(t.store).all('1'), []);
});

test('a failed reaction does not post the message twice', async () => {
  const t = setup({ name: 'Games' });
  t.guild.channels.cache.get('21').send = async (c: any) => Object.assign(t.add('21', c), { react: async () => Promise.reject(new Error('Missing Permissions')) });
  assert.match((await t.save())!, /Saved, but these messages failed: Games\. Check that the message exists, and that the bot c/);
  await t.save();
  assert.equal(t.messages.size, 1);
});

test("someone else's message gets reactions, and is never edited or deleted", async () => {
  const t = setup();
  const theirs = t.add('22', 'rules');
  Object.assign(t.post, { source: 'existing', style: 'buttons', link: `https://discord.com/channels/1/22/${theirs.id}` });
  assert.equal(await t.save(), undefined);
  assert.deepEqual([theirs.edits, theirs.reactions.cache.size, t.messages.size], [0, 3, 1]);
  await t.react('🎮');
  assert.deepEqual(t.has(), ['11']);
  t.settings.posts.length = 0;
  await t.save();
  assert.deepEqual([t.messages.size, theirs.reactions.cache.size], [1, 0]);
});

test('reacting gives, and taking it back removes', async () => {
  const t = setup();
  await t.save();
  await t.react('🎮');
  await t.react(':pog:');
  await t.react('🔥');
  const quick = setup();
  await quick.save();
  await Promise.all([quick.react('🎮'), quick.unreact('🎮'), quick.react(':pog:')]);
  assert.deepEqual(quick.has(), ['12'], 'quick clicks end up right');
  assert.deepEqual(t.has(), ['11', '12']);
  await t.unreact('🎮');
  assert.deepEqual(t.has(), ['12']);
  t.post.removable = false;
  await t.unreact(':pog:');
  assert.deepEqual(t.has(), ['12']);
});

test('without multiple roles, a new pick swaps the role and the reaction', async () => {
  const t = setup({ multiple: false });
  await t.save();
  await t.react('🎮');
  t.removed.length = 0;
  await t.react('❤');
  assert.deepEqual(t.has(), ['11', '12']);
  assert.deepEqual(t.removed, [`${ID} 🎮`]);
  // Discord reports the bot's cleaning up too. Both choices hold role 11, which must stay.
  await t.unreact('🎮');
  assert.deepEqual(t.has(), ['11', '12']);
});

test('reset reactions leaves only those of the bot, and a second click takes the role away', async () => {
  const t = setup({ reset: true });
  await t.save();
  await t.react('🎮');
  // What Discord reports about the bot taking the reaction back.
  await t.unreact('🎮');
  assert.deepEqual([t.has(), t.removed], [['11'], [`${ID} 🎮`]]);
  await t.react('🎮');
  await t.unreact('🎮');
  assert.deepEqual([t.has(), t.removed.length], [[], 2]);
  await t.react(':pog:');
  await t.unreact(':pog:');
  t.post.removable = false;
  await t.react(':pog:');
  await t.unreact(':pog:');
  assert.deepEqual(t.has(), ['12'], 'a role that should stay does');

  // Reactions from before go when it is saved.
  t.removed.length = 0;
  await t.save();
  assert.deepEqual(t.removed, []);
  t.only().reactions.cache.get('7').count = 3;
  await t.save();
  assert.deepEqual(t.removed, ['all 🎮', 'all 7', 'all ❤']);
  assert.deepEqual([...t.only().reactions.cache.keys()], ['🎮', '7', '❤']);
});

test('Only One at a Time turns into Allow Multiple Roles', () => {
  const store = openStore();
  store.save('1', feature('reactionroles'), { enabled: true, settings: { posts: [{ id: 'a', one: true }, { id: 'b', one: false }, { id: 'c', multiple: false }] } });
  assert.deepEqual((store.get('1', feature('reactionroles')).settings.posts as any[]).map((p) => [p.multiple, 'one' in p]), [[false, false], [true, false], [false, false]]);
});

test('descriptions are in the list and in the menu', async () => {
  const options = [{ id: 'a', emoji: '🎮', roles: ['11'], label: 'Gamer', description: 'For game nights' }, { id: 'b', emoji: '', roles: ['12'] }];
  const t = setup({ style: 'menu', options });
  await t.save();
  assert.match(t.only().content.embeds[0].data.description, /🎮 \*\*Gamer\*\* <@&11> - For game nights\n<@&12>$/);
  const [first, second] = (await t.press('reactionroles:open:p')).components[0].toJSON().components[0].options;
  assert.deepEqual([first.description, second.description], ['For game nights', undefined]);
});

test('permissions hold, and roles with power are never given', async () => {
  const t = setup({ options: [{ id: 'a', emoji: '🎮', roles: ['11', '13'] }] }, { allowedRoles: ['50'], ignoredRoles: ['51'] });
  await t.save();
  await t.react('🎮');
  assert.deepEqual([t.has(), t.removed], [[], [`${ID} 🎮`]]);
  t.roles.set('50', {});
  await t.react('🎮');
  assert.deepEqual(t.has(), ['11', '50']);
  t.roles.set('51', {});
  await t.unreact('🎮');
  assert.deepEqual(t.has(), ['11', '50', '51']);
});

test('buttons toggle', async () => {
  const t = setup({ style: 'buttons' });
  await t.save();
  const row = t.only().content.components[0].toJSON().components;
  assert.deepEqual(row.map((b: any) => [b.label, b.emoji?.name]), [['Gamer', '🎮'], ['role12', 'pog'], ['role11, role12', '❤️']]);
  assert.equal(t.only().reactions.cache.size, 0);
  assert.match((await t.press(row[0].custom_id)).content, /Added <@&11>/);
  assert.match((await t.press(row[0].custom_id)).content, /Removed <@&11>/);
  t.store.save('1', feature('reactionroles'), { enabled: true, settings: { posts: [{ ...t.post, enabled: false }] } });
  assert.match((await t.press(row[0].custom_id)).content, /turned off/);
});

test('the menu shows what a member has, and sets exactly what they pick', async () => {
  const t = setup({ style: 'menu' });
  t.roles.set('12', {});
  const shown = async (m: any) => m.components[0].toJSON().components[0].options.filter((o: any) => o.default).map((o: any) => o.value);
  assert.deepEqual(await shown(await t.press('reactionroles:open:p')), ['b']);
  const answer = await t.press('reactionroles:set:p', ['a']);
  assert.match(answer.content, /Added <@&11>. Removed <@&12>/);
  assert.deepEqual([t.has(), await shown(answer)], [['11'], ['a']]);
  await t.press('reactionroles:set:p', []);
  assert.deepEqual(t.has(), []);

  const stays = setup({ style: 'menu', removable: false });
  stays.roles.set('12', {});
  await stays.press('reactionroles:set:p', ['a']);
  assert.deepEqual(stays.has(), ['11', '12']);
});

test('the website explains what is wrong', async () => {
  const { logIn, call } = await website();
  const admin = await logIn('101');
  const error = async (post: any) =>
    ((await (await call(admin, 'PUT', 'servers/1/modules/reactionroles', { enabled: true, settings: withDefaults(fields, { posts: [{ channel: '21', ...post }] } as any) })).json()) as any).error;
  const game = { emoji: '🎮', roles: ['11'] };
  assert.match(await error({}), /Message 1: Add at least one role/);
  assert.match(await error({ options: [{ emoji: '🎮' }] }), /Message 1: Role 1: Select a role\./);
  assert.match(await error({ options: [{ roles: ['11'] }] }), /Message 1: Role 1: Select a reaction\./);
  assert.match(await error({ options: [{ emoji: 'wow', roles: ['11'] }] }), /Role 1: Reaction must be an emoji this server can use/);
  const long = Array.from({ length: 20 }, () => ({ roles: ['11'], description: 'x'.repeat(100) }));
  assert.match(await error({ source: 'plain', style: 'buttons', options: long }), /Message 1: This message is \d+ characters long with its list of roles, and Discord allows/);
  assert.match(await error({ options: [game, game] }), /already used/);
  assert.match(await error({ options: [{ emoji: '🎮', roles: ['13'] }] }), /Moderator Powers/);
  assert.match(await error({ source: 'existing', link: 'https://discord.com/channels/2/3/4', options: [game] }), /Enter a link to a message in this server/);
});
