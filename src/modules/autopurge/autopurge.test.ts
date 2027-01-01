import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection, SnowflakeUtil } from 'discord.js';
import { withDefaults } from '../../core/store.ts';
import { fakeServer, feature, openStore, run } from '../../../test/fake.ts';
import { look } from './index.ts';

const fields = feature('autopurge').settings;
const HOUR = 3_600_000;

function setup(rule: any, sent = 0) {
  const { guild } = fakeServer();
  const store = openStore();
  const settings: any = withDefaults(fields, { rules: [{ id: 'r', channels: ['21'], ...rule }] } as any);
  const channel = guild.channels.cache.get('21');
  // The newest first, as Discord gives them.
  const history: any[] = Array.from({ length: sent }, (_, i) => ({
    id: SnowflakeUtil.generate({ timestamp: Date.now() - i * 1000 }).toString(), createdTimestamp: Date.now() - i * 1000, pinned: false, content: `m${i}`, author: { bot: i % 2 === 1 }, attachments: new Collection(),
  }));
  channel.messages = {
    fetch: async ({ before }: any) => {
      const from = before ? history.findIndex((m) => m.id === before) + 1 : 0;
      return new Collection(history.slice(from, from + 100).map((m) => [m.id, m]));
    },
  };
  const gone: string[] = [];
  channel.bulkDelete = async (ids: string[]) => void gone.push(...ids);
  const at = (now: number) => look(guild, { settings, store }, now);
  const say = () => run('autopurge', 'messageCreate', settings, store, { guild, channelId: '21' });
  return { guild, store, settings, history, gone, at, say };
}

test('an interval starts when it is saved, and starts over when it is changed', async () => {
  const t = setup({ every: 2, unit: 'hours' }, 5);
  const start = Date.now();
  await t.at(start);
  await t.at(start + 1.9 * HOUR);
  assert.equal(t.gone.length, 0);
  await t.at(start + 2 * HOUR);
  assert.equal(t.gone.length, 5);
  await t.at(start + 3 * HOUR);
  assert.equal(t.gone.length, 5);
  t.settings.rules[0].every = 1;
  await t.at(start + 40 * HOUR);
  assert.equal(t.gone.length, 5, 'a new schedule never purges right away');
  await t.at(start + 41 * HOUR);
  assert.equal(t.gone.length, 10);
});

test('turning it off forgets the clocks', async () => {
  const t = setup({ every: 1, unit: 'hours' }, 3);
  await t.at(0);
  await feature('autopurge').saved!({ settings: t.settings, store: t.store, enabled: false } as any, t.guild, {} as any);
  await t.at(100 * HOUR);
  assert.equal(t.gone.length, 0);
});

test('a purge that was off starts its clock over', async () => {
  const t = setup({ every: 1, unit: 'hours' }, 3);
  await t.at(0);
  t.settings.rules[0].enabled = false;
  await feature('autopurge').saved!({ settings: t.settings, store: t.store, enabled: true } as any, t.guild, {} as any);
  await t.at(100 * HOUR);
  t.settings.rules[0].enabled = true;
  await t.at(200 * HOUR);
  assert.equal(t.gone.length, 0);
  await t.at(201 * HOUR);
  assert.equal(t.gone.length, 3);
});

test('it can wait for a number of messages, or for quiet', async () => {
  const count = setup({ when: 'count', count: 3 }, 4);
  await count.at(Date.now());
  await count.say();
  await count.say();
  await count.at(Date.now());
  assert.equal(count.gone.length, 0);
  await count.say();
  await count.at(Date.now());
  assert.equal(count.gone.length, 4);
  await count.at(Date.now());
  assert.equal(count.gone.length, 4, 'it counts from zero again');

  const quiet = setup({ when: 'quiet', every: 30, unit: 'minutes' }, 2);
  await quiet.at(Date.now());
  await quiet.at(Date.now() + 5 * HOUR);
  assert.equal(quiet.gone.length, 0, 'nobody said anything');
  await quiet.say();
  await quiet.at(Date.now() + HOUR / 4);
  assert.equal(quiet.gone.length, 0);
  await quiet.at(Date.now() + HOUR);
  assert.equal(quiet.gone.length, 2);
});

test('pins, the newest and what does not fit the filters stay', async () => {
  const t = setup({ every: 1, unit: 'hours', keep: 10, filters: [{ kind: 'bots' }] }, 250);
  t.history[11].pinned = true;
  await t.at(0);
  await t.at(HOUR);
  assert.equal(t.gone.length, 119);
  assert.ok(!t.gone.includes(t.history[11].id) && !t.gone.includes(t.history[9].id) && t.gone.includes(t.history[13].id));
});
