import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dashboard } from '../src/core/dashboard.ts';
import { modules } from '../src/core/modules.ts';
import { isStaff, staffOf } from '../src/core/staff.ts';
import { openStore as open } from '../src/core/store.ts';
import { defaults, fakeServer, feature, openStore, staffIs, website } from './fake.ts';

test('administrators and the staff roles are staff', () => {
  const { members } = fakeServer();
  const store = openStore();
  assert.deepEqual([isStaff(store, members[100]), isStaff(store, members[102])], [true, false]);
  members[102].roles.cache.set('12', {});
  staffIs(store, ['12']);
  assert.equal(isStaff(store, members[102]), true);
});

test('only the dashboard has staff roles, and changing them takes effect at once', async (t) => {
  for (const { id, settings } of modules) assert.ok(!('staff' in settings), id);
  const { logIn, call, store } = await website();
  const tickets = feature('tickets');
  const told: any[] = [];
  t.mock.method(tickets as any, 'staffChanged', async ({ store }: any, guild: any) => void told.push(staffOf(store, guild.id)));
  const admin = await logIn('101');
  const save = (cookie: string, staff: string[]) => call(cookie, 'PUT', 'servers/1/modules/dashboard', { settings: { ...defaults(dashboard), members: ['102'], staff } });
  await save(admin, ['11']);
  assert.deepEqual(told, [], 'tickets are off');
  store.save('1', tickets, { enabled: true, settings: defaults('tickets') });
  await save(admin, ['12']);
  await save(admin, ['12']);
  assert.deepEqual(told, [['12']], 'and only when they changed');
  assert.equal((await save(await logIn('102'), ['13'])).status, 404, 'someone who was let in cannot make themselves staff');
});

test('staff roles picked in the modules move to the dashboard, and nobody gains access to tickets', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bot-')), 'bot.db');
  const before = open(path, modules);
  const put = (guild: string, saved: Record<string, any>) => {
    for (const [id, settings] of Object.entries(saved)) before.save(guild, { id }, { enabled: true, settings });
  };
  const panels = [{ id: 'p', types: [] }];
  put('1', { tickets: { staff: ['11'], panels, transcripts: true }, tempvoice: { staff: ['12'] }, suggestions: { staff: ['13'] }, dashboard: { log: '21' } });
  put('2', { tickets: { staff: [], panels, transcripts: true }, tempvoice: { staff: ['12'] } });
  put('3', { tickets: { staff: [], panels: [], transcripts: true }, tempvoice: { staff: ['12'] }, suggestions: { staff: ['12', '13'] } });
  put('4', { suggestions: { staff: ['13'] }, dashboard: { staff: ['14'] } });
  put('5', { levels: { base: 1 } });
  before.close();
  for (let start = 0; start < 2; start++) {
    const store = open(path, modules);
    assert.deepEqual(['1', '2', '3', '4', '5'].map((id) => staffOf(store, id)), [['11'], [], ['12', '13'], ['14'], []]);
    assert.equal(store.get('1', dashboard).settings.log, '21', 'the rest stays');
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM module_state WHERE module_id <> 'dashboard' AND json_type(settings, '$.staff') IS NOT NULL").get()!.n, 0);
    store.close();
  }
});
