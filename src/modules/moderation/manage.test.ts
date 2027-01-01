import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, Collection, PermissionsBitField, PermissionFlagsBits as P } from 'discord.js';
import { readLog } from '../../core/log.ts';
import { modules } from '../../core/modules.ts';
import { defaults, fakeServer, feature, handleInteraction, openStore } from '../../../test/fake.ts';
import { openDue } from './lock.ts';
import { pace, timeOf } from './purge.ts';

const [ADMIN, MEMBER, MOD] = ['101', '102', '103'];
const DAY = 86_400_000;
const idAt = (at: number, n = 0) => String((BigInt(Math.floor(at) - 1_420_070_400_000) << 22n) + BigInt(n));
pace.ms = 0;

/** Channels 21 and 23 hold messages. 22 is one that only administrators see. */
function setup() {
  const { guild, members } = fakeServer();
  const store = openStore();
  store.save('1', feature('moderation'), { enabled: true, settings: defaults('moderation') });
  members[MOD] = { ...members[MEMBER], id: MOD, permissions: new PermissionsBitField(P.ManageMessages | P.ManageChannels | P.ViewChannel), user: { ...members[MEMBER].user, id: MOD } };
  const rank: Record<string, number> = { 100: 1, 101: 40, 102: 5, 103: 10 };
  for (const [id, m] of Object.entries<any>(members)) m.roles = { cache: new Map(), highest: { position: rank[id], comparePositionTo: (o: any) => rank[id] - o.position } };
  for (const role of guild.roles.cache.values()) role.permissions ??= new PermissionsBitField(0n);
  guild.client = { user: { id: '999' }, users: { cache: new Map(), fetch: async (id: string) => members[id]?.user ?? { id, displayName: id, toString: () => `<@${id}>` } } };
  const said = new Map<string, any[]>();
  const bulk: number[] = [];
  let n = 0;
  const open = (id: string, hidden = false) => {
    const overwrites = new Collection<string, any>();
    const channel: any = {
      id, name: `channel${id}`, guild, guildId: '1', type: ChannelType.GuildText, toString: () => `<#${id}>`, isTextBased: () => true, isThread: () => false, isSendable: () => true, posted: [] as any[],
      permissionsFor: (who: any) => (who === guild.members.me || who.id === ADMIN || who.id === '100' ? new PermissionsBitField(PermissionsBitField.All) : new PermissionsBitField(hidden ? 0n : who.permissions.bitfield | P.ViewChannel)),
      send: async (m: any) => void channel.posted.push(m),
      edit: async (o: any) => void (channel.slow = o.rateLimitPerUser),
      bulkDelete: async (ids: string[]) => { bulk.push(ids.length); drop(ids); },
      messages: {
        fetch: async ({ limit, before }: any) => new Collection([...said.values()].flat().filter((m) => m.channelId === id && BigInt(m.id) < BigInt(before)).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1)).slice(0, limit).map((m) => [m.id, m])),
        delete: async (mid: string) => drop([mid]),
      },
      permissionOverwrites: {
        cache: overwrites,
        edit: async (oid: string, changes: any, { type }: any) => {
          if (channel.refuses === oid) throw Object.assign(new Error('no'), { code: 50013 });
          const old = overwrites.get(oid) ?? { id: oid, type, allow: new PermissionsBitField(), deny: new PermissionsBitField() };
          let [allow, deny] = [old.allow.bitfield, old.deny.bitfield];
          for (const [name, to] of Object.entries(changes)) { const bit = (P as any)[name]; allow &= ~bit; deny &= ~bit; if (to === true) allow |= bit; if (to === false) deny |= bit; }
          overwrites.set(oid, { id: oid, type, allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny) });
        },
        delete: async (oid: string) => void overwrites.delete(oid),
      },
    };
    guild.channels.cache.set(id, channel);
    return channel;
  };
  const drop = (ids: string[]) => ids.forEach((id) => said.delete(id));
  const channels = { 21: open('21'), 22: open('22', true), 23: open('23') } as Record<string, any>;
  const write = (who: string, channelId: string, ago = 0, more: any = {}) => {
    const at = Date.now() - ago;
    const id = idAt(at, ++n);
    said.set(id, [{ id, channelId, channel: channels[channelId], author: { id: who }, createdTimestamp: at, pinned: false, ...more }] as any);
    return id;
  };
  const searches: any[] = [];
  guild.searchMessages = async (q: any) => {
    searches.push(q);
    const all = [...said.values()].flat().filter((m) => q.authorIds.includes(m.author.id) && (!q.channelIds || q.channelIds.includes(m.channelId)) && (!q.maxId || BigInt(m.id) < BigInt(q.maxId)) && (!q.minId || BigInt(m.id) > BigInt(q.minId))).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1));
    return { totalResults: all.length, messages: new Collection(all.slice(0, q.limit).map((m) => [m.id, m])) };
  };
  const answers: any[] = [];
  const titles = () => answers.map((m) => m.embeds[0].data.title);
  const say = async (m: any) => void answers.push(m);
  const base = (who: string) => ({ guild, guildId: '1', member: members[who], user: members[who].user, id: idAt(Date.now() + 1000), channel: channels[21], channelId: '21', inCachedGuild: () => true, isRepliable: () => true, isAutocomplete: () => false, isModalSubmit: () => false, reply: say, editReply: say, followUp: say, update: say });
  const use = async (who: string, commandName: string, inputs: any = {}) => {
    const i: any = {
      ...base(who), commandName, deferred: false, isMessageComponent: () => false, isChatInputCommand: () => true, deferReply: async () => void Object.assign(i, { deferred: true, ephemeral: true }),
      options: { getSubcommand: () => inputs.sub, getString: (k: string) => inputs[k] ?? null, getInteger: () => inputs.amount ?? null, getChannel: () => channels[inputs.channel] ?? null, getUser: () => members[inputs.member]?.user ?? { id: inputs.member, displayName: 'gone', toString: () => `<@${inputs.member}>` } },
    };
    await handleInteraction(i, modules, store);
    return answers.at(-1);
  };
  const press = async (who: string, customId: string) => { await handleInteraction({ ...base(who), customId, isMessageComponent: () => true, isStringSelectMenu: () => false, isButton: () => true }, modules, store); return answers.at(-1); };
  const buttonOf = (m: any) => m.components[0].toJSON().components[0];
  return { guild, members, store, channels, said, write, use, press, answers, titles, buttonOf, bulk, searches };
}
const textOf = (m: any) => m.content || m.embeds[0].data.description;

