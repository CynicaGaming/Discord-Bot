import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forgetHook } from '../../core/hook.ts';
import { withDefaults } from '../../core/store.ts';
import { feature, handleInteraction, openStore, website } from '../../../test/fake.ts';
import { build } from './publish.ts';
import { upgrade } from './settings.ts';

const EMBED = { title: '', text: '', color: '', url: '', image: '', thumbnail: '', fields: [], author: '', authorIcon: '', footer: '', footerIcon: '' };
const POST = { enabled: true, name: 'Rules', channel: '21', asMember: false, notify: 'nobody', roles: [], text: 'Hello', embeds: [], links: [] };
const BUTTON = { label: 'Go', emoji: '', kind: 'link', url: '', reply: '', color: '1' };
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
  // Webhooks only know their own messages, as in Discord.
  const addHook = (channel: any) => {
    const own = new Set<string>();
    const mine = (id: string) => own.has(id) && messages.has(id);
    return {
      owner: { id: '999' }, token: 'x',
      send: async (m: any) => { const sent = await channel.send(m); own.add(sent.id); did[did.length - 1] = `${m.username} ${channel.id} ${sent.id}`; return sent; },
      editMessage: async (id: string, m: any) => (mine(id) ? (messages.set(id, m), did.push(`hook edit ${id}`), { id }) : gone()),
      deleteMessage: async (id: string) => (mine(id) ? (messages.delete(id), void did.push(`hook delete ${id}`)) : gone()),
    };
  };
  for (const id of ['21', '22']) {
    const channel: any = site.guild.channels.cache.get(id);
    Object.assign(channel, { client: { user: { id: '999' } }, fetchWebhooks: async () => [], createWebhook: async () => addHook(channel) });
    forgetHook(id);
  }
  for (const id of ['21', '22']) open(site.guild.channels.cache.get(id));
  const save = async (posts: any[], enabled = true, who = admin) => {
    const r = await site.call(who, 'PUT', 'servers/1/modules/embeds', { enabled, settings: { posts } });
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
    [{ embeds: [{ ...EMBED, text: 'x', image: 'javascript:alert(1)' }] }, /Image must start/],
    [{ embeds: [{ ...EMBED, text: 'x'.repeat(3500) }, { ...EMBED, text: 'x'.repeat(3500) }] }, /7,000 characters/],
    [{ embeds: [{ ...EMBED, title: 'x', url: 'a.b' }] }, /Title Link must start/],
    [{ embeds: [{ ...EMBED, title: 'x', url: `https://a.b/${'x'.repeat(500)}` }] }, /Title Link/],
    [{ links: [{ ...BUTTON, url: 'example.com' }] }, /Button 1: Link must start/],
  ] as [any, RegExp][]) {
    const [status, { error }] = await t.save([{ ...POST, ...bad }]);
    assert.equal(status, 400);
    assert.match(error, why);
  }
  assert.deepEqual(t.did, []);
});

test('only who is picked is notified, whatever the text says', () => {
  const store = openStore();
  const of = (more: any) => build(store, { id: '1', emojis: { cache: new Map() } } as any, { ...withDefaults((feature('embeds').settings as any).posts.fields, { ...POST, text: '@everyone <@&12>', ...more }), id: 'a' } as any);
  assert.deepEqual(of({}).allowedMentions, { parse: [] });
  assert.partialDeepStrictEqual(of({ notify: 'roles', roles: ['11'] }), { content: '<@&11>\n@everyone <@&12>', allowedMentions: { roles: ['11'] } });
  assert.partialDeepStrictEqual(of({ notify: 'here' }), { content: '@here\n@\u200beveryone <@\u200b&12>', allowedMentions: { parse: ['everyone'] } });
  assert.equal(of({ embeds: [EMBED, { ...EMBED, text: 'x', url: 'https://a.b' }] }).embeds.length, 1, 'an empty one is left out');
  const links = Array.from({ length: 7 }, (_, i) => ({ ...BUTTON, id: `${i}`, label: `${i}`, url: 'https://a.b' }));
  assert.deepEqual(of({ links }).components.map((r) => r.components.length), [5, 2]);
});

