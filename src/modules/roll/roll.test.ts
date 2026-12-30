import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaults, fakeServer, feature, openStore } from '../../../test/fake.ts';
import { drawRoll } from './draw.ts';
import { suggest } from './actions.ts';
import { read, roll } from './notation.ts';

/** Rolls with dice that show these numbers, one after the other. */
const play = (typed: string, ...numbers: number[]) => {
  const { total, sum, natural, dice } = roll(read(typed, 6), () => numbers.shift()!);
  assert.equal(numbers.length, 0, `${typed} uses every die`);
  return [total, sum, natural, dice.filter((d) => d.kept).length];
};

test('dice are read and added up', () => {
  assert.deepEqual(play('', 4), [4, '4', undefined, 1], 'the default');
  assert.deepEqual(play('20', 20), [20, '20', 20, 1], 'only a number of sides');
  assert.deepEqual(play('2d6 + 3 - 1d4', 5, 6, 4), [10, '11 + 3 - 4', undefined, 3]);
  assert.deepEqual(play('4d6kh3', 1, 6, 1, 3), [10, '10', undefined, 3]);
  assert.deepEqual(play('4D6dl1', 1, 6, 1, 3), [10, '10', undefined, 3]);
  assert.deepEqual(play('3d6kl1', 5, 2, 3), [2, '2', undefined, 1]);
  assert.deepEqual(play('3d6dh1', 5, 2, 3), [5, '5', undefined, 2]);
  for (const typed of ['1d20 adv+5', '1d20+5 advantage', 'd20 + 5 adv Stealth']) assert.deepEqual(play(typed, 3, 20), [25, '20 + 5', 20, 1], typed);
  assert.deepEqual(play('1d20+1d4 adv', 3, 18, 4), [22, '18 + 4', undefined, 2]);
  assert.deepEqual(play('1d20 dis', 1, 20), [1, '1', 1, 1]);
  assert.deepEqual(play('2d6!', 6, 6, 2, 3), [17, '17', undefined, 4]);
  assert.deepEqual(play('5d10>=7', 7, 6, 10, 1, 8), [3, '3', undefined, 5]);
  assert.deepEqual(play('4dF+1', -1, 0, 1, 1), [2, '1 + 1', undefined, 4]);
  assert.deepEqual(play('d%', 77), [77, '77', undefined, 1]);
});

test('labels and repetitions are told apart from dice', () => {
  const parts = (typed: string) => (({ times, text, label }) => [times, text, label])(read(typed, 6));
  assert.deepEqual(parts('6x 4d6kh3 Ability Scores'), [6, '6x 4d6kh3', 'Ability Scores']);
  assert.deepEqual(parts('1d20+5 # Stealth: again'), [1, '1d20+5', 'Stealth: again']);
  assert.deepEqual(parts('1d20 - sneaking'), [1, '1d20', 'sneaking']);
  assert.deepEqual(parts('1d20 disarm'), [1, '1d20', 'disarm']);
  const [times, text, label] = parts('2x 1d20+5 dis Attack');
  assert.deepEqual(parts(`${text} ${label}`), [times, text, label], 'rolling again is the same roll');
});