test('a time is that long ago, or a whole day on the clocks of the server', () => {
  const now = Date.UTC(2026, 11, 31, 12);
  assert.equal(timeOf('2d', 'UTC', false, now), now - 2 * DAY);
  assert.deepEqual([false, true].map((isEnd) => timeOf('2026-12-25', 'America/New_York', isEnd, now)), [Date.UTC(2026, 11, 25, 5), Date.UTC(2026, 11, 26, 5)]);
  for (const bad of ['soon', '2026-02-30', '2026-13-01']) assert.throws(() => timeOf(bad, 'UTC', false, now), /valid time/);
});

test('/purge messages takes the latest of one channel, and leaves pins and older ones', async () => {
  const t = setup();
  const pin = t.write(MEMBER, '21', 1000, { pinned: true });
  const old = t.write(MEMBER, '21', 5 * DAY);
  for (let i = 0; i < 150; i++) t.write(MEMBER, '21', 2000 + i);
  t.write(MEMBER, '23', 1000);
  assert.match(textOf(await t.use(MOD, 'purge', { sub: 'messages', amount: 120 })), /^120 messages deleted/);
  assert.match(textOf(await t.use(MOD, 'purge', { sub: 'messages', since: '1d' })), /^30 messages deleted/);
  assert.deepEqual([...t.said.values()].flat().map((m) => m.channelId).sort(), ['21', '21', '23']);
  assert.ok(t.said.has(pin) && t.said.has(old));
  assert.match(textOf(await t.use(MOD, 'purge', { sub: 'messages' })), /Enter an/);
  assert.match(textOf(await t.use(MOD, 'purge', { sub: 'messages', amount: 5, channel: '22' })), /can't delete messages in this channel/);
  assert.match(textOf(await t.use(MEMBER, 'purge', { sub: 'messages', amount: 5 })), /don't let you/);
});

test('/purge member asks first, then deletes only theirs, wherever the moderator can see', async () => {
  const t = setup();
  for (let i = 0; i < 60; i++) t.write(MEMBER, i % 2 ? '21' : '23', 1000 + i);
  for (let i = 0; i < 3; i++) t.write(MEMBER, '21', 30 * DAY + i);
  const secret = t.write(MEMBER, '22', 1000);
  const other = t.write(ADMIN, '21', 1000);
  const asked = await t.use(MOD, 'purge', { sub: 'member', member: MEMBER });
  assert.match(textOf(asked), /^Delete about 64 messages by .* in every channel, of all time\? This can't be undone/);
  assert.equal(t.said.size, 65);
  const done = await t.press(MOD, t.buttonOf(asked).custom_id);
  assert.match(textOf(done), /^63 messages deleted\. 1 message couldn't be deleted/);
  assert.deepEqual([...t.said.keys()].sort(), [secret, other].sort());
  assert.partialDeepStrictEqual(readLog(t.store, '1', {}).entries[0], { title: 'Messages Purged', userId: MEMBER });
  assert.equal((await t.use(MOD, 'purge', { sub: 'member', member: ADMIN })).embeds?.[0]?.data.title ?? '', '', 'a higher role');
  assert.match(textOf(t.answers.at(-1)), /highest role/);
});

test('/purge member keeps to a channel and a time, also for someone who left', async () => {
  const t = setup();
  const [now, before, long] = [t.write('555', '21', 1000), t.write('555', '21', 3 * DAY), t.write('555', '21', 9 * DAY)];
  const elsewhere = t.write('555', '23', 3 * DAY);
  const asked = await t.use(ADMIN, 'purge', { sub: 'member', member: '555', channel: '21', since: '7d', until: '1d' });
  assert.match(textOf(asked), /^Delete about 1 message by <@555> in <#21>, from <t:\d+:f> to <t:\d+:f>\?/);
  const { custom_id: id } = t.buttonOf(asked);
  assert.ok(id.length <= 100);
  // Someone without permission can't use a button they shouldn't see.
  assert.match(textOf(await t.press(MEMBER, id)), /don't let you/);
  await t.press(ADMIN, id);
  assert.deepEqual([now, before, long, elsewhere].map((m) => t.said.has(m)), [true, false, true, true]);
  assert.match(textOf(await t.use(ADMIN, 'purge', { sub: 'member', member: '555', since: '1d', until: '7d' })), /earlier/);
  assert.match(textOf(await t.use(ADMIN, 'purge', { sub: 'member', member: '556' })), /found no messages/);
});

test('a purge can be stopped, and only one runs at a time', async () => {
  const t = setup();
  for (let i = 0; i < 40; i++) t.write(MEMBER, '21', 30 * DAY + i);
  const { custom_id: id } = t.buttonOf(await t.use(ADMIN, 'purge', { sub: 'member', member: MEMBER }));
  const remove = t.channels[21].messages.delete;
  let count = 0;
  t.channels[21].messages.delete = async (mid: string) => {
    await remove(mid);
    if (++count !== 5) return;
    assert.match(textOf(await t.press(ADMIN, id)), /Another purge is running/);
    await t.press(ADMIN, 'moderation:stop:purge');
  };
  assert.match(textOf(await t.press(ADMIN, id)), /^5 messages deleted\. It was stopped/);
  assert.equal(t.said.size, 35);
  t.channels[21].messages.delete = remove;
  assert.match(textOf(await t.press(ADMIN, id)), /^35 messages deleted/);
});

test('/lock closes a channel to members, and /unlock puts everything back as it was', async () => {
  const t = setup();
  const channel = t.channels[21];
  const { cache, edit } = channel.permissionOverwrites;
  // 11 lets members write, 1 is everyone, and 13 may manage roles. 12 is a moderator's role without permissions of its own here.
  t.guild.roles.cache.get('12').permissions = new PermissionsBitField(P.ManageMessages);
  await edit('11', { SendMessages: true, ViewChannel: true }, { type: 0 });
  await edit('1', { ViewChannel: false, CreatePublicThreads: false }, { type: 0 });
  const look = () => [...cache.values()].map((o: any) => [o.id, o.allow.toArray().sort(), o.deny.toArray().sort()]).sort();
  const before = look();
  assert.match(textOf(await t.use(MOD, 'lock', { length: '2h', reason: 'Raid' })), /locked for 2 hours/);
  const may = (id: string) => (cache.get(id)?.allow.has('SendMessages') ? true : cache.get(id)?.deny.has('SendMessages') ? false : null);
  assert.deepEqual(['1', '11', '12', '999'].map(may), [false, null, true, true]);
  assert.ok(cache.get('1').deny.has('ViewChannel') && cache.get('11').allow.has('ViewChannel'), 'the rest stays');
  assert.match(textOf(channel.posted[0]), /can't write here.*\n\*\*Reason:\*\* Raid\n\*\*Opens:\*\*/);
  assert.match(textOf(await t.use(MOD, 'lock')), /already locked/);
  await t.use(MOD, 'unlock');
  assert.deepEqual(look(), before);
  assert.match(textOf(await t.use(MOD, 'unlock')), /wasn't locked/);

  await t.use(MOD, 'lock', { length: '2h' });
  const client: any = { guilds: { cache: new Map([['1', t.guild]]) } };
  await openDue(client, t.store, () => defaults('moderation') as any, Date.now() + 3_600_000);
  assert.equal(may('1'), false);
  await openDue(client, t.store, () => defaults('moderation') as any, Date.now() + 3 * 3_600_000);
  assert.deepEqual(look(), before);
});

test('a lock that Discord refuses halfway leaves nothing changed', async () => {
  const t = setup();
  const channel = t.channels[21];
  channel.refuses = '1';
  assert.match(textOf(await t.use(ADMIN, 'lock')), /Discord rejected/);
  channel.refuses = null;
  assert.equal(channel.permissionOverwrites.cache.size, 0);
  assert.match(textOf(await t.use(ADMIN, 'lock')), /is locked/);
  assert.match(textOf(await t.use(MOD, 'lock', { channel: '22' })), /can't change this channel/);
});

test('/slowmode sets the wait, up to six hours', async () => {
  const t = setup();
  assert.match(textOf(await t.use(MOD, 'slowmode', { length: '30s' })), /every 30 seconds in <#21>/);
  assert.equal(t.channels[21].slow, 30);
  await t.use(MOD, 'slowmode', { length: 'off' });
  assert.equal(t.channels[21].slow, 0);
  assert.match(textOf(await t.use(MOD, 'slowmode', { length: '7h' })), /up to 6 hours/);
  assert.match(textOf(await t.use(MOD, 'slowmode', { length: '05x' })), /valid duration/);
});
