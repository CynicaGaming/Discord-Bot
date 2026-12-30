import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { after, before, test } from 'node:test';
import { defaults, feature, openStore, website } from '../../../test/fake.ts';
import { sso } from './data.ts';
import { check, isRedirect } from './settings.ts';

const [ADMIN, MEMBER] = ['100', '102'];
const BACK = 'https://photos.example.com/callback';
const APP = 'aaaaaaaaaaaa';
const app = (more: any = {}) => ({ id: APP, enabled: true, name: 'Photos', redirects: BACK, allowedRoles: [], ignoredRoles: [], groups: [], accounts: [], ...more });

before(() => void (process.env.PUBLIC_URL = 'http://localhost'));
after(() => void delete process.env.PUBLIC_URL);

async function scene(more: any = {}) {
  const w = await website();
  const save = (changes: any = {}, enabled = true) => w.store.save('1', feature('sso'), { enabled, settings: { ...defaults('sso'), apps: [app(changes)] } });
  save(more);
  for (const [id, m] of Object.entries(w.members) as any) Object.assign(m, { guild: w.guild, displayName: `Name ${id}`, displayAvatarURL: () => 'https://x.y/a.png', user: { ...m.user, id, username: `user${id}`, bot: false } });
  const find = async ({ user }: any) => w.members[user] ?? Promise.reject(Object.assign(new Error('Unknown Member'), { code: 10007 }));
  w.guild.members.fetch = find;
  w.guild.members.cache = new Map(Object.entries(w.members));
  const { clientId } = sso(w.store).clientOf('1', APP);
  const secret = sso(w.store).newSecret('1', APP);
  const verifier = 'v'.repeat(50);
  const ask = (changes: Record<string, string | null> = {}) => {
    const all = { client_id: clientId, redirect_uri: BACK, response_type: 'code', scope: 'openid profile', state: 'st&te', nonce: 'n1', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...changes };
    return w.realFetch(`${w.base}/sso/1/authorize?${new URLSearchParams(Object.entries(all).filter((e): e is [string, string] => e[1] !== null))}`, { redirect: 'manual' });
  };
  const request = async (changes?: any) => (await ask(changes)).headers.get('location')!.replace('/#', '');
  /** Logs in up to the code the app gets. */
  const codeFor = async (cookie: string, changes?: any) => {
    const { to, error } = (await (await w.call(cookie, 'POST', await request(changes))).json()) as any;
    return to ? new URL(to) : error;
  };
  const trade = async (code: string, changes: Record<string, string> = {}, headers: any = {}) => {
    const response = await w.realFetch(`${w.base}/sso/1/token`, { method: 'POST', headers, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: BACK, code_verifier: verifier, client_id: clientId, client_secret: secret, ...changes }) });
    return { status: response.status, body: (await response.json()) as any };
  };
  const claims = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  return { ...w, save, clientId, secret, ask, request, codeFor, trade, claims };
}

test('an app learns who logged in, and can check that it is true', async () => {
  const s = await scene({ groups: [{ id: 'b', name: 'photo-admins', roles: ['12'] }, { id: 'c', name: 'viewers', roles: ['11'] }] });
  const cookie = await s.logIn(MEMBER);
  s.members[MEMBER].roles.cache.set('12', {});
  const found = (await (await s.realFetch(`${s.base}/sso/1/.well-known/openid-configuration`)).json()) as any;
  assert.partialDeepStrictEqual(found, { issuer: 'http://localhost/sso/1', token_endpoint: 'http://localhost/sso/1/token' });

  const path = await s.request();
  assert.match(path, /^sso\/1\/[\w-]{43}$/);
  assert.equal((await s.call('', 'GET', path)).status, 401, 'they log in to the website first');
  assert.partialDeepStrictEqual(await (await s.call(cookie, 'GET', path)).json(), { app: 'Photos', host: 'photos.example.com', isKnown: false });
  const to = await s.codeFor(cookie);
  assert.deepEqual([to.origin + to.pathname, to.searchParams.get('state'), to.searchParams.get('iss')], [BACK, 'st&te', 'http://localhost/sso/1']);
  assert.partialDeepStrictEqual(await (await s.call(cookie, 'GET', await s.request())).json(), { isKnown: true }, 'asked once');

  const { status, body } = await s.trade(to.searchParams.get('code')!);
  assert.equal(status, 200);
  const claims = s.claims(body.id_token);
  assert.partialDeepStrictEqual(claims, { iss: 'http://localhost/sso/1', aud: s.clientId, nonce: 'n1', sub: MEMBER, preferred_username: 'user102', email: '102@users.localhost', email_verified: false, groups: ['photo-admins'] });
  const { keys } = (await (await s.realFetch(`${s.base}/sso/1/keys`)).json()) as any;
  assert.deepEqual(Object.keys(keys[0]).sort(), ['alg', 'e', 'kid', 'kty', 'n', 'use'], 'nothing private');
  const [head, payload, signature] = body.id_token.split('.');
  assert.ok(verify('RSA-SHA256', Buffer.from(`${head}.${payload}`), createPublicKey({ key: keys[0], format: 'jwk' }), Buffer.from(signature, 'base64url')));

  const info = (token: string) => s.realFetch(`${s.base}/sso/1/userinfo`, { headers: { authorization: `Bearer ${token}` } });
  assert.partialDeepStrictEqual(await (await info(body.access_token)).json(), { sub: MEMBER, groups: ['photo-admins'] });
  assert.equal((await info('x')).status, 401);
  s.save({ ignoredRoles: ['12'] });
  assert.equal((await info(body.access_token)).status, 401, 'a role that is not allowed anymore counts at once');
});

