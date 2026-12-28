import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { ChannelType, Collection, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { createCanvas } from '@napi-rs/canvas';
import { CARD } from '../src/card.ts';
import type { Field } from '../src/module.ts';
import autorole from '../src/modules/autorole.ts';
import { modules } from '../src/modules/index.ts';
import welcome, { fill } from '../src/modules/welcome.ts';
import { openStore } from '../src/store.ts';
import { createWeb, isAllowedUrl } from '../src/web.ts';

// ---------- A small stand-in for a Discord server ----------

const { Administrator, ManageRoles, SendMessages } = PermissionFlagsBits;

function fakeServer() {
  const guild: any = { id: '1', name: 'Test Server', memberCount: 1204, ownerId: '100', icon: null, available: true };
  const role = (id: string, position: number, permissions = 0n, managed = false) => ({
    id, name: `role${id}`, position, managed, guild, hexColor: '#000000',
    permissions: new PermissionsBitField(permissions),
    get editable() { return !managed && position < 50; },
    comparePositionTo: (other: any) => position - other.position,
  });
  const roles = [
    role('1', 0),
    role('11', 10),
    role('12', 40),
    role('13', 5, SendMessages | ManageRoles),
    role('14', 60),
    role('15', 6, 0n, true),
  ];
  guild.roles = { cache: new Collection(roles.map((r) => [r.id, r])) };
  const member = (id: string, permissions: bigint, highest: any) => {
    const given: string[] = [];
    return {
      id, guild, given, pending: false,
      user: {
        id, bot: false, displayName: `user${id}`, toString: () => `<@${id}>`,
        displayAvatarURL: () => 'http://127.0.0.1:1/none.png',
      },
      permissions: new PermissionsBitField(permissions),
      roles: { highest, cache: new Map(), add: async (ids: string[]) => given.push(...ids) },
    };
  };
  const members: Record<string, any> = {
    100: member('100', Administrator, roles[1]),
    101: member('101', Administrator, roles[2]),
    102: member('102', SendMessages, roles[1]),
  };
  guild.members = {
    me: { permissions: new PermissionsBitField(PermissionsBitField.All) },
    fetch: async (id: string) => members[id] ?? Promise.reject(new Error('Unknown Member')),
  };
  const channel = (id: string, allowed: bigint) => ({
    id, name: `channel${id}`, type: ChannelType.GuildText, parent: null, rawPosition: 0,
    isTextBased: () => true, isSendable: () => true,
    permissionsFor: () => new PermissionsBitField(allowed),
    sent: [] as any[],
    async send(message: any) { this.sent.push(message); },
  });
  guild.channels = {
    cache: new Collection([['21', channel('21', PermissionsBitField.All)], ['22', channel('22', 0n)]] as [string, any][]),
  };
  guild.commands = { published: [] as string[][], async set(c: any[]) { this.published.push(c.map((x) => x.name)); } };
  return { guild, members };
}

// ---------- Website ----------

const png = createCanvas(CARD.width, CARD.height).toBuffer('image/png');

/** Runs the website against a fake Discord login, where the login code is the user's id. */
async function website() {
  const { guild, members } = fakeServer();
  const store = openStore(':memory:');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).startsWith('http://discord.fake/')) return realFetch(url, init);
    if (String(url).endsWith('/oauth2/token')) return Response.json({ access_token: init.body.get('code') });
    const id = init.headers.authorization.slice(7);
    return String(url).endsWith('/guilds')
      ? Response.json([
          { id: '1', name: 'Test Server', icon: null, owner: false, permissions: id === '102' ? '0' : '8' },
          { id: '2', name: 'Elsewhere', icon: null, owner: true, permissions: '0' },
        ])
      : Response.json({ id, username: `user${id}`, global_name: null, avatar: null });
  }) as typeof fetch;
  const client: any = {
    options: { rest: { api: 'http://discord.fake' } },
    application: { id: '999' },
    guilds: { cache: new Collection([['1', guild]]) },
    generateInvite: () => 'https://discord.com/invite',
  };
  const server = createWeb(client, store, { publicUrl: 'http://localhost', clientSecret: 'secret' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  after(() => {
    server.close();
    globalThis.fetch = realFetch;
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function logIn(id: string) {
    const start = await realFetch(`${base}/login?to=1`, { redirect: 'manual' });
    const state = new URL(start.headers.get('location')!).searchParams.get('state');
    const cookie = start.headers.getSetCookie()[0].split(';')[0];
    const done = await realFetch(`${base}/callback?code=${id}&state=${state}`, { redirect: 'manual', headers: { cookie } });
    assert.equal(done.headers.get('location'), '/#1');
    return done.headers.getSetCookie().find((c) => c.startsWith('session='))!.split(';')[0];
  }
  const call = (cookie: string, method: string, path: string, body?: any, origin = 'http://localhost') =>
    realFetch(`${base}/api/${path}`, {
      method,
      headers: { cookie, origin },
      body: body instanceof Uint8Array ? (body as any) : body && JSON.stringify(body),
    });
  return { base, realFetch, store, guild, members, logIn, call };
}

const defaults = (module: any) => openStore(':memory:').get('1', module).settings;

test('only current administrators reach a server', async () => {
  const { base, realFetch, members, logIn, call } = await website();
  assert.equal((await call('', 'GET', 'servers/1')).status, 401);
  assert.equal((await call('session=guess', 'GET', 'servers/1')).status, 401);

  const outsider = await logIn('102');
  assert.equal((await call(outsider, 'GET', 'servers/1')).status, 404);
  assert.equal((await call(outsider, 'PUT', 'servers/1/modules/roll', { enabled: true, settings: { sides: 6 } })).status, 404);
  const listed: any = await (await call(outsider, 'GET', 'me')).json();
  assert.deepEqual(listed.guilds.map((g: any) => g.id), ['2'], 'only servers they administer are listed');

  const admin = await logIn('101');
  assert.equal((await call(admin, 'GET', 'servers/1')).status, 200);
  assert.equal((await call(admin, 'GET', 'servers/2')).status, 404, 'a server without the bot');
  members[101].permissions = new PermissionsBitField(0n);
  assert.equal((await call(admin, 'GET', 'servers/1')).status, 404, 'losing Administrator takes effect at once');

  await call(outsider, 'POST', 'logout');
  assert.equal((await call(outsider, 'GET', 'me')).status, 401);

  const forged = await realFetch(`${base}/callback?code=101&state=made-up`, { redirect: 'manual', headers: { cookie: 'login=other.' } });
  assert.ok(!forged.headers.getSetCookie().some((c) => c.startsWith('session=')), 'a login started elsewhere is refused');
  assert.equal((await realFetch(`${base}/..%2fsrc/index.ts`)).status, 404);
});

test('changes from other websites are refused, and floods are slowed', async () => {
  const { logIn, call, store } = await website();
  const admin = await logIn('101');
  const body = { enabled: true, settings: { sides: 6 } };
  assert.equal((await call(admin, 'PUT', 'servers/1/modules/roll', body, 'https://evil.example')).status, 403);
  assert.equal(store.get('1', modules.find((m) => m.id === 'roll')!).enabled, false);
  const statuses = await Promise.all(Array.from({ length: 130 }, () => call(admin, 'GET', 'me').then((r) => r.status)));
  assert.ok(statuses.includes(429));
});

test('saving stores settings and publishes commands', async () => {
  const { logIn, call, store, guild } = await website();
  const admin = await logIn('101');
  assert.equal((await call(admin, 'PUT', 'servers/1/modules/roll', { enabled: true, settings: { sides: 20 } })).status, 200);
  assert.deepEqual(store.get('1', modules.find((m) => m.id === 'roll')!), { enabled: true, settings: { sides: 20 } });
  assert.deepEqual(guild.commands.published, [['roll']]);
});

test('bad settings are refused with a reason', async () => {
  const { logIn, call } = await website();
  const admin = await logIn('101');
  const save = async (id: string, settings: any, enabled = true) => {
    const response = await call(admin, 'PUT', `servers/1/modules/${id}`, { enabled, settings });
    return response.ok ? 'ok' : ((await response.json()) as any).error;
  };
  const greet = { ...defaults(welcome), channel: '21' };
  assert.equal(await save('welcome', greet), 'ok');
  assert.match(await save('welcome', { ...greet, channel: null }), /Channel must be picked/);
  assert.equal(await save('welcome', { ...greet, channel: null }, false), 'ok', 'an unfinished setup can be saved while off');
  assert.match(await save('welcome', { ...greet, channel: '22' }), /can't post in #channel22.*View Channel/);
  assert.match(await save('welcome', { ...greet, message: ' ' }), /Message can't be empty/);
  assert.match(await save('welcome', { ...greet, message: 'x'.repeat(1501) }), /at most 1500/);
  assert.match(await save('welcome', { ...greet, embedColor: 'red; x' }), /color/);
  assert.match(await save('welcome', { ...greet, cardImage: 'made-up' }), /upload it again/);
  assert.match(await save('welcome', { ...greet, goodbye: true }), /Channel must be picked/);
  for (const sides of [1, 1001, 2.5, '6', null]) assert.match(await save('roll', { sides }), /whole number/);
  assert.match(await save('roll', null), /missing/);
});

test("auto roles can't hand out power, or roles above the admin", async () => {
  const { logIn, call, store } = await website();
  const save = async (cookie: string, roles: any) => {
    const response = await call(cookie, 'PUT', 'servers/1/modules/autorole', { enabled: true, settings: { ...defaults(autorole), roles } });
    return response.ok ? ((await response.json()) as any).settings.roles : ((await response.json()) as any).error;
  };
  const admin = await logIn('101');
  assert.deepEqual(await save(admin, ['11', '11', 'gone']), ['11']);
  assert.match(await save(admin, ['13']), /Moderator Powers/);
  assert.match(await save(admin, ['14']), /Above The Bot/);
  assert.match(await save(admin, ['15']), /Managed By An App/);
  assert.match(await save(admin, ['12']), /Above Your Role/);
  const owner = await logIn('100');
  assert.deepEqual(await save(owner, ['12']), ['12'], 'the owner is above every role');
  assert.deepEqual(await save(admin, ['12', '11']), ['12', '11'], 'a role the owner picked may stay');
  assert.deepEqual(store.get('1', autorole).settings.roles, ['12', '11']);
});

test('uploads must be a PNG of the exact size, and unused ones are deleted', async () => {
  const { logIn, call, store } = await website();
  const admin = await logIn('101');
  const upload = (body: Uint8Array, key = 'cardImage') => call(admin, 'POST', `servers/1/modules/welcome/images/${key}`, body);
  assert.equal((await upload(createCanvas(5000, 5000).toBuffer('image/png'))).status, 400);
  assert.equal((await upload(Buffer.from('<svg onload=alert(1)>'.repeat(9)))).status, 400);
  assert.equal((await upload(png, 'message')).status, 404);
  const first = ((await (await upload(png)).json()) as any).value;
  assert.ok(store.image('1', first));
  assert.equal(store.image('2', first), undefined, "one server can't use another's image");
  const other = createCanvas(CARD.width, CARD.height);
  other.getContext('2d').fillRect(0, 0, 9, 9);
  await upload(other.toBuffer('image/png'));
  assert.equal(store.image('1', first), undefined);
  assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024)).catch(() => ({ status: 413 }))).status, 413);
});

test('preview shows every message, and Send Test posts them', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const settings = { ...defaults(welcome), channel: '21', embed: true, embedTitle: 'Hi {user}', card: true, goodbye: true, goodbyeChannel: '21' };
  const messages: any = await (await call(admin, 'POST', 'servers/1/modules/welcome/preview', { settings })).json();
  assert.deepEqual(messages.map((m: any) => m.label), ['Welcome', 'Goodbye']);
  assert.equal(messages[0].embed.description, 'Welcome to Test Server, <@101>!');
  assert.equal(messages[0].embed.title, 'Hi user101', 'a title shows the name, not a mention');
  assert.match(messages[0].image, /^data:image\/png;base64,iVBOR/);
  assert.equal(guild.channels.cache.get('21').sent.length, 0);
  await call(admin, 'PUT', 'servers/1/modules/welcome', { enabled: true, settings });
  assert.equal((await call(admin, 'POST', 'servers/1/modules/welcome/test')).status, 200);
  assert.equal(guild.channels.cache.get('21').sent.length, 2);
});

