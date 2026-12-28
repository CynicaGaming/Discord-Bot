import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { defaults, fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';
import { CARD } from './card.ts';
import { fill } from '../../core/fill.ts';

const png = createCanvas(CARD.width, CARD.height).toBuffer('image/png');

test('welcome only notifies the new member, and a refused private message is ignored', async () => {
  const { guild, members } = fakeServer();
  const store = openStore();
  members[102].user.send = async () => Promise.reject(new Error('Cannot send messages to this user'));
  await run('welcome', 'guildMemberAdd', { channel: '21', message: '@everyone hi {user}', dm: true }, store, members[102]);
  const [message] = guild.channels.cache.get('21').sent;
  assert.equal(message.content, '@everyone hi <@102>');
  assert.deepEqual(message.allowedMentions, { users: ['102'] });
  await run('welcome', 'guildMemberAdd', { channel: '21', ping: false }, store, members[102]);
  assert.deepEqual(guild.channels.cache.get('21').sent[1].allowedMentions, { users: [] });
});

test('preview shows every message, and Send Test posts them', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const settings = { ...defaults('welcome'), channel: '21', embed: true, embedTitle: 'Hi {user}', card: true, goodbye: true, goodbyeChannel: '21' };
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

test('settings saved by an older version keep working', () => {
  const store = openStore();
  store.save('1', feature('welcome'), { enabled: true, settings: { channel: '9', message: 'Hi', ping: false } });
  const { enabled, settings } = store.get('1', feature('welcome'));
  assert.ok(enabled);
  assert.deepEqual([settings.channel, settings.message, settings.ping, settings.card], ['9', 'Hi', false, false]);
});

test('placeholders are filled once and unknown ones are left alone', () => {
  assert.equal(fill('{user} in {server} {nope}', { user: '$&', server: '{user}' }), '$& in {user} {nope}');
});
