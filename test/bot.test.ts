import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PermissionsBitField } from 'discord.js';
import { notice } from '../src/core/embed.ts';
import { FormError } from '../src/core/form.ts';
import { ERROR, handleInteraction, SUCCESS, success } from '../src/core/interactions.ts';
import { commandsOf } from '../src/core/commands.ts';
import { contrast, dashboard } from '../src/core/dashboard.ts';
import type { Fields } from '../src/core/module.ts';
import { broken, modules } from '../src/core/modules.ts';
import { withDefaults } from '../src/core/store.ts';
import { isAllowedUrl } from '../src/core/address.ts';
import { defaults, feature, website, openStore } from './fake.ts';

test('every feature loads, and none depends on another', () => {
  assert.deepEqual(broken, []);
  const imports = (file: string) => [...readFileSync(file, 'utf8').matchAll(/from '(\.[^']+)'/g)].map((m) => m[1]);
  for (const file of globSync('src/modules/**/*.ts')) {
    // Inside its own folder, or something shared.
    for (const path of imports(file)) assert.match(path, /^(\.\/|\.\.\/\.\.\/(core|brand)|\.\.\/\.\.\/\.\.\/test\/fake)/, `${file} imports ${path}`);
  }
  for (const file of globSync('src/{core/*,*}.ts')) {
    for (const path of imports(file)) assert.doesNotMatch(path, /modules\//, `${file} imports ${path}`);
  }
});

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

test('strangers cannot make the bot ask Discord about logins without end', async (t) => {
  const { base, realFetch } = await website();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const attempt = async (from = '1.2.3.4') => (await realFetch(`${base}/callback?code=101&state=x`, { redirect: 'manual', headers: { cookie: 'login=x.', 'x-forwarded-for': `6.6.6.6, ${from}` } })).headers.get('location');
  const answers: (string | null)[] = [];
  for (let i = 0; i < 62; i++) answers.push(await attempt());
  assert.deepEqual([answers.lastIndexOf('/'), answers.indexOf('/?login=failed')], [9, 10]);
  assert.equal(await attempt('1.2.3.5'), '/', 'someone else still gets in');
  assert.equal(await attempt('2001:db8:1:2:3:4:5:6'), '/');
  for (let i = 0; i < 9; i++) await attempt(`2001:db8:1:2:9:9:9:${i}`);
  assert.equal(await attempt('2001:db8:1:2:7::1'), '/?login=failed', 'one home, many addresses');
  let last: string | null = '';
  for (let i = 0; i < 600; i++) last = await attempt(`3.3.${i >> 8}.${i & 255}`);
  assert.equal(last, '/?login=failed', 'and all together have a limit too');
  t.mock.timers.tick(60_000);
  assert.equal(await attempt(), '/', 'a minute later it goes on');
});

test('searching the logs has a limit of its own, which says when to go on', async (t) => {
  const { logIn, call } = await website();
  // The next minute must not begin halfway.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const admin = await logIn('101');
  const search = (q: string) => call(admin, 'GET', `servers/1/log?q=${q}`);
  for (let i = 0; i < 20; i++) assert.equal((await search(`word${i}`)).status, 200);
  assert.equal((await search('word15')).status, 200, 'one that is known costs nothing');
  const refused = await search('another');
  assert.equal(refused.status, 429);
  const { wait } = (await refused.json()) as any;
  assert.ok(wait >= 1 && wait <= 60);
  assert.equal((await call(admin, 'GET', 'servers/1/log')).status, 200, 'the log itself goes on');
});

test('people who were let in can change features, but not who gets in', async () => {
  const { logIn, call, members } = await website();
  const admin = await logIn('101');
  const helper = await logIn('102');
  const share = async (settings: any) =>
    (await call(admin, 'PUT', 'servers/1/modules/dashboard', { enabled: false, settings: { ...defaults(dashboard), ...settings } })).status;
  const servers = async () => ((await (await call(helper, 'GET', 'me')).json()) as any).guilds.map((g: any) => g.id);
  const pages = async (cookie: string) => ((await (await call(cookie, 'GET', 'servers/1')).json()) as any).modules.map((m: any) => m.id);

  assert.equal(await share({ members: ['102'] }), 200);
  assert.deepEqual(await servers(), ['1', '2'], 'without logging in again');
  assert.ok((await pages(admin)).includes('dashboard'));
  assert.ok(!(await pages(helper)).includes('dashboard'));
  assert.equal((await call(helper, 'PUT', 'servers/1/modules/roll', { enabled: true, settings: defaults('roll') })).status, 200);
  assert.equal((await call(helper, 'PUT', 'servers/1/modules/dashboard', { enabled: true, settings: { ...defaults(dashboard), members: ['102', '103'] } })).status, 404);
  const give = await call(helper, 'PUT', 'servers/1/modules/autorole', { enabled: true, settings: { ...defaults('autorole'), roles: ['12'] } });
  assert.match(((await give.json()) as any).error, /Above Your Role/, 'their own rank still limits them');

  await share({ roles: ['11'] });
  assert.equal((await call(helper, 'GET', 'servers/1')).status, 404);
  assert.deepEqual(await servers(), ['2'], 'removed at once');
  members[102].roles.cache.set('11', {});
  assert.equal((await call(helper, 'GET', 'servers/1')).status, 200);
});

test('colors are used once they can be told apart', async () => {
  const { logIn, call } = await website();
  const admin = await logIn('101');
  const save = (settings: any) => call(admin, 'PUT', 'servers/1/modules/dashboard', { settings: { ...defaults(dashboard), ...settings } });
  const theme = async () => ((await (await call(admin, 'GET', 'servers/1')).json()) as any).theme;
  assert.equal(await theme(), null);
  assert.equal((await save({ colors: true, accent: '#203040', background: '#14242c' })).status, 400);
  assert.equal((await save({ colors: true, accent: '#0044cc', background: '#ffffff' })).status, 200);
  assert.deepEqual(await theme(), { accent: '#0044cc', background: '#ffffff' });
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
});

test('changes from other websites are refused, and floods are slowed', async () => {
  const { logIn, call, store } = await website();
  const admin = await logIn('101');
  const body = { enabled: true, settings: { sides: 6 } };
  assert.equal((await call(admin, 'PUT', 'servers/1/modules/roll', body, 'https://evil.example')).status, 403);
  assert.equal(store.get('1', feature('roll')).enabled, false);
  const statuses = await Promise.all(Array.from({ length: 130 }, () => call(admin, 'GET', 'me').then((r) => r.status)));
  assert.ok(statuses.includes(429));
});

test('saving stores settings and publishes commands', async () => {
  const { logIn, call, store, guild } = await website();
  const admin = await logIn('101');
  assert.equal((await call(admin, 'PUT', 'servers/1/modules/roll', { enabled: true, settings: { ...defaults('roll'), sides: 20 } })).status, 200);
  assert.deepEqual(store.get('1', feature('roll')), { enabled: true, settings: { ...defaults('roll'), sides: 20 } });
  assert.deepEqual(guild.commands.published, [['roll']]);
});

test('bad settings are refused with a reason', async () => {
  const { logIn, call } = await website();
  const admin = await logIn('101');
  const save = async (id: string, settings: any, enabled = true) => {
    const response = await call(admin, 'PUT', `servers/1/modules/${id}`, { enabled, settings });
    return response.ok ? 'ok' : ((await response.json()) as any).error;
  };
  const greet = { ...defaults('welcome'), channel: '21' };
  assert.equal(await save('welcome', greet), 'ok');
  assert.match(await save('welcome', { ...greet, channel: null }), /Announcement Channel must be selected before turning this on\./);
  assert.equal(await save('welcome', { ...greet, channel: null }, false), 'ok', 'an unfinished setup can be saved while off');
  assert.match(await save('welcome', { ...greet, channel: '22' }), /can't post in #channel22.*View Channel/);
  assert.match(await save('welcome', { ...greet, joinText: ' ' }), /^Join: Message can't be empty/);
  assert.match(await save('welcome', { ...greet, joinText: 'x'.repeat(1501) }), /at most 1500/);
  assert.match(await save('welcome', { ...greet, joinColor: 'red; x' }), /color/);
  assert.match(await save('welcome', { ...greet, cardImage: 'made-up' }), /is no longer available\. Upload it again/);
  for (const sides of [1, 1001, 2.5, '6', null]) assert.match(await save('roll', { sides }), /whole number/);
  assert.match(await save('roll', null), /Settings are missing\./);
});

test('what a hidden switch would show is hidden too, and not required', async () => {
  const { logIn, call } = await website();
  const admin = await logIn('101');
  const save = async (application: boolean) => {
    const fields = (feature('tickets').settings as any).panels.fields;
    const ticket = { ...withDefaults(fields.types.fields, { name: 'Support', application, approvedMessage: '' } as any) };
    const panels = [{ ...withDefaults(fields, { channel: '21' } as any), types: [ticket] }];
    const response = await call(admin, 'PUT', 'servers/1/modules/tickets', { enabled: true, settings: { ...defaults('tickets'), panels } });
    return response.ok ? 'ok' : ((await response.json()) as any).error;
  };
  assert.match(await save(true), /Approval Message can't be empty/);
  assert.equal(await save(false), 'ok');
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
  const commands = modules.flatMap((m) => (m.commands ?? []).map((c) => c.data.name));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(commands).size, commands.length);
  for (const m of [...modules, dashboard]) {
    const check = (fields: Fields, parent: Fields = {}) => {
      for (const field of Object.values(fields)) {
        for (const showIf of [field.showIf ?? []].flat()) {
          if (typeof showIf === 'string') assert.ok(['toggle', 'text'].includes(fields[showIf]?.type));
          else assert.equal(('parent' in showIf ? parent[showIf.parent] : fields[showIf.field])?.type, typeof showIf.is[0] === 'boolean' ? 'toggle' : 'choice');
        }
        if (field.partOf) assert.ok(field.partOf in fields);
        if (field.type === 'list') check(field.fields, fields);
      }
    };
    check(m.settings);
  }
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

test('files are packed, and not sent again while they stay the same', async () => {
  const { base, realFetch } = await website();
  const first = await realFetch(`${base}/style.css`);
  assert.equal(first.headers.get('content-encoding'), 'gzip');
  assert.match(await first.text(), /--accent/);
  const again = await realFetch(`${base}/style.css`, { headers: { 'if-none-match': `W/${first.headers.get('etag')}` } });
  assert.equal(again.status, 304);
  assert.equal((await realFetch(`${base}/icon.svg`)).headers.get('content-type'), 'image/svg+xml');
  assert.equal((await realFetch(`${base}/sans.woff2`)).headers.get('content-encoding'), null);
});

test('only people the settings mention can be looked up by id', async () => {
  const { logIn, call, store, guild } = await website();
  const admin = await logIn('101');
  guild.members.cache ??= new Map();
  store.save('1', { id: 'dashboard' }, { enabled: true, settings: { members: ['102'] } });
  const names = (await (await call(admin, 'GET', 'servers/1/members?ids=102,555')).json()) as any[];
  assert.deepEqual(names.map((n) => n.id), ['102']);
});

test('settings are read once, and nobody can change the copy everyone shares', () => {
  const store = openStore();
  const roll = feature('roll');
  const { settings } = store.get('1', roll);
  assert.equal(store.get('1', roll).settings, settings);
  assert.throws(() => (settings.sides = 1), TypeError);
  store.save('1', roll, { enabled: true, settings: { sides: 20 } });
  assert.deepEqual(store.get('1', roll), { enabled: true, settings: { ...defaults('roll'), sides: 20 } });
});

test('the front page gets every module, and no two keys look alike', async () => {
  const { base, realFetch } = await website();
  const { modules: shown } = (await (await realFetch(`${base}/api/brand`)).json()) as any;
  assert.deepEqual(shown.map((m: any) => m.id), modules.map((m) => m.id));
  assert.deepEqual(Object.keys(shown[0]).sort(), ['commands', 'description', 'id', 'look', 'name'], 'nothing about any server');
  // Without a color of its own, a module would be as yellow as the website.
  assert.deepEqual(shown.filter((m: any) => m.look?.hue === undefined).map((m: any) => m.id), []);
  const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  shown.forEach((m: any, i: number) => shown.slice(0, i).forEach((o: any) => assert.ok(apart(m.look.hue, o.look.hue) >= 10, `${m.name} and ${o.name} look the same`)));
  // They stand next to each other in the sidebar.
  shown.slice(1).forEach((m: any, i: number) => assert.ok(apart(m.look.hue, shown[i].look.hue) >= 20, `${m.name} looks like ${shown[i].name}`));
  for (const { look } of shown) for (const path of look?.icon ?? []) assert.match(path, /^[Mm][\dMmLlHhVvCcSsQqTtAaZz .,-]+$/);
});

test('the website lists every command, with its options', () => {
  const of = (id: string) => commandsOf(feature(id));
  assert.deepEqual(of('birthdays').map((c) => c.name), ['/birthday set', '/birthday remove', '/birthday view', '/birthday list']);
  assert.deepEqual(of('birthdays')[0].options.map((o) => [o.name, o.required]), [['month', true], ['day', true]]);
  assert.deepEqual(of('levels').map((c) => c.name), ['/rank', '/leaderboard']);
  assert.equal(of('quotes').at(-1)!.name, 'Apps > Quote');
  assert.deepEqual(of('starboard'), []);
  for (const m of modules) assert.doesNotMatch(m.description, /\/[a-z]/, `${m.id}: its commands are listed already`);
  // Settings in a tab of that name would end up among them.
  for (const m of modules) if (m.commands?.length) assert.ok(!Object.values(m.settings as Fields).some((f) => f.tab === 'Commands'), `${m.id}: the Commands tab is only for the list`);
});

test('commands say who they are for with a shield, and what is optional with brackets, not with words', () => {
  const shielded = modules.flatMap((m) => commandsOf(m).flatMap((c) => [...(c.isShielded ? [c.name] : []), ...c.options.filter((o) => o.isShielded).map((o) => `${c.name} ${o.name}`)]));
  assert.deepEqual(shielded.filter((name) => !name.startsWith('/ticket ')), ['/event create', '/event skip', '/event cancel', '/event delete', '/giveaway start', '/giveaway pick', '/giveaway end', '/giveaway cancel', '/giveaway delete', '/warn', '/timeout', '/untimeout', '/kick', '/ban', '/unban', '/purge messages', '/purge member', '/lock', '/unlock', '/slowmode', '/history', '/poll start', '/poll end', '/poll delete', '/quote edit', '/quote delete']);
  assert.deepEqual(commandsOf(feature('tickets')).filter((c) => !c.isShielded).map((c) => c.name), ['/ticket open', '/ticket close']);
  assert.ok(shielded.includes('/ticket open member'));
  for (const m of modules) {
    for (const c of commandsOf(m)) for (const text of [c.description, ...c.options.map((o) => o.description)]) assert.doesNotMatch(text, /staff|optional|required|only|if empty|🛡|[()]|\.$/i, c.name);
  }
});

test('a reason is only shown as optional while it is', () => {
  const module = feature('moderation');
  const reasons = (requireReason: boolean) => commandsOf(module, { ...withDefaults(module.settings, {}), requireReason }).map((c) => c.options.find((o) => o.name === 'reason')?.required).filter((required) => required !== undefined);
  assert.deepEqual(reasons(false), [false, false, false, false, false, false, false]);
  assert.deepEqual(reasons(true), [true, true, false, true, true, false, false]);
});

test('errors are private embeds with a title, wherever they come from', async () => {
  const store = openStore();
  const said: any[] = [];
  const ask = (more: any) => handleInteraction({ guild: { id: '1', name: 'Test' }, guildId: '1', isMessageComponent: () => true, isModalSubmit: () => false, isRepliable: () => true, customId: 'test:go', reply: async (m: any) => said.push(m), ...more } as any, [{ id: 'test', name: 'Test Module', settings: {}, component: async (i: any) => { throw i.error; } } as any], store);
  await ask({});
  store.save('1', { id: 'test' } as any, { enabled: true, settings: {} });
  await ask({ error: new FormError('Enter a number.', 'Invalid Number') });
  await ask({ error: new Error('secret detail') });
  await ask({ customId: 'gone:go' });
  assert.deepEqual(said.map(({ embeds: [e], flags, content }) => [e.data.title, e.data.color, flags, content]), ['Not Installed', 'Invalid Number', 'Something Went Wrong', 'No Longer Available'].map((title) => [title, ERROR, 64, undefined]));
  assert.ok(!JSON.stringify(said).includes('secret detail'));
});

test('confirmations are green, and take the place of the question and its buttons', () => {
  const { content, components, embeds: [embed] } = success('Quote Deleted', 'Quote 2 was deleted.');
  assert.deepEqual([content, components, embed.data], ['', [], { color: SUCCESS, title: 'Quote Deleted', description: 'Quote 2 was deleted.' }]);
});

test('a notice has the color of the server, and says where a private message is from', () => {
  const store = openStore();
  store.save('1', { id: 'dashboard' } as any, { enabled: true, settings: { embedColor: '#112233' } });
  assert.partialDeepStrictEqual(notice(store, '1', 'Hello', { from: { name: 'Test' } }).embeds[0].data, { color: 0x112233, description: 'Hello', footer: { text: 'Sent from Test' } });
  assert.equal(notice(store, '1', 'Hello', { title: 'Greeting' }).embeds[0].data.title, 'Greeting');
});