// ---------- Features ----------

const run = (module: any, event: string, settings: any, store: any, ...args: any[]) =>
  module.events[event]({ settings: { ...defaults(module), ...settings }, store }, ...args);

test('welcome only notifies the new member, and a refused private message is ignored', async () => {
  const { guild, members } = fakeServer();
  const store = openStore(':memory:');
  members[102].user.send = async () => Promise.reject(new Error('Cannot send messages to this user'));
  await run(welcome, 'guildMemberAdd', { channel: '21', message: '@everyone hi {user}', dm: true }, store, members[102]);
  const [message] = guild.channels.cache.get('21').sent;
  assert.equal(message.content, '@everyone hi <@102>');
  assert.deepEqual(message.allowedMentions, { users: ['102'] });
  await run(welcome, 'guildMemberAdd', { channel: '21', ping: false }, store, members[102]);
  assert.deepEqual(guild.channels.cache.get('21').sent[1].allowedMentions, { users: [] });
});

test('auto roles wait for the rules, then for the delay, and survive a restart', async (t) => {
  const { guild, members } = fakeServer();
  const store = openStore(':memory:');
  const member = members[102];
  const settings = { roles: ['11', '13', 'gone'], botRoles: ['12'], delay: 5 };
  store.save('1', autorole, { enabled: true, settings });
  const client: any = { guilds: { cache: new Map([['1', guild]]) } };
  t.mock.timers.enable({ apis: ['Date'], now: 0 });

  member.pending = true;
  await run(autorole, 'guildMemberAdd', settings, store, member);
  t.mock.timers.setTime(60 * 60_000);
  await autorole.tick!(client, store);
  assert.deepEqual(member.given, [], 'nothing before the rules are accepted');

  member.pending = false;
  await run(autorole, 'guildMemberUpdate', settings, store, member, member);
  await autorole.tick!(client, store);
  assert.deepEqual(member.given, [], 'nothing before the delay is over');
  t.mock.timers.setTime(66 * 60_000);
  await autorole.tick!(client, store);
  await autorole.tick!(client, store);
  assert.deepEqual(member.given, ['11'], 'given once, without the role that has gained powers');

  await run(autorole, 'guildMemberUpdate', settings, store, member, member);
  assert.deepEqual(member.given, ['11'], 'a later change to the member gives nothing');

  members[101].user.bot = true;
  await run(autorole, 'guildMemberAdd', settings, store, members[101]);
  assert.deepEqual(members[101].given, ['12']);
});

