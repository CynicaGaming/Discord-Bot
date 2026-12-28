import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { Collection, PermissionsBitField } from 'discord.js';
import { modules } from '../src/modules/index.ts';
import roll from '../src/modules/roll.ts';
import welcome, { fill } from '../src/modules/welcome.ts';
import { editForm, handleSettings, homeView, moduleView, readForm } from '../src/settings.ts';
import { openStore } from '../src/store.ts';

const json = (view: { components: { toJSON(): any }[] }) => view.components.map((c) => c.toJSON());

test('module ids and command names are unique, and forms fit in Discord', () => {
  const ids = modules.map((m) => m.id);
  const commands = ['settings', ...modules.flatMap((m) => (m.commands ?? []).map((c) => c.data.name))];
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(commands).size, commands.length);
  const store = openStore(':memory:');
  json(homeView('1', store));
  for (const m of modules) {
    json(moduleView(m, store.get('1', m)));
    assert.ok(editForm(m, store.get('1', m), () => true).toJSON().components.length <= 5);
  }
});

test('settings are kept per server, on top of defaults', () => {
  const store = openStore(':memory:');
  store.save('1', welcome, { enabled: true, settings: { channel: '9' } });
  assert.deepEqual(store.get('1', welcome), {
    enabled: true,
    settings: { channel: '9', message: 'Welcome to {server}, {user}!', ping: true },
  });
  assert.equal(store.get('2', welcome).enabled, false);
});

test("a module can't be turned on until its channel is set", () => {
  const store = openStore(':memory:');
  const state = store.get('1', welcome);
  assert.equal(json(moduleView(welcome, state))[0].components[0].disabled, true);
  state.settings.channel = '9';
  assert.equal(json(moduleView(welcome, state))[0].components[0].disabled, false);
});

test('bad form values are rejected', () => {
  const submit = (value: string) => readForm(roll, { fields: { getTextInputValue: () => value } } as any);
  assert.deepEqual(submit(' 20 '), { sides: 20 });
  for (const bad of ['', 'abc', '1', '1001', '2.5']) assert.throws(() => submit(bad), /whole number/);

  const pick = (permissions: bigint) =>
    readForm(welcome, {
      fields: {
        getSelectedChannels: () => new Collection([['9', {}]]),
        getTextInputValue: () => 'hi',
        getCheckbox: () => false,
      },
      guild: {
        members: { me: {} },
        channels: { cache: new Map([['9', { permissionsFor: () => new PermissionsBitField(permissions) }]]) },
      },
    } as any);
  assert.throws(() => pick(0n), /can't post/);
  assert.deepEqual(pick(PermissionsBitField.All), { channel: '9', message: 'hi', ping: false });
});

test('turning a module on saves it and publishes its command; other members are refused', async () => {
  const store = openStore(':memory:');
  const published: string[][] = [];
  const replies: any[] = [];
  const click = (permissions: bigint) =>
    ({
      customId: 'settings:on:roll',
      memberPermissions: new PermissionsBitField(permissions),
      guild: { id: '1', commands: { set: async (c: any[]) => published.push(c.map((x) => x.name)) } },
      isChatInputCommand: () => false,
      isMessageComponent: () => true,
      isModalSubmit: () => false,
      isStringSelectMenu: () => false,
      deferUpdate: async () => {},
      editReply: async (r: any) => replies.push(r),
      reply: async (r: any) => replies.push(r),
    }) as any;

  await handleSettings(click(0n), store);
  assert.match(replies[0].content, /Manage Server/);
  assert.equal(store.get('1', roll).enabled, false);

  await handleSettings(click(PermissionsBitField.Flags.ManageGuild), store);
  assert.equal(store.get('1', roll).enabled, true);
  assert.deepEqual(published, [['roll']]);
});

test('placeholders are filled once and unknown ones are left alone', () => {
  assert.equal(fill('{user} in {server} {nope}', { user: '$&', server: '{user}' }), '$& in {user} {nope}');
});

// The updater on the NAS relies on this to refuse a version that can't start.
test('the bot starts, up to needing a token', { timeout: 30_000 }, async () => {
  const bot = spawn(process.execPath, ['src/index.ts'], {
    env: { ...process.env, DISCORD_TOKEN: '', DATABASE_PATH: ':memory:' },
  });
  let output = '';
  bot.stderr.on('data', (chunk) => {
    output += chunk;
    // It then waits before exiting, so stop it here.
    if (output.includes('Check DISCORD_TOKEN')) bot.kill();
  });
  await once(bot, 'close');
  assert.match(output, /Check DISCORD_TOKEN/);
});
