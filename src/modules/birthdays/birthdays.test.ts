import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import { handleInteraction } from '../../core/interactions.ts';
import { readLog } from '../../core/log.ts';
import { modules } from '../../core/modules.ts';
import { defaults, fakeServer, feature, openStore, zoneIs } from '../../../test/fake.ts';
import { look } from './celebrate.ts';
import { birthdays } from './data.ts';

function setup(settings: any = {}) {
  const { guild, members } = fakeServer();
  const store = openStore();
  const save = (more: any = {}, enabled = true) => store.save('1', feature('birthdays'), { enabled, settings: { ...defaults('birthdays'), channel: '21', ...settings, ...more } });
  save();
  for (const m of Object.values(members)) {
    m.roles.cache = new Map();
    m.roles.add = async (ids: string[]) => ids.forEach((id) => m.roles.cache.set(id, {}));
    m.roles.remove = async (ids: string[]) => ids.forEach((id) => m.roles.cache.delete(id));
  }
  const fetch = guild.members.fetch;
  guild.members.fetch = async (who: any) => fetch(who).catch(() => Promise.reject(Object.assign(new Error('Unknown Member'), { code: 10007 })));
  const client: any = { guilds: { cache: new Collection([['1', guild]]) } };
  return {
    store, guild, members, save, data: birthdays(store),
    /** What is posted when it is this time, in UTC. */
    async at(time: string) {
      const { sent } = guild.channels.cache.get('21');
      const before = sent.length;
      await look(client, store, (id) => store.get(id, feature('birthdays')), Date.parse(`${time}Z`));
      return sent.slice(before);
    },
    async use(who: string, task: string, options: any = {}) {
      const answers: any[] = [];
      const no = () => false;
      await handleInteraction({
        guild, guildId: '1', channelId: '21', member: members[who], user: members[who].user, commandName: 'birthday',
        options: { getSubcommand: () => task, getInteger: (name: string) => options[name], getUser: () => options.member && { id: options.member } },
        isMessageComponent: no, isModalSubmit: no, isAutocomplete: no, isChatInputCommand: () => true, inCachedGuild: () => true, isRepliable: () => true,
        reply: async (m: any) => answers.push(m),
      } as any, modules, store);
      return answers[0].content ?? answers[0].embeds[0].data.description;
    },
    roles: (who: string) => [...members[who].roles.cache.keys()],
  };
}

test('a birthday is celebrated once a year, from the hour that was picked', async () => {
  const t = setup();
  t.data.set('1', { userId: '101', month: 3, day: 5 });
  assert.deepEqual(await t.at('2026-03-05T08:59'), []);
  assert.deepEqual(await t.at('2026-03-05T09:00'), [{ content: 'Happy birthday, <@101>!', allowedMentions: { users: ['101'] } }]);
  assert.deepEqual(await t.at('2026-03-05T09:01'), []);
  assert.deepEqual(await t.at('2026-03-06T10:00'), []);
  await t.use('101', 'remove');
  await t.use('101', 'set', { month: 3, day: 7 });
  assert.deepEqual(await t.at('2026-03-07T10:00'), [], 'another date is not another celebration');
  assert.equal((await t.at('2027-03-07T23:59')).length, 1, 'later that day will do, if the bot was off');
});

test("the server's time zone decides when the day starts", async () => {
  const t = setup({ hour: '0' });
  zoneIs(t.store, 'Pacific/Auckland');
  t.data.set('1', { userId: '101', month: 7, day: 2 });
  assert.deepEqual(await t.at('2026-07-01T11:59'), []);
  assert.equal((await t.at('2026-07-01T12:00')).length, 1);
});

test('February 29 is celebrated on the 28th in other years', async () => {
  const t = setup();
  t.data.set('1', { userId: '101', month: 2, day: 29 });
  assert.equal((await t.at('2027-02-28T09:00')).length, 1);
  assert.deepEqual(await t.at('2028-02-28T09:00'), []);
  assert.equal((await t.at('2028-02-29T09:00')).length, 1);
});

test('roles are given for a day, and only those the member lacks are taken again', async () => {
  const t = setup({ roles: ['11', '13', '12'] });
  t.members[101].roles.cache.set('12', {});
  t.data.set('1', { userId: '101', month: 3, day: 5 });
  await t.at('2026-03-05T09:00');
  assert.deepEqual(t.roles('101'), ['12', '11'], 'not one with powers');
  await t.at('2026-03-06T08:59');
  assert.deepEqual(t.roles('101'), ['12', '11']);
  t.save({}, false);
  await t.at('2026-03-06T09:00');
  assert.deepEqual(t.roles('101'), ['12'], 'also after the module was turned off');
});

test('someone who left or may not have one is skipped, and a fault does not repeat the message', async () => {
  const t = setup({ ignoredRoles: ['14'] });
  t.members[102].roles.cache.set('14', {});
  for (const userId of ['404', '102', '101', '100']) t.data.set('1', { userId, month: 3, day: 5 });
  t.members[101].displayAvatarURL = () => 'https://x.test/a.png';
  const channel = t.guild.channels.cache.get('21');
  const send = channel.send;
  channel.send = async function (m: any) {
    if (m.content.includes('100')) throw new Error('Missing Access');
    return send.call(this, m);
  };
  assert.deepEqual((await t.at('2026-03-05T09:00')).map((m: any) => m.content), ['Happy birthday, <@101>!']);
  assert.deepEqual(await t.at('2026-03-05T09:05'), []);
  assert.equal(t.data.get('1', '404'), undefined);
  assert.ok(t.data.get('1', '102'));
  assert.ok(readLog(t.store, '1', {}).entries.some((e: any) => e.action === 'Missing Access'));
});

test('an embed notifies the member too', async () => {
  const t = setup({ messageType: 'embed', messageTitle: '{username}, {date}' });
  t.data.set('1', { userId: '101', month: 3, day: 5 });
  const [message] = await t.at('2026-03-05T09:00');
  assert.equal(message.content, '<@101>');
  assert.equal(message.embeds[0].data.title, 'user101, March 5');
});

test('members set, view, list and remove birthdays', async () => {
  const t = setup({ allowedRoles: ['11'] });
  assert.match(await t.use('102', 'set', { month: 3, day: 5 }), /don't have permission/);
  t.members[102].roles.cache.set('11', {});
  assert.match(await t.use('102', 'list'), /No birthdays yet/);
  assert.equal(await t.use('102', 'set', { month: 2, day: 30 }), 'Select a day from 1 to 29 for February.');
  assert.equal(await t.use('102', 'set', { month: 2, day: 29 }), 'Your birthday is set to February 29.');
  assert.equal(await t.use('100', 'view', { member: '102' }), "<@102>'s birthday is February 29.");
  assert.match(await t.use('100', 'view'), /You haven't set a birthday/);
  t.data.set('1', { userId: '100', month: 2, day: 29 });
  assert.equal(await t.use('100', 'list'), '**February 29:** <@100>, <@102>');
  assert.equal(await t.use('102', 'remove'), 'Your birthday was removed.');
  assert.match(await t.use('102', 'remove'), /You haven't set a birthday/);
  t.data.set('1', { userId: '101', month: 1, day: 1 });
  assert.deepEqual(t.data.upcoming('1', 2, 1, 9).map((b) => b.userId), ['100', '101'], 'the next one first');
});
