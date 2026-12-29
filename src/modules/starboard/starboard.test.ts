import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, Collection } from 'discord.js';
import { fakeServer, openStore, run } from '../../../test/fake.ts';
import { patience } from './board.ts';

patience.ms = 0;
const unknown = (code: number) => Promise.reject(Object.assign(new Error('Unknown'), { code }));

/** A server with a starboard, 21, and channels that people write in. */
function setup(settings: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  guild.members.cache = new Map(Object.entries(members));
  const messages = new Map<string, any>();
  /** What is on each starboard. */
  const board: any[] = [];
  let count = 0;
  const base = guild.channels.cache.get('21');
  /** hiddenFrom: roles that can't see it. */
  const channel = (id: string, { hiddenFrom = [] as string[], ...more }: any = {}) => {
    const made = {
      ...base, id, guild, nsfw: false, ...more,
      permissionsFor: (who: any) => ({ has: () => !hiddenFrom.includes(who.id) }),
      send: async (m: any) => (board.push({ ...m, id: `p${++count}`, in: id }), { id: `p${count}` }),
      messages: {
        fetch: async ({ message }: any) => messages.get(message) ?? unknown(10008),
        edit: async (post: string, m: any) => {
          const found = board.find((b) => b.id === post);
          return found ? Object.assign(found, m) : unknown(10008);
        },
        delete: async (post: string) => {
          const at = board.findIndex((b) => b.id === post);
          if (at < 0) return unknown(10008);
          board.splice(at, 1);
          await fire('messageDelete', { id: post, guild });
        },
      },
    };
    guild.channels.cache.set(id, made);
    return made;
  };
  channel('21');
  const general = channel('30');
  const now = { channel: '21', ...settings };
  const fire = (event: string, ...args: any[]) => run('starboard', event, now, store, ...args);
  const write = (id: string, more: any = {}) => {
    const place = more.channel ?? general;
    const message: any = {
      id, guild, channel: place, channelId: place.id, author: members[102].user, content: `Text ${id}`, attachments: new Collection(), embeds: [], createdTimestamp: 1e12, url: `https://discord.com/channels/1/${place.id}/${id}`,
      inGuild: () => true, reactions: { cache: new Collection() }, ...more,
    };
    messages.set(id, message);
    return message;
  };
  /** Sets who has reacted to a message, and says so. */
  async function star(message: any, who: string[], emoji = '⭐') {
    const users = new Collection(who.map((id) => [id, { id, bot: id === '9' }]));
    const reaction = { emoji: { id: null, name: emoji }, message, count: who.length, countDetails: { burst: 0, normal: who.length }, users: { fetch: async () => users } };
    message.reactions.cache = new Collection(who.length ? [[emoji, reaction]] : []);
    await fire(who.length ? 'messageReactionAdd' : 'messageReactionRemove', reaction, {});
    return board.map((b) => b.content);
  }
  return { guild, members, now, board, channel, write, star, fire, messages };
}

test('a message with enough reactions is posted once, and its count follows', async () => {
  const t = setup();
  const message = t.write('1');
  assert.deepEqual(await t.star(message, ['100', '101', '102', '9']), [], "not the author's, and not a bot's");
  assert.deepEqual(await t.star(message, ['100', '101', '103'], '🔥'), [], 'another reaction');
  assert.deepEqual(await t.star(message, ['100', '101', '103']), ['⭐ **3** in <#30>']);
  const [{ embeds, components }] = t.board;
  assert.partialDeepStrictEqual(embeds[0].data, { author: { name: 'user102' }, description: 'Text 1' });
  assert.equal(components[0].components[0].data.url, 'https://discord.com/channels/1/30/1');
  assert.deepEqual(await t.star(message, ['100', '101', '103', '104']), ['⭐ **4** in <#30>']);
  t.now.needed = 10;
  assert.deepEqual(await t.star(message, ['100', '101', '103', '104', '105']), ['⭐ **5** in <#30>'], 'raising the number later takes nothing down');
  assert.deepEqual(await t.star(message, ['100', '101']), []);
  t.now.needed = 3;
  assert.deepEqual(await t.star(message, ['100', '101', '103']), ['⭐ **3** in <#30>'], 'it can come back');
});

test('reactions of the same moment are counted together', async () => {
  const t = setup({ own: true });
  const message = t.write('1');
  await Promise.all([t.star(message, ['100', '101', '102']), t.star(message, ['100', '101', '102', '103'])]);
  assert.deepEqual(t.board.map((b) => b.content), ['⭐ **4** in <#30>'], 'with the own one, if that is on');
});

test('a deleted message leaves the starboard, and a deleted post stays gone', async () => {
  const t = setup({ needed: 1 });
  const [one, two] = [t.write('1'), t.write('2')];
  await t.star(one, ['100']);
  await t.star(two, ['100']);
  t.messages.delete('1');
  await t.fire('messageDelete', { id: '1', guild: t.guild });
  assert.deepEqual(t.board.map((b) => b.embeds[0].data.description), ['Text 2']);
  await t.guild.channels.cache.get('21').messages.delete(t.board[0].id);
  assert.deepEqual(await t.star(two, ['100', '101']), []);
});

test('nothing leaks out of private or age-restricted channels', async () => {
  const t = setup({ needed: 1 });
  let id = 0;
  const from = async (more: any) => {
    const before = t.board.length;
    await t.star(t.write(`${++id}`, { channel: t.channel(`4${id}`, more) }), ['100']);
    return t.board.length > before;
  };
  assert.equal(await from({ hiddenFrom: ['11'] }), false);
  assert.equal(await from({ hiddenFrom: ['15'] }), true, 'the role of a bot does not count');
  assert.equal(await from({ type: ChannelType.PrivateThread }), false);
  assert.equal(await from({ nsfw: true }), false);
  assert.equal(await from({ isThread: () => true, parent: { nsfw: true }, parentId: '30' }), false);
  t.now.hidden = true;
  assert.equal(await from({ hiddenFrom: ['11'] }), true);
  assert.equal(await from({ nsfw: true }), false, 'whatever the settings');
  // Where members see channels only once they are verified, the starboard is hidden from everyone else as well.
  t.now.hidden = false;
  t.channel('21', { hiddenFrom: ['1'] });
  assert.equal(await from({ hiddenFrom: ['1'] }), true);
});

test('ignored channels and roles, bots and the starboard itself stay off it', async () => {
  const t = setup({ needed: 1, ignoredChannels: ['31'], ignoredRoles: ['12'] });
  t.members[101].roles.cache.set('12', {});
  await t.star(t.write('1', { channel: t.channel('31') }), ['100']);
  await t.star(t.write('2', { author: t.members[101].user }), ['100']);
  await t.star(t.write('3', { author: { id: '9', bot: true } }), ['100']);
  await t.star(t.write('4', { channel: t.guild.channels.cache.get('21') }), ['100']);
  assert.deepEqual(t.board, []);
});

test('the first picture is shown, unless it is a spoiler', async () => {
  const t = setup({ needed: 1 });
  const file = (name: string, spoiler: boolean) => ({ name, spoiler, contentType: 'image/png', url: `https://x.test/${name}` });
  const files = new Collection([['1', file('secret.png', true)], ['2', file('cat.png', false)]]);
  await t.star(t.write('1', { attachments: files }), ['100']);
  assert.partialDeepStrictEqual(t.board[0].embeds[0].data, { description: 'Text 1\n[File: secret.png]', image: { url: 'https://x.test/cat.png' } });
});
