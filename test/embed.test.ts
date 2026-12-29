import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { dashboard } from '../src/core/dashboard.ts';
import { colorOf } from '../src/core/embed.ts';
import { modules } from '../src/core/modules.ts';
import { customize } from '../src/core/profile.ts';
import { openStore } from '../src/core/store.ts';
import { defaults, feature, website } from './fake.ts';

test('an embed has its own color, or the one of the server', async () => {
  const { store, guild, logIn, call } = await website();
  const admin = await logIn('101');
  assert.deepEqual([colorOf(store, '1'), colorOf(store, '1', '#ff0000')], [0xf2b84b, 0xff0000]);
  const panel = (color: string) => ({ ...defaults('reactionroles'), posts: [{ id: 'p', enabled: true, name: 'Roles', source: 'embed', channel: '21', title: 'Hi', text: '', embedColor: color, options: [] }] });
  const look = async (color: string) => ((await (await call(admin, 'POST', 'servers/1/modules/reactionroles/preview', { settings: panel(color) })).json()) as any);
  const seen: any[] = [];
  const reactionroles: any = feature('reactionroles');
  const { saved } = reactionroles;
  reactionroles.saved = async ({ enabled }: any) => void seen.push(enabled);
  try {
    store.save('1', reactionroles, { enabled: true, settings: defaults('reactionroles') });
    const { modules: pages, embedColor } = (await (await call(admin, 'GET', 'servers/1')).json()) as any;
    assert.equal(embedColor, '#f2b84b');
    const { settings } = pages.find((m: any) => m.id === 'dashboard');
    const save = async (more: object) => (await call(admin, 'PUT', 'servers/1/modules/dashboard', { settings: { ...settings, ...more } })).status;
    assert.equal(await save({ logDays: 20 }), 200);
    assert.deepEqual(seen, []);
    assert.equal(await save({ logDays: 20, embedColor: '#00ff00' }), 200);
    assert.deepEqual(seen, [true], 'what is posted already gets the new color');
    assert.equal(await save({ embedColor: '' }), 400, 'the default itself has to be a color');
  } finally {
    reactionroles.saved = saved;
  }
  assert.equal(colorOf(store, '1'), 0x00ff00);
  assert.equal(guild.id, '1');
  assert.ok(await look(''));
});

test('settings from before there was a default color are brought up to date, once', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bot-')), 'bot.db');
  openStore(path, modules).close();
  const db = new DatabaseSync(path);
  db.exec('PRAGMA user_version = 0');
  const put = (id: string, settings: object) => db.prepare('INSERT OR REPLACE INTO module_state VALUES (?, ?, ?, ?)').run('1', id, 1, JSON.stringify(settings));
  put('quotes', { postColor: '#f2b84b' });
  put('welcome', { joinColor: '#8fdcb0', leaveColor: '#f2b84b' });
  put('tickets', { panels: [{ id: 'a', color: '#f2b84b', types: [] }, { id: 'b', color: '#112233', types: [] }] });
  put('dashboard', { accent: '#f2b84b', botName: 'Tide', botBio: 'Hi' });
  db.close();
  const read = () => {
    const store = openStore(path, modules);
    const of = (module: any) => store.get('1', module).settings as any;
    const { postColor } = of(feature('quotes'));
    const { joinColor, leaveColor } = of(feature('welcome'));
    const found = [postColor, joinColor, leaveColor, of(feature('tickets')).panels.map((p: any) => p.color), of(dashboard).accent, of(customize).botName, of(customize).botBio];
    store.close();
    return found;
  };
  const wanted = ['', '#8fdcb0', '#f2b84b', ['', '#112233'], '#f2b84b', 'Tide', 'Hi'];
  assert.deepEqual(read(), wanted, 'only colors that used to be the start, and nothing else');
  const again = new DatabaseSync(path);
  again.prepare("UPDATE module_state SET settings = ? WHERE module_id = 'quotes'").run(JSON.stringify({ postColor: '#f2b84b' }));
  again.close();
  assert.equal(read()[0], '#f2b84b', 'picked on purpose later, it stays');
});
