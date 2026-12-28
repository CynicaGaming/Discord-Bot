import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asIfIn, dayIn, minuteIn, nameOfZone, zoneOf, zoneSettings } from '../src/core/zone.ts';
import { openStore, website, zoneIs } from './fake.ts';

test('every time zone has a name of its own, and clocks that can be read both ways', () => {
  const { options } = zoneSettings.timeZone;
  assert.ok(options.length > 300);
  assert.equal(new Set(options.map((o) => o.label)).size, options.length);
  for (const { value, label } of options) {
    assert.match(label, /^UTC$|^[^()]+ \(.+\)$/, value);
    for (const day of [Date.UTC(2026, 0, 15, 12), Date.UTC(2026, 6, 15, 12), Date.UTC(1950, 6, 15, 12)]) {
      const at = asIfIn(value, day);
      assert.equal(minuteIn(value, at), new Date(day).toISOString().slice(0, 16).replace('T', ' '), value);
      assert.equal(dayIn(value, at), new Date(day).toISOString().slice(0, 10), value);
    }
  }
  assert.equal(nameOfZone('America/Los_Angeles'), 'Los Angeles (Pacific Time)');
  assert.ok(options.some((o) => o.label.startsWith('Kolkata ')));
});

test('a server picks its time zone on the website', async () => {
  const { store, logIn, call } = await website();
  const admin = await logIn('101');
  const save = async (timeZone: string) => {
    const { modules } = (await (await call(admin, 'GET', 'servers/1')).json()) as any;
    return (await call(admin, 'PUT', 'servers/1/modules/dashboard', { enabled: true, settings: { ...modules.find((m: any) => m.id === 'dashboard').settings, timeZone } })).status;
  };
  assert.equal(zoneOf(store, '1'), 'UTC');
  assert.equal(await save('America/New_York'), 200);
  assert.equal(zoneOf(store, '1'), 'America/New_York');
  assert.equal(await save('Moon/Base'), 400);
  zoneIs(store, 'Asia/Tokyo', '2');
  assert.deepEqual([zoneOf(store, '1'), zoneOf(store, '2')], ['America/New_York', 'Asia/Tokyo']);
});