test('a code works once, for the app that asked, with its secret', async () => {
  const s = await scene();
  const cookie = await s.logIn(MEMBER);
  const code = async (more?: any) => (await s.codeFor(cookie, more)).searchParams.get('code')!;
  const used = await code();
  assert.equal((await s.trade(used)).status, 200);
  assert.deepEqual((await s.trade(used)).body, { error: 'invalid_grant' });
  assert.deepEqual(await s.trade(await code(), { client_secret: 'wrong' }), { status: 401, body: { error: 'invalid_client' } });
  assert.equal((await s.trade(await code(), { client_secret: '' })).status, 401);
  assert.deepEqual((await s.trade(await code(), { redirect_uri: 'https://evil.example' })).body, { error: 'invalid_grant' });
  assert.deepEqual((await s.trade(await code(), { code_verifier: 'x' })).body, { error: 'invalid_grant' });
  const basic = { authorization: `Basic ${Buffer.from(`${s.clientId}:${s.secret}`).toString('base64')}` };
  const bare = { code_challenge: null, code_challenge_method: null };
  assert.equal((await s.trade(await code(bare), { client_id: '', client_secret: '', code_verifier: '' }, basic)).status, 200);
  assert.deepEqual((await s.trade(await code(bare))).body, { error: 'invalid_grant' }, 'the challenge was removed');
  const late = await code();
  delete s.members[MEMBER];
  assert.deepEqual((await s.trade(late)).body, { error: 'invalid_grant' }, 'they left in the meantime');
  s.save({}, false);
  assert.equal((await s.ask()).status, 404, 'uninstalled');
});

test('nobody is sent to an address that is not in the settings', async () => {
  const s = await scene();
  for (const redirect_uri of ['https://evil.example', `${BACK}/x`, `${BACK}?a=1`, '', 'javascript:alert(1)']) {
    const response = await s.ask({ redirect_uri });
    assert.deepEqual([response.status, response.headers.get('location')], [400, null], redirect_uri);
  }
  assert.equal((await s.ask({ client_id: 'x' })).status, 400);
  for (const [changes, error] of [[{ response_type: 'token' }, 'unsupported_response_type'], [{ scope: 'profile' }, 'invalid_scope'], [{ code_challenge_method: 'plain' }, 'invalid_request'], [{ prompt: 'none' }, 'interaction_required']] as const) {
    const to = new URL((await s.ask(changes)).headers.get('location')!);
    assert.deepEqual([to.origin, to.searchParams.get('error'), to.searchParams.get('state')], ['https://photos.example.com', error, 'st&te']);
  }
  const cookie = await s.logIn(MEMBER);
  const path = await s.request();
  assert.equal((await s.call(cookie, 'POST', path, undefined, 'https://evil.example')).status, 403, 'another website cannot agree for them');
  assert.equal((await s.call(cookie, 'GET', path.replace('sso/1', 'sso/2'))).status, 404);
  assert.ok(['http://10.0.0.5:2283/x', 'app.photos:///callback'].every(isRedirect));
  assert.ok(!['javascript:alert(1)', 'data:text/html,x', 'file:///x', '/callback', 'https://a.example/#x', 'https://me@a.example'].some(isRedirect));
});

