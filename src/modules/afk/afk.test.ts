import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleInteraction } from '../../core/interactions.ts';
import { modules } from '../../core/modules.ts';
import { defaults, fakeServer, feature, openStore, run } from '../../../test/fake.ts';
import { ago } from './index.ts';

const MINUTE = 60_000;

function setup(settings: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  store.save('1', feature('afk'), { enabled: true, settings: { ...defaults('afk'), ...settings } });
  const erased: string[] = [];
  Object.assign(guild.channels.cache.get('21'), { bulkDelete: async (ids: string[]) => erased.push(...ids), messages: { delete: async (id: string) => erased.push(id) } });
  return {
    store, members, erased,
    /** Uses /afk at a time in minutes, and returns the answer. */
    async leave(who: string, at: number, reason: string | null = null) {
      const answers: any[] = [];
      const no = () => false;
      await handleInteraction({
        guild, guildId: '1', channelId: '21', member: members[who], commandName: 'afk', createdTimestamp: at * MINUTE, options: { getString: () => reason },
        isMessageComponent: no, isModalSubmit: no, isAutocomplete: no, isChatInputCommand: () => true, inCachedGuild: () => true, isRepliable: () => true,
        reply: async (m: any) => answers.push(m),
      } as any, modules, store);
      return answers[0];
    },
    /** Writes a message, and returns what the bot answers. */
    async say(who: string, at: number, mentions: string[] = [], more: object = {}) {
      const answers: any[] = [];
      const message = {
        guild, member: members[who], author: members[who].user, channelId: '21', createdTimestamp: at * MINUTE, webhookId: null, system: false,
        mentions: { users: new Map(mentions.map((id) => [id, members[id]?.user ?? { id }])) },
        reply: async (m: any) => (answers.push(m), { id: '7' }), ...more,
      };
      await run('afk', 'messageCreate', settings, store, message);
      for (const m of answers) assert.deepEqual(m.allowedMentions, { parse: [], repliedUser: false }, 'nobody is notified');
      return answers.map((m) => m.content);
    },
  };
}

test('someone who is mentioned while away is said to be AFK, with the reason if there is one', async () => {
  const t = setup();
  assert.deepEqual(await t.leave('101', 0), { content: '<@101> is now AFK', allowedMentions: { parse: [] } });
  assert.equal((await t.leave('102', 3, ' Dinner @everyone ')).content, '<@102> is now AFK: Dinner @everyone');
  assert.deepEqual(await t.say('100', 5, ['101']), ['<@101> is AFK (5 Minutes Ago)']);
  assert.deepEqual(await t.say('100', 64, ['101', '102', '100']), ['<@101> is AFK (1 Hour Ago)\n<@102> is AFK: Dinner @everyone (1 Hour Ago)'], 'one answer for all of them');
  assert.deepEqual(await t.say('100', 65), []);
  await t.leave('101', 70, 'Asleep');
  assert.deepEqual(await t.say('100', 70, ['101']), ['<@101> is AFK: Asleep (Just Now)'], 'a new reason starts over');
});

test('using /afk again ends it', async () => {
  const t = setup();
  await t.leave('101', 0, 'Dinner');
  assert.equal((await t.leave('101', 5)).content, 'Welcome back, <@101>. You are no longer AFK.');
  assert.deepEqual(await t.say('100', 6, ['101']), []);
  assert.equal((await t.leave('101', 7)).content, '<@101> is now AFK', 'and once more starts it');
});

test('writing a message ends it', async (c) => {
  c.mock.timers.enable({ apis: ['setTimeout'] });
  const t = setup();
  await t.leave('101', 10);
  assert.deepEqual(await t.say('101', 9), [], 'one that was sent before leaving does not');
  assert.deepEqual(await t.say('101', 11, [], { webhookId: '5' }), []);
  assert.deepEqual(await t.say('100', 11, ['101']), ['<@101> is AFK (1 Minute Ago)']);
  assert.deepEqual(await t.say('101', 12, ['101']), ['Welcome back, <@101>. You are no longer AFK.']);
  assert.deepEqual(t.erased, []);
  c.mock.timers.tick(10_000);
  assert.deepEqual(t.erased, ['7'], 'the welcome back goes away again');
  assert.deepEqual([...(await t.say('100', 13, ['101'])), ...(await t.say('101', 13))], []);
});

test('servers pick who may use it and what it says', async () => {
  const t = setup({ allowedRoles: ['11'], ignoredRoles: ['12'], message: '{username} left {server}, {time}' });
  assert.match((await t.leave('101', 0)).content, /You don't have permission to use \/afk/);
  t.members[101].roles.cache.set('11', {});
  await t.leave('101', 0);
  assert.deepEqual(await t.say('100', 2 * 1440, ['101']), ['user101 left Test Server, 2 Days Ago']);
  t.members[102].roles.cache.set('11', {}).set('12', {});
  assert.match((await t.leave('102', 0)).content, /You don't have permission to use \/afk/, 'ignored wins');
});

test("a reason that Auto Mod wouldn't allow isn't kept", async () => {
  const t = setup();
  t.store.refusal = () => 'No links here.';
  assert.equal((await t.leave('101', 0, 'https://example.com')).content, 'No links here.');
  assert.deepEqual(await t.say('100', 1, ['101']), []);
});

test('time away is in the largest whole unit', () => {
  assert.deepEqual([-5, 59_999, MINUTE, 59.9 * MINUTE, 119 * MINUTE, 1440 * MINUTE, 45 * 1440 * MINUTE].map(ago), ['Just Now', 'Just Now', '1 Minute Ago', '59 Minutes Ago', '1 Hour Ago', '1 Day Ago', '45 Days Ago']);
});
