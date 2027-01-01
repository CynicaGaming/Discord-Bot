import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasWords } from '../../core/messages.ts';
import { withDefaults } from '../../core/store.ts';
import { defaults, fakeServer, feature, openStore, website } from '../../../test/fake.ts';
import { respond } from './index.ts';

const RESPONSE = { enabled: true, words: 'server ip\nhow to join', match: 'anywhere', text: 'Hi {user}, it is play.example.com', embed: false, quote: true, emoji: '', channels: [], cooldown: 10 };

function setUp(responses: any[], more: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  const settings = { ...(defaults('responder') as any), ...more, responses: responses.map((r, i) => ({ ...RESPONSE, id: `r${Math.random()}${i}`, ...r })) };
  const did: any[] = [];
  guild.emojis ??= { cache: new Map() };
  const say = (content: string, { channelId = '21', roles = [] as string[], at = 1000, ...rest }: any = {}) => {
    const member = { ...members[102], guild, displayName: 'mia', roles: { cache: new Map(roles.map((r: string) => [r, {}])) } };
    const channel = { id: channelId, isThread: () => false, isSendable: () => true, send: async (m: any) => void did.push(['send', m]) };
    return respond({ settings, store }, { content, guild, member, author: { id: '102', bot: false }, channel, reply: async (m: any) => void did.push(['reply', m]), react: async (e: string) => void did.push(['react', e]), ...rest } as any, at);
  };
  return { did, say, store };
}

test('words count anywhere, at the start, or as the entire message', () => {
  const at = (where: any) => ['hello', 'Hello!', 'hello there', 'oh, hello', 'othello'].map((text) => hasWords(text, 'hello', where));
  assert.deepEqual(at('anywhere'), [true, true, true, true, false]);
  assert.deepEqual(at('start'), [true, true, true, false, false]);
  assert.deepEqual(at('all'), [true, true, false, false, false]);
  assert.deepEqual([hasWords('hello there', 'hello*', 'all'), hasWords('say hello', 'hello*', 'all'), hasWords('hello hello', 'hello', 'all')], [true, false, false]);
});

test('it answers once per cooldown and channel, and notifies only who wrote', async () => {
  const t = setUp([{}]);
  await t.say('What is the Server IP?');
  assert.partialDeepStrictEqual(t.did, [['reply', { content: 'Hi <@102>, it is play.example.com', allowedMentions: { users: ['102'], repliedUser: false }, failIfNotExists: false }]]);
  await t.say('server ip', { at: 5000 });
  assert.equal(t.did.length, 1);
  await t.say('server ip', { at: 5000, channelId: '22' });
  await t.say('server ip', { at: 11_001 });
  assert.equal(t.did.length, 3);
});

test('bots, ignored places and roles, and what Auto Mod blocks get no answer', async () => {
  const t = setUp([{ words: 'hi' }], { ignoredChannels: ['22'], ignoredRoles: ['11'] });
  await t.say('hi', { author: { id: '5', bot: true } });
  await t.say('hi', { webhookId: '7' });
  await t.say('hi', { channelId: '22' });
  await t.say('hi', { roles: ['11'] });
  await t.say('nothing');
  const rule = { id: 'x', enabled: true, name: 'Ads', kind: 'words', words: 'casino' };
  t.store.save('1', feature('automod'), { enabled: true, settings: withDefaults(feature('automod').settings, { rules: [rule] } as any) });
  await t.say('hi, visit my casino');
  assert.deepEqual(t.did, []);
  await t.say('hi');
  assert.equal(t.did.length, 1);
});

test('the first match wins, and a reaction can come alone', async () => {
  const t = setUp([{ enabled: false, words: 'gg' }, { words: 'gg', channels: ['22'] }, { words: 'gg', text: '', emoji: '🎉' }, { words: 'gg*' }, { words: 'rules', embed: true, quote: false, text: 'Be kind' }]);
  await t.say('gg');
  assert.deepEqual(t.did.splice(0), [['react', '🎉']]);
  await t.say('the rules');
  assert.equal(t.did[0][0], 'send');
  assert.equal(t.did[0][1].embeds[0].data.description, 'Be kind');
});

test('a response needs a message or a reaction, and the preview shows both sides', async () => {
  const site = await website();
  const admin = await site.logIn('100');
  const send = async (method: string, path: string, response: any) => { const r = await site.call(admin, method, `servers/1/modules/responder${path}`, { enabled: true, settings: { ignoredChannels: [], ignoredRoles: [], responses: [{ ...RESPONSE, ...response }] }, focus: 0 }); return [r.status, (await r.json()) as any]; };
  assert.match((await send('PUT', '', { text: '' }))[1].error, /Response 1: Enter a message/);
  assert.equal((await send('PUT', '', {}))[0], 200);
  assert.partialDeepStrictEqual((await send('POST', '/preview', { emoji: '🎉' }))[1], [{ label: 'Response', content: 'Hi <@100>, it is play.example.com' }, { label: 'Reaction', content: 'server ip', as: { name: 'user100' }, reactions: ['🎉'] }]);
});