test('mistakes are explained, and nothing gets out of hand', () => {
  for (const typed of ['hello', '5+5', '2d6+x', '1d20kh', 'd', '0d6', '1d6.5', '4d6k', '10000d6']) assert.throws(() => read(typed, 6), /Enter dice such as/, typed);
  for (const typed of ['1d1', '1d1001', '1d99999']) assert.throws(() => read(typed, 6), /2 to 1,000 sides/, typed);
  for (const typed of ['101d6', '10x 11d6', '60d6+60d4']) assert.throws(() => read(typed, 6), /up to 100 dice/, typed);
  for (const typed of ['4d6kh5', '4d6dl4', '4d6kh0']) assert.throws(() => read(typed, 6), /doesn't fit 4 dice/, typed);
  for (const typed of ['2d20 adv', '1d6+1d4 adv', '2d20kh1 adv']) assert.throws(() => read(typed, 6), /for a single die/, typed);
  assert.throws(() => read('11x 1d6', 6), /up to 10 times/);
  assert.throws(() => read(`1d6 ${'x'.repeat(80)}`, 6), /80 characters/);
  assert.ok(roll(read('100d2!', 6), (_, to) => to - 1).dice.length <= 200, 'dice that always explode');
  for (let i = 0; i < 300; i++) for (const { value } of roll(read('1d6', 6)).dice) assert.ok(value >= 1 && value <= 6);
});

test('every kind of die can be drawn, and a lot of them', async () => {
  for (const typed of ['1d2+1d4+1d6+1d8+1d10+1d12+1d20+1d100+1dF', '100d6', '10x 10d1000 Many', '1d20']) {
    const plan = read(typed, 6);
    const png = await drawRoll(plan, Array.from({ length: plan.times }, () => roll(plan)), 'Robin', '#f2b84b');
    assert.ok(png.length > 5000 && png.length < 5_000_000, `${typed}: ${png.length}`);
  }
});

test('a roll can be hidden, revealed and repeated, by those who may', async () => {
  const { guild, members } = fakeServer();
  const store = openStore();
  const module = feature('roll');
  const settings = { ...defaults('roll') } as any;
  const run = async (what: any, action?: string[]) => {
    const did: any = {};
    const interaction = {
      member: Object.assign(members['102'], { guild, displayName: 'Robin' }), guild, inCachedGuild: () => true, isButton: () => true,
      options: { getString: () => what.dice ?? null, getBoolean: () => what.hidden ?? null }, message: what.message,
      deferReply: async (m: any) => (did.flags = m.flags), editReply: async (m: any) => (did.reply = m), update: async (m: any) => (did.update = m), followUp: async (m: any) => (did.followUp = m),
    } as any;
    await (action ? module.component!(interaction, { settings, store, guild }, ...action) : module.commands![0].run(interaction, { settings, store }));
    return did;
  };
  const ids = (m: any) => m.components[0].components.map((b: any) => b.data.custom_id);
  const open = await run({ dice: '1d20+5 Stealth: now' });
  assert.deepEqual([open.flags, ids(open.reply)], [undefined, ['roll:again:1d20+5 Stealth: now']]);
  assert.match(open.reply.files[0].description, /^Robin rolled 1d20\+5 for Stealth: now: \d+( \(natural \d+\))? from \d+$/);

  const hidden = await run({ dice: `1d20 ${'x'.repeat(75)}`, hidden: true });
  assert.ok(hidden.flags);
  assert.ok(ids(hidden.reply).every((id: string) => id.length <= 100));
  assert.ok((await run({}, ids(hidden.reply)[0].split(':').slice(1))).flags, 'rolled again, it stays hidden');
  const shown = await run({ message: { components: [{}], attachments: { first: () => ({ url: 'https://cdn.example/roll.png', description: 'Robin rolled' }) } } }, ['reveal']);
  assert.deepEqual([shown.update.components, shown.followUp.files[0].attachment, shown.followUp.flags], [[], 'https://cdn.example/roll.png', undefined]);

  settings.ignoredRoles = ['12'];
  members['102'].roles.cache.set('12', {});
  await assert.rejects(run({ dice: '1d6' }), /permission/);
  await assert.rejects(run({}, ['again', '1d6']), /permission/);
});

test('whatever is typed can be picked, before any example', async () => {
  const offered = async (typed: string) => {
    let found: any[] = [];
    await suggest({ options: { getFocused: () => typed }, respond: async (all: any[]) => void (found = all) } as any);
    return found.map(({ value }) => value);
  };
  assert.deepEqual(await offered('5d6'), ['5d6']);
  assert.deepEqual(await offered('4d6'), ['4d6', '4d6kh3'], 'Enter picks the first');
  assert.deepEqual(await offered('1d20'), ['1d20', '1d20+5 adv', '1d20+5 Stealth']);
  assert.ok((await offered('')).length > 5);
  assert.equal((await offered('x'.repeat(200)))[0].length, 80);
});
