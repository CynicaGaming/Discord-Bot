import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadImage } from '@napi-rs/canvas';
import { handleInteraction } from '../../core/interactions.ts';
import { modules } from '../../core/modules.ts';
import { defaults, fakeServer, feature, openStore } from '../../../test/fake.ts';
import { drawParty } from './card.ts';
import { parties } from './data.ts';
import { closeOld } from './party.ts';

function setup(settings: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  store.save('1', feature('lfg'), { enabled: true, settings: { ...defaults('lfg'), ...settings } });
  const erased: string[] = [];
  const channel = guild.channels.cache.get('21');
  channel.messages = { delete: async (id: string) => erased.push(id) };
  channel.send = async (m: any) => (channel.sent.push(m), { id: '700', url: 'https://discord.com/p' });
  const use = async (who: string, kind: string, more: any) => {
    const [told, shown]: any[][] = [[], []];
    const is = (name: string) => () => name === kind;
    const interaction: any = {
      guild, guildId: '1', channelId: '21', member: members[who], user: members[who].user, deferred: false, replied: false, message: { id: '700' },
      isMessageComponent: is('press'), isButton: is('press'), isModalSubmit: is(''), isAutocomplete: is(''), isChatInputCommand: is('command'), inCachedGuild: () => true, isRepliable: () => true,
      reply: async (m: any) => told.push(m), followUp: async (m: any) => told.push(m),
      deferReply: async ({ flags }: any) => ((interaction.deferred = true), (interaction.ephemeral = !!flags)),
      deferUpdate: async () => (interaction.deferred = true),
      editReply: async (m: any) => (m.files ? shown.push(m) : told.push(m), { id: '700', url: 'https://discord.com/p' }),
      ...more,
    };
    await handleInteraction(interaction, modules, store);
    return { told: told.map((m) => m.content ?? m), shown, pings: told.flatMap((m) => m.allowedMentions?.users ?? []) };
  };
  return {
    store, guild, members, erased, sent: channel.sent,
    start: (who: string, name: string, size: number, more = {}) => use(who, 'command', { commandName: 'lfg', options: { getString: () => name, getInteger: () => size }, ...more }),
    press: (who: string, action: string, id = 1) => use(who, 'press', { customId: `lfg:${action}:${id}` }),
    in: () => parties(store).get('1', 1)?.members,
  };
}
const says = ({ shown }: any) => shown[0].files[0].description;
const buttons = ({ shown }: any) => shown[0].components.flatMap((row: any) => row.toJSON().components.map((c: any) => c.label));

test('a party fills up, and then everyone in it is mentioned once', async () => {
  const t = setup();
  const first = await t.start('100', 'Valorant', 3);
  assert.equal(says(first), 'Looking for Group: Valorant. 1 of 3: user100');
  assert.deepEqual(buttons(first), ['Join Party', 'Leave Party']);
  const second = await t.press('101', 'join');
  assert.deepEqual([says(second), second.told], ['Looking for Group: Valorant. 2 of 3: user100, user101', []]);
  assert.deepEqual((await t.press('101', 'join')).told, ["You're already in this party."]);
  const last = await t.press('102', 'join');
  assert.deepEqual([last.told, last.pings], [['<@100> <@101> <@102>\nYour party **Valorant** is ready!'], ['100', '101', '102']]);
  assert.deepEqual([says(last), buttons(last)], ['Looking for Group: Valorant. 3 of 3: user100, user101, user102', []]);
  assert.deepEqual((await t.press('102', 'leave')).told, ['This party is no longer open.']);
});

test('two people at once cannot take the same place', async () => {
  const t = setup();
  await t.start('100', 'Duo', 2);
  const both = await Promise.all([t.press('101', 'join'), t.press('102', 'join')]);
  assert.deepEqual(both.map(({ told }) => told[0]), ['<@100> <@101>\nYour party **Duo** is ready!', 'This party is no longer open.']);
});

test('whoever joined next leads when the leader leaves, and the last one closes it', async () => {
  const t = setup();
  await t.start('100', 'Raid', 5);
  await t.press('101', 'join');
  assert.deepEqual((await t.press('102', 'leave')).told, ["You aren't in this party."]);
  assert.equal(says(await t.press('100', 'leave')), 'Looking for Group: Raid. 1 of 5: user101');
  assert.deepEqual(t.in(), ['101']);
  assert.deepEqual((await t.press('101', 'leave')).told, ['The party was closed because no members are left.']);
  assert.deepEqual([t.in(), t.erased], [undefined, ['700']]);
});

test('servers pick who may take part and where parties go', async () => {
  const t = setup({ channel: '21', ignoredRoles: ['12'], allowedRoles: ['11'] });
  assert.match((await t.start('100', 'Raid', 3, { channelId: '22' })).told[0], /You don't have permission to start or join parties/);
  t.members[100].roles.cache.set('11', {});
  assert.deepEqual((await t.start('100', 'Raid', 3, { channelId: '22' })).told, ['Your party was posted: https://discord.com/p']);
  assert.equal(t.sent.length, 1);
  t.members[101].roles.cache.set('11', {}).set('12', {});
  assert.match((await t.press('101', 'join')).told[0], /You don't have permission to start or join parties/);
});

test('a party that cannot be posted is not kept, nor is one with a name that Auto Mod would not allow', async (c) => {
  c.mock.method(console, 'error', () => {});
  const t = setup();
  const editReply = async (m: any) => { if (m.files) throw new Error('Missing Permissions'); };
  await t.start('100', 'Raid', 3, { editReply });
  assert.equal(t.in(), undefined);
  t.store.refusal = () => 'No links here.';
  assert.deepEqual((await t.start('100', 'https://example.com', 3)).told, ['No links here.']);
});

test('parties that do not fill up in time are deleted', async () => {
  const t = setup({ hours: 2 });
  await t.start('100', 'Raid', 3);
  const client: any = { guilds: { cache: new Map([['1', t.guild]]) } };
  const after = (hours: number) => closeOld(client, t.store, () => 2, Date.now() + hours * 3_600_000);
  await after(1.9);
  assert.deepEqual(t.in(), ['100']);
  t.guild.available = false;
  await after(3);
  assert.deepEqual(t.in(), ['100'], 'not during an outage');
  t.guild.available = true;
  await after(3);
  assert.deepEqual([t.in(), t.erased], [undefined, ['700']]);
});

test('the picture grows with the party', async () => {
  const height = async (size: number) => (await loadImage(await drawParty({ name: 'Raid '.repeat(12), size, accent: '#f2b84b', members: [{ name: 'A Very Long Name Indeed', avatar: null }] }))).height;
  assert.ok((await height(5)) < (await height(6)));
  assert.equal(await height(2), await height(5));
});
