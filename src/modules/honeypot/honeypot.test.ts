import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { cases } from '../../core/cases.ts';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, logTo, openStore, plain } from '../../../test/fake.ts';
import { pots } from './channel.ts';

const module = feature('honeypot');
const { Administrator, ManageChannels, SendMessages, CreatePublicThreads } = PermissionFlagsBits;
let servers = 0;

async function setup(more: any = {}) {
  const { guild, members } = fakeServer();
  // Its own id, because whoever was caught is remembered for a moment.
  guild.id = `90${++servers}`;
  guild.client = { user: { id: '999' }, guilds: { cache: new Collection([[guild.id, guild]]) } };
  guild.members.cache = new Map(Object.entries(members));
  const store = openStore();
  logTo(store, '21', guild.id);
  const did: any[] = [];
  let next = 700;
  for (const channel of guild.channels.cache.values()) channel.messages = { cache: new Collection() };
  const textChannel = (id: string, about: any = {}) => {
    const made: any = {
      id, guild, parentId: null, ...about, isDMBased: () => false, isTextBased: () => true, isThread: () => false, isSendable: () => true, sent: [] as any[], edits: [] as any[],
      messages: { cache: new Collection(), fetch: async () => made.gone ? Promise.reject({ code: 10008 }) : made.post },
      async send(m: any) {
        made.sent.push(m);
        made.gone = false;
        const reactions = new Map<string, any>();
        made.post = {
          id: `m${made.sent.length}`, client: guild.client, reactions: { cache: reactions }, edit: async (changes: any) => (made.edits.push(changes), made.post),
          react: async (emoji: string) => reactions.set(emoji, { me: true, count: 1, emoji: { id: null, name: emoji }, users: { remove: async () => reactions.delete(emoji) } }),
        };
        return made.post;
      },
      async bulkDelete(ids: string[]) { did.push(['erase', id, ...ids]); },
      async edit(changes: any) { did.push(['edit', changes.name]); Object.assign(made, changes); },
      async delete() { did.push(['delete']); guild.channels.cache.delete(id); },
    };
    guild.channels.cache.set(id, made);
    return made;
  };
  guild.channels.create = async ({ name, ...about }: any) => (did.push(['create', name]), textChannel(String(next++), { ...about, name: name.toLowerCase().replaceAll(' ', '-') }));
  for (const m of Object.values<any>(members)) {
    Object.assign(m, {
      kickable: true, bannable: true, send: async (x: any) => void did.push(['dm', plain(x).content]), kick: async () => void did.push(['kick']), ban: async (x: any) => void did.push(['ban', x.deleteMessageSeconds]),
    });
  }
  const save = async (changes: any, enabled = true) => {
    const settings: any = withDefaults(module.settings, { ...(store.get(guild.id, module).settings as any), ...changes });
    store.save(guild.id, module, { enabled, settings });
    return module.saved!({ settings, store, enabled } as any, guild, {} as any);
  };
  const context = () => ({ settings: store.get(guild.id, module).settings, store }) as any;
  const said = await save(more);
  const pot = () => guild.channels.cache.get(pots(store).get(guild.id)?.channel_id);
  let count = 0;
  const post = (who = '102', extra: any = {}) =>
    module.events!.messageCreate!(context(), { id: String(BigInt(Date.now() - 1_420_070_400_000) << 22n | BigInt(++count)), guild, channelId: pot().id, author: { id: who, bot: false }, member: members[who], content: 'free nitro', attachments: new Collection(), ...extra } as any);
  const react = (who = '102') =>
    module.events!.messageReactionAdd!(context(), { message: { guild, channelId: pot().id }, users: { remove: async (id: string) => void did.push(['unreact', id]) } } as any, { id: who } as any, {} as any);
  const lines = () => guild.channels.cache.get('21').sent.map((m: any) => `${m.embeds[0].data.title}: ${m.embeds[0].data.fields.at(-1).value}`);
  const took = () => did.splice(0).filter(([what]) => what !== 'erase').map(([what]) => what);
  return { guild, members, store, did, took, said, save, pot, post, react, lines, textChannel, tick: () => module.tick!(guild.client, store), records: () => cases(store).of(guild.id, '102', 9).map((c) => [c.kind, c.by_name, c.reason]) };
}

