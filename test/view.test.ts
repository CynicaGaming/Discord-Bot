import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feature, website } from './fake.ts';

test('an administrator sees the website as a role would, and can change nothing meanwhile', async () => {
  const { store, guild, call, logIn } = await website();
  store.save('1', feature('levels'), { enabled: true, settings: store.get('1', feature('levels')).settings });
  store.save('1', { id: 'dashboard' }, { enabled: true, settings: { ...store.get('1', { id: 'dashboard', settings: {} } as any).settings, roles: ['11'] } as any });
  const [admin, other, member] = [await logIn('100'), await logIn('101'), await logIn('102')];
  const get = async (who: string, method: string, path: string, body?: any) => { const r = await call(who, method, path, body); return [r.status, (await r.json()) as any] as const; };
  const view = (role: string, who = admin) => get(who, 'POST', 'view', { server: '1', role });

  assert.equal((await view('11', member))[0], 403);
  assert.equal((await view('404'))[0], 400);
  assert.equal((await get(admin, 'POST', 'view', { server: '2', role: '2' }))[0], 403);

  // Without a role: only what is for every member, although this is the owner.
  assert.deepEqual(await view('1'), [200, { hasAccess: false }]);
  const plain = (await get(admin, 'GET', 'me'))[1];
  assert.deepEqual([plain.guilds, plain.lists.length, plain.viewAs], [[], 1, { server: '1', serverName: 'Test Server', role: null }]);
  assert.equal((await get(admin, 'GET', 'servers/1'))[0], 404);
  assert.equal((await get(admin, 'GET', 'page/1/levels'))[0], 200);

  // A role with access has the modules, but neither the settings nor the logs.
  assert.deepEqual(await view('11'), [200, { hasAccess: true }]);
  assert.partialDeepStrictEqual((await get(admin, 'GET', 'me'))[1], { guilds: [{ id: '1', role: 'Dashboard Access' }], viewAs: { role: 'role11' } });
  const seen = (await get(admin, 'GET', 'servers/1'))[1].modules.map((m: any) => m.id);
  assert.ok(seen.includes('levels') && !seen.includes('dashboard'));
  assert.equal((await get(admin, 'GET', 'servers/1/log'))[0], 404);
  const { settings } = store.get('1', feature('levels'));
  const [status, { error }] = await get(admin, 'PUT', 'servers/1/modules/levels', { enabled: false, settings });
  assert.equal(status, 403);
  assert.match(error, /Exit the view/);
  assert.equal(store.get('1', feature('levels')).enabled, true);
  assert.equal((await get(admin, 'POST', 'servers/1/modules/levels/preview', { settings }))[0], 200);
  assert.equal((await get(other, 'GET', 'servers/1/log'))[0], 200, 'nobody else is affected');

  // A role that is deleted ends it.
  const role = guild.roles.cache.get('11');
  guild.roles.cache.delete('11');
  assert.equal((await get(admin, 'GET', 'me'))[1].viewAs, null);
  guild.roles.cache.set('11', role);
  await view('11');
  assert.equal((await get(admin, 'DELETE', 'view'))[0], 200);
  assert.equal((await get(admin, 'GET', 'servers/1/log'))[0], 200);
});