test('the website runs on HTTPS, or on HTTP inside a home network', () => {
  for (const url of ['https://bot.example.com', 'http://10.0.0.10:8090', 'http://192.168.1.5', 'http://172.16.0.2:80', 'http://localhost:8080']) {
    assert.ok(isAllowedUrl(url), url);
  }
  for (const url of ['http://bot.example.com', 'http://8.8.8.8', 'http://172.32.0.1', 'http://10.0.0.10.evil.com', 'http://10.0.0.1@evil.com', 'https://bot.example.com/path', 'bot.example.com']) {
    assert.ok(!isAllowedUrl(url), url);
  }
});

test('module ids, command names and showIf keys are sound', () => {
  const ids = modules.map((m) => m.id);
  const commands = ['settings', ...modules.flatMap((m) => (m.commands ?? []).map((c) => c.data.name))];
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(commands).size, commands.length);
  for (const m of modules) {
    for (const field of Object.values<Field>(m.settings)) {
      if (field.showIf) assert.equal(m.settings[field.showIf]?.type, 'toggle');
    }
  }
});

test('settings saved by an older version keep working', () => {
  const store = openStore(':memory:');
  store.save('1', welcome, { enabled: true, settings: { channel: '9', message: 'Hi', ping: false } });
  const { enabled, settings } = store.get('1', welcome);
  assert.ok(enabled);
  assert.deepEqual([settings.channel, settings.message, settings.ping, settings.card], ['9', 'Hi', false, false]);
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