test('the preview has every embed', async () => {
  const t = await setUp();
  const r = await t.call(t.admin, 'POST', 'servers/1/modules/embeds/preview', { settings: { posts: [{ ...POST, embeds: [{ ...EMBED, title: 'One' }, { ...EMBED, author: 'Two' }] }] }, focus: 0 });
  assert.partialDeepStrictEqual(await r.json(), [{ label: 'Rules', channel: '21', embed: { title: 'One' }, moreEmbeds: [{ author: { name: 'Two' } }] }]);
});

test('a message can have the name of who posts it, and keeps it when someone else edits it', async () => {
  const t = await setUp();
  const other = await t.logIn('101');
  const MINE = { ...POST, asMember: true };
  const [, { settings: { posts: [mine] } }] = await t.save([MINE]);
  assert.deepEqual(t.did.splice(0), ['user100 21 m1']);
  const look = async (who: string, posts: any[]) => ((await (await t.call(who, 'POST', 'servers/1/modules/embeds/preview', { settings: { posts }, focus: 0 })).json()) as any)[0].as?.name;
  assert.deepEqual([await look(other, [mine]), await look(other, [MINE]), await look(other, [{ ...mine, asMember: false }])], ['user100', 'user101', undefined]);
  await t.save([{ ...mine, text: 'New' }], true, other);
  assert.deepEqual([t.did.splice(0), t.messages.get('m1').content], [['hook edit m1'], 'New']);
  await t.save([{ ...mine, asMember: false }]);
  assert.deepEqual(t.did.splice(0), ['hook delete m1', 'send 21 m2']);
  await t.save([mine], true, other);
  assert.deepEqual(t.did.splice(0), ['delete m2', 'user101 21 m3']);
  await t.save([{ ...mine, channel: '22' }]);
  assert.deepEqual(t.did.splice(0), ['hook delete m3', 'user100 22 m4']);
  // Someone deletes the webhook in the channel's settings. Its message stays, and is not posted a second time.
  forgetHook('22');
  await t.save([{ ...mine, channel: '22', text: 'Newer' }]);
  assert.deepEqual(t.did.splice(0), ['delete m4', 'user100 22 m5']);
  assert.deepEqual([...t.messages.keys()], ['m5']);
  await t.save([]);
  assert.deepEqual(t.did, ['hook delete m5']);
});

test('a button that replies has a color, and answers only whoever clicked it', async () => {
  const t = await setUp();
  const links = [{ ...BUTTON, kind: 'reply', reply: 'Friday at 8', color: '4', emoji: '🎉' }, { ...BUTTON, url: 'https://a.b' }];
  await t.save([{ ...POST, links }]);
  const [red, link] = t.messages.get('m1').components[0].toJSON().components;
  assert.partialDeepStrictEqual([red, link], [{ style: 4, emoji: { name: '🎉' } }, { style: 5, url: 'https://a.b' }]);
  const said: any[] = [];
  const click = () => handleInteraction({ customId: red.custom_id, guild: t.guild, guildId: '1', member: t.members[102], user: { id: '102' }, inCachedGuild: () => true, isMessageComponent: () => true, isModalSubmit: () => false, isRepliable: () => true, reply: async (m: any) => void said.push(m) }, [feature('embeds')], t.store);
  await click();
  assert.deepEqual([said[0].embeds[0].data.description, said[0].flags], ['Friday at 8', 64]);
  await t.save([]);
  await click();
  assert.match(said[1].content || said[1].embeds[0].data.description, /was removed/);
});

test('messages saved with the first version keep their sender', () => {
  assert.deepEqual(upgrade({ posts: [{ name: 'a', sender: 'member' }, { name: 'b', sender: 'bot' }] }), { posts: [{ name: 'a', asMember: true }, { name: 'b' }] });
  assert.deepEqual(upgrade({}), {});
});

test('an empty message is not posted, and says so', async () => {
  const t = await setUp();
  const [, { settings: { posts: [post] }, warning }] = await t.save([{ ...POST, text: '', embeds: [EMBED] }]);
  assert.match(warning, /empty, so they aren't posted: Rules/);
  assert.deepEqual(t.did, []);
  await t.save([{ ...post, text: 'Hello' }]);
  await t.save([post]);
  assert.deepEqual(t.did, ['send 21 m1', 'delete m1']);
});