test('only allowed members get in, and only administrators set it up', async () => {
  const s = await scene({ allowedRoles: ['12'] });
  const [member, admin] = await Promise.all([MEMBER, ADMIN].map(s.logIn));
  const rejected = (await (await s.call(member, 'GET', await s.request())).json()) as any;
  assert.partialDeepStrictEqual(rejected, { isRejected: true });
  assert.match(rejected.cancel, /error=access_denied/);
  assert.partialDeepStrictEqual(await (await s.call(member, 'POST', await s.request())).json(), { isRejected: true });
  s.members[MEMBER].roles.cache.set('12', {});
  assert.ok((await s.codeFor(member)).searchParams.has('code'));
  s.members[MEMBER].pending = true;
  assert.partialDeepStrictEqual(await (await s.call(member, 'GET', await s.request())).json(), { isRejected: true });

  // Someone with access to the dashboard, who isn't an administrator.
  s.store.save('1', { id: 'dashboard' } as any, { enabled: true, settings: { members: [MEMBER] } });
  const seen = (await (await s.call(member, 'GET', 'servers/1')).json()) as any;
  assert.ok(seen.modules.length > 5 && !seen.modules.some((m: any) => m.id === 'sso'));
  assert.equal((await s.call(member, 'PUT', 'servers/1/modules/sso', { enabled: true, settings: defaults('sso') })).status, 404);
  assert.equal((await s.call(member, 'GET', 'page/1/sso')).status, 404);
  assert.equal((await s.call(member, 'POST', `page/1/sso/${APP}/secret`)).status, 404);
  const { secret } = (await (await s.call(admin, 'POST', `page/1/sso/${APP}/secret`)).json()) as any;
  assert.ok(sso(s.store).isSecret('1', APP, secret) && !sso(s.store).isSecret('1', APP, s.secret), 'the old one is over');
  assert.ok(!JSON.stringify(await (await s.call(admin, 'GET', 'page/1/sso')).json()).includes(secret));
});

test('nobody gets the name of someone else, whatever they call themselves', () => {
  const store = openStore();
  const { nameFor, keep } = sso(store);
  const one = { id: APP, accounts: [{ id: 'x', member: ['1'], username: 'Bryant', email: 'b@example.com' }] } as any;
  const name = (id: string, username: string, a = one) => nameFor('1', a, { id, username }).username;
  assert.deepEqual(nameFor('1', one, { id: '1', username: 'whatever' }), { username: 'Bryant', email: 'b@example.com' });
  assert.equal(name('20001234', 'bryant'), 'bryant-1234', 'an account that is linked');
  assert.equal(name('20005678', 'admin'), 'admin-5678');
  assert.equal(name('3', 'mia'), 'mia');
  assert.equal(name('3', 'renamed'), 'mia', 'it stays the same');
  assert.equal(name('20009999', 'Mia'), 'Mia-9999', 'a name that was given up in Discord');
  const linked = { id: APP, accounts: [...one.accounts, { id: 'y', member: ['4'], username: 'mia', email: '' }] } as any;
  assert.equal(name('4', 'zoe', linked), 'mia');
  assert.notEqual(name('3', 'mia', linked), 'mia', 'the account belongs to who it was linked to');
  keep('1', []);
  assert.equal(name('5', 'mia'), 'mia');
});

test('mistakes in the settings are explained', () => {
  const save = (more: any) => () => check({ apps: [app(more)] } as any);
  const account = (member: string[], username: string, email = '') => ({ id: username, member, username, email });
  save({ accounts: [account(['1'], 'a'), account(['2'], 'b')] })();
  assert.throws(save({ redirects: `${BACK}\nphotos/callback` }), /Photos: "photos\/callback" isn't a valid redirect URL/);
  assert.throws(save({ accounts: [account([], 'a')] }), /Select one member/);
  assert.throws(save({ accounts: [account(['1'], 'a'), account(['2'], 'A')] }), /linked twice/);
  assert.throws(save({ accounts: [account(['1'], 'a'), account(['1'], 'b')] }), /linked twice/);
  assert.throws(save({ groups: [{ id: 'g', name: 'x', roles: [] }] }), /at least one role/);
});
