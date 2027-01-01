import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withDefaults } from '../../core/store.ts';
import { feature, openStore, website } from '../../../test/fake.ts';
import { build } from './publish.ts';

const EMBED = { title: '', text: '', color: '', url: '', image: '', thumbnail: '', fields: [], author: '', authorIcon: '', footer: '', footerIcon: '' };
const POST = { enabled: true, name: 'Rules', channel: '21', notify: 'nobody', roles: [], text: 'Hello', embeds: [], links: [] };
const gone = () => Promise.reject(Object.assign(new Error('Unknown Message'), { code: 10008 }));

async function setUp() {
  const site = await website();
  const admin = await site.logIn('100');
  const messages = new Map<string, any>();
  const did: string[] = [];
  let next = 0;
  const open = (channel: any) => {
    channel.permissionsFor = site.guild.channels.cache.get('21').permissionsFor;
    channel.send = async (m: any) => { const id = `m${++next}`; messages.set(id, m); did.push(`send ${channel.id} ${id}`); return { id }; };
    channel.messages = {
      edit: async (id: string, m: any) => (messages.has(id) ? (messages.set(id, m), did.push(`edit ${id}`), { id }) : gone()),
      delete: async (id: string) => (messages.delete(id) ? void did.push(`delete ${id}`) : gone()),
    };
  };
  for (const id of ['21', '22']) open(site.guild.channels.cache.get(id));
  const save = async (posts: any[], enabled = true) => {
    const r = await site.call(admin, 'PUT', 'servers/1/modules/embeds', { enabled, settings: { posts } });
    return [r.status, (await r.json()) as any] as const;
  };
  return { ...site, admin, messages, did, save };
}

test('messages are posted once, then edited, moved and deleted with the settings', async () => {
  const t = await setUp();
  const [status, { settings }] = await t.save([POST, { ...POST, name: 'Draft', enabled: false }]);
  assert.equal(status, 200);
  const [rules, draft] = settings.posts;
  assert.deepEqual(t.did.splice(0), ['send 21 m1']);
  await t.save([{ ...rules, text: 'Changed' }, draft]);
  assert.deepEqual([t.did.splice(0), t.messages.get('m1').content], [['edit m1'], 'Changed']);
  await t.save([{ ...rules, channel: '22' }, { ...draft, enabled: true }]);
  assert.deepEqual(t.did.splice(0), ['delete m1', 'send 22 m2', 'send 21 m3']);
  t.messages.delete('m2');
  await t.save([{ ...rules, channel: '22' }, draft]);
  assert.deepEqual(t.did.splice(0), ['delete m3', 'send 22 m4'], 'deleted in Discord, so it is posted again');
  await t.save([{ ...rules, channel: '22' }], false);
  assert.deepEqual(t.did, [], 'uninstalling leaves them alone');
  await t.save([]);
  assert.deepEqual(t.did, ['delete m4']);
});

test('a message that could not be deleted is neither forgotten nor posted twice', async () => {
  const t = await setUp();
  const [, { settings: { posts: [rules] } }] = await t.save([POST]);
  const channel = t.guild.channels.cache.get('21');
  const { delete: remove } = channel.messages;
  channel.messages.delete = async () => Promise.reject(new Error('503'));
  t.did.length = 0;
  assert.match((await t.save([{ ...rules, channel: '22' }]))[1].warning, /failed: Rules/);
  assert.deepEqual(t.did, []);
  channel.messages.delete = remove;
  await t.save([{ ...rules, channel: '22' }]);
  assert.deepEqual(t.did, ['delete m1', 'send 22 m2']);
});

test('what Discord would refuse is refused first, with the place', async () => {
  const t = await setUp();
  for (const [bad, why] of [
    [{ text: '' }, /Message 1: Enter a message, or add an embed/],
    [{ embeds: [EMBED] }, /Embed 1 is empty/],
    [{ embeds: [{ ...EMBED, text: 'x', image: 'javascript:alert(1)' }] }, /Image Link must start/],
    [{ embeds: [{ ...EMBED, text: 'x', url: 'https://a.b' }] }, /needs a title/],
    [{ embeds: [{ ...EMBED, text: 'x'.repeat(3500) }, { ...EMBED, text: 'x'.repeat(3500) }] }, /7,000 characters/],
    [{ links: [{ label: 'Go', url: 'example.com' }] }, /Button 1: Link must start/],
  ] as [any, RegExp][]) {
    const [status, { error }] = await t.save([{ ...POST, ...bad }]);
    assert.equal(status, 400);
    assert.match(error, why);
  }
  assert.deepEqual(t.did, []);
});

test('only who is picked is notified, whatever the text says', () => {
  const store = openStore();
  const of = (more: any) => build(store, '1', { ...withDefaults((feature('embeds').settings as any).posts.fields, { ...POST, text: '@everyone <@&12>', ...more }), id: 'a' } as any);
  assert.deepEqual(of({}).allowedMentions, { parse: [] });
  assert.partialDeepStrictEqual(of({ notify: 'roles', roles: ['11'] }), { content: '<@&11>\n@everyone <@&12>', allowedMentions: { roles: ['11'] } });
  assert.partialDeepStrictEqual(of({ notify: 'here' }), { content: '@here\n@\u200beveryone <@\u200b&12>', allowedMentions: { parse: ['everyone'] } });
  const links = Array.from({ length: 7 }, (_, i) => ({ id: `${i}`, label: `${i}`, url: 'https://a.b' }));
  assert.deepEqual(of({ links }).components.map((r) => r.components.length), [5, 2]);
});

test('the preview has every embed', async () => {
  const t = await setUp();
  const r = await t.call(t.admin, 'POST', 'servers/1/modules/embeds/preview', { settings: { posts: [{ ...POST, embeds: [{ ...EMBED, title: 'One' }, { ...EMBED, author: 'Two' }] }] }, focus: 0 });
  assert.partialDeepStrictEqual(await r.json(), [{ label: 'Rules', channel: '21', embed: { title: 'One' }, moreEmbeds: [{ author: { name: 'Two' } }] }]);
});