test('posting and reacting each have their own punishment', async () => {
  const t = await setup({ onPost: 'ban', onReact: 'warn', purge: '86400' });
  t.did.length = 0;
  await t.react();
  assert.deepEqual(t.took(), ['unreact', 'dm']);
  await t.post();
  assert.deepEqual(t.did.map(([what]) => what).sort(), ['ban', 'dm', 'erase']);
  assert.deepEqual(t.did.find(([what]) => what === 'ban'), ['ban', 86400]);
  assert.match(t.did.find(([what]) => what === 'dm')[1], /^You were banned in Test Server .* in #do-not-post, /);
  assert.deepEqual(t.records(), [['ban', 'Honeypot', 'Posted in #do-not-post'], ['warn', 'Honeypot', 'Reacted in #do-not-post']]);
  assert.deepEqual(t.lines(), ['Someone Reacted: Warned, case 1', 'Someone Posted: Banned, case 2']);
});

test('a burst counts once, but every message is deleted', async () => {
  const t = await setup({ onPost: 'warn', dm: false });
  t.did.length = 0;
  for (let i = 0; i < 4; i++) await t.post();
  assert.equal(t.did.filter(([what]) => what === 'erase').length, 4);
  assert.equal(t.records().length, 1);
});

test('a kick also deletes what they posted elsewhere, and nobody else', async () => {
  const t = await setup({ onPost: 'kick', purge: '3600' });
  const other = t.textChannel('40');
  const now = Date.now();
  const say = (id: string, who: string, at: number) => other.messages.cache.set(id, { id, author: { id: who }, createdTimestamp: at });
  const [spam, old, theirs] = [0, 1, 2].map((i) => String((BigInt(now - 1_420_070_400_000) << 22n) + BigInt(i)));
  say(spam, '102', now - 60_000);
  say(old, '102', now - 2 * 3_600_000);
  say(theirs, '101', now - 60_000);
  await t.post();
  assert.deepEqual(t.did.filter(([what, id]) => what === 'erase' && id === '40'), [['erase', '40', spam]]);
  assert.match(t.lines().at(-1)!, /Kicked, case 1\nDeleted 1 recent message$/);
});

test('some are left alone, and a punishment that is not possible is not announced to them', async () => {
  const t = await setup({ ignoredRoles: ['12'], onReact: 'none' });
  t.did.length = 0;
  await t.post('102', { author: { id: '102', bot: true } });
  await t.post('102', { webhookId: '5' });
  await t.post('102', { channelId: '21' });
  await t.react();
  t.members[102].roles.cache.set('12', {});
  await t.post();
  assert.deepEqual(t.did, []);
  // Such as the owner.
  Object.assign(t.members[100], { kickable: false });
  await t.post('100');
  assert.deepEqual(t.took(), []);
  assert.match(t.lines().at(-1)!, /Couldn't kick/);
  // Someone who doesn't take private messages is punished all the same.
  Object.assign(t.members[101], { send: () => Promise.reject(new Error('Cannot send messages to this user')) });
  await t.post('101');
  assert.deepEqual(t.took(), ['kick']);
  assert.match(t.lines().at(-1)!, /Private message not delivered/);
});

test('the channel is open to everyone, and follows the settings', async () => {
  const t = await setup({ name: 'Do Not Post' });
  assert.equal(t.said, undefined);
  const first = t.pot();
  const [everyone] = first.permissionOverwrites;
  assert.ok(new PermissionsBitField(everyone.allow).has(SendMessages) && new PermissionsBitField(everyone.deny).has(CreatePublicThreads));
  assert.match(first.sent[0].embeds[0].data.description, /posts here is kicked, and anyone who reacts is warned/);
  await t.save({ onPost: 'ban', messageType: 'plain' });
  assert.deepEqual([first.edits[0].content, first.edits[0].embeds], ['This channel catches spam bots. Anyone who posts here is banned, and anyone who reacts is warned.', []]);
  // Discord calls it do-not-post, which is no reason to rename it.
  assert.deepEqual(t.did, [['create', 'Do Not Post']]);
  first.gone = true;
  await t.save({ name: 'trap' });
  assert.deepEqual([t.did.at(-1), first.sent.length], [['edit', 'trap'], 2], 'a deleted message is posted again');
  assert.match((await t.save({ onPost: 'none', onReact: 'none' }))!, /Saved, but no punishment is selected/);
  await t.save({}, false);
  assert.deepEqual([t.did.at(-1), t.pot()], [['delete'], undefined]);
});

test('the bot reacts first, with what was picked, unless reacting has no consequence', async () => {
  const t = await setup();
  const has = () => [...t.pot().post.reactions.cache.keys()];
  assert.deepEqual(has(), ['🍯']);
  await t.save({});
  await t.save({ reaction: '🎁' });
  assert.deepEqual(has(), ['🎁'], 'instead of the one before');
  await t.save({ onReact: 'none' });
  assert.deepEqual(has(), []);
  await t.save({ onReact: 'ban', reaction: '' });
  assert.deepEqual(has(), []);
  const { edits } = t.pot();
  const before = edits.length;
  await t.tick();
  assert.equal(edits.length, before, 'nothing to do while it is up to date');
  // A server the bot hasn't looked at since it started, as after an update.
  const { store, guild } = t;
  const [pot, state] = [pots(store).get(guild.id)!, store.get(guild.id, module)];
  guild.id += '0';
  pots(store).save(guild.id, pot);
  store.save(guild.id, module, state);
  await t.tick();
  await t.tick();
  assert.equal(edits.length, before + 1, 'brought up to date once');
});

test('deleting the channel in Discord turns it off, and a missing permission only delays it', async () => {
  const t = await setup();
  const channel = t.pot();
  t.guild.channels.cache.delete(channel.id);
  await t.tick();
  assert.equal(t.store.get(t.guild.id, module).enabled, false);
  assert.match(t.lines().at(-1)!, /Uninstalled/);
  t.did.length = 0;
  await t.tick();
  t.guild.members.me.permissions = new PermissionsBitField(PermissionsBitField.All & ~Administrator & ~ManageChannels);
  assert.match((await t.save({}))!, /Saved, but the bot is missing permissions: Manage Channels\./);
  await t.tick();
  assert.deepEqual(t.did, []);
  t.guild.members.me.permissions = new PermissionsBitField(PermissionsBitField.All);
  await t.tick();
  await t.tick();
  assert.deepEqual(t.did, [['create', 'do-not-post']]);
});
