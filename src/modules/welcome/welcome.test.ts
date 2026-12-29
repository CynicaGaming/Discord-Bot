import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { AuditLogEvent } from 'discord.js';
import { cases } from '../../core/cases.ts';
import { defaults, fakeServer, feature, openStore, run, website } from '../../../test/fake.ts';
import { fill } from '../../core/fill.ts';
import { CARD } from './card.ts';
import { patience } from './index.ts';

patience.ms = 20;

const png = createCanvas(CARD.width, CARD.height).toBuffer('image/png');

test('welcome only notifies the new member, and a refused private message is ignored', async () => {
  const { guild, members } = fakeServer();
  const store = openStore();
  members[102].user.send = async () => Promise.reject(new Error('Cannot send messages to this user'));
  await run('welcome', 'guildMemberAdd', { channel: '21', joinText: '@everyone hi {user}', dm: true }, store, members[102]);
  const [message] = guild.channels.cache.get('21').sent;
  assert.equal(message.content, '@everyone hi <@102>');
  assert.deepEqual(message.allowedMentions, { users: ['102'] });
  const embed = async (joinText: string) => {
    await run('welcome', 'guildMemberAdd', { channel: '21', joinType: 'embed', joinText }, store, members[102]);
    return guild.channels.cache.get('21').sent.at(-1).content;
  };
  assert.deepEqual([await embed('Hi {user}'), await embed('Hi {username}')], ['<@102>', undefined], 'a tag in an embed only notifies from above it');
});

test('preview shows every message, and Send Test posts them', async () => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  const settings = { ...defaults('welcome'), channel: '21', joinType: 'embed', joinTitle: 'Hi {user}', joinThumbnail: 'https://cdn.discordapp.com/{username}.png', joinImage: 'nope', joinFooter: '{count}', card: true, dm: true, ban: true, banText: '{username}: {reason}, by {moderator}' };
  const messages: any = await (await call(admin, 'POST', 'servers/1/modules/welcome/preview', { settings })).json();
  assert.deepEqual(messages.map((m: any) => m.label), ['Join Message', 'Private Message', 'Ban Message']);
  assert.equal(messages[0].embed.description, 'Welcome to Test Server, <@101>!');
  assert.equal(messages[0].embed.title, 'Hi user101', 'a title shows the name, not a mention');
  assert.deepEqual([messages[0].embed.thumbnail.url, messages[0].embed.image.url, messages[0].embed.footer.text], ['https://cdn.discordapp.com/user101.png', 'attachment://welcome.png', '1,204']);
  assert.equal(messages[2].content, 'user101: Breaking the rules, by Moderator');
  assert.match(messages[0].image, /^data:image\/png;base64,iVBOR/);
  const inTab = async (tab: string) => ((await (await call(admin, 'POST', 'servers/1/modules/welcome/preview', { settings, tab })).json()) as any).map((m: any) => m.label);
  assert.deepEqual([await inTab('General'), await inTab('Join'), await inTab('Kick')], [['Join Message', 'Private Message', 'Ban Message'], ['Join Message', 'Private Message'], ['Kick Message (Off)']], 'a tab shows its own message, on or off');
  assert.equal(guild.channels.cache.get('21').sent.length, 0);
  await call(admin, 'PUT', 'servers/1/modules/welcome', { enabled: true, settings: { ...settings, dm: false } });
  assert.equal((await call(admin, 'POST', 'servers/1/modules/welcome/test', {})).status, 200);
  assert.equal(guild.channels.cache.get('21').sent.length, 2);
  await call(admin, 'POST', 'servers/1/modules/welcome/test', { tab: 'Join' });
  assert.equal(guild.channels.cache.get('21').sent.length, 3, 'in a tab, only the message of that tab is sent');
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
  for (const size of [9, 19, 29, 39]) {
    assert.ok(store.image('1', first), 'the last few stay, since a page can have more than one that is not saved yet');
    const other = createCanvas(CARD.width, CARD.height);
    other.getContext('2d').fillRect(0, 0, size, size);
    await upload(other.toBuffer('image/png'));
  }
  assert.equal(store.image('1', first), undefined);
  assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024)).catch(() => ({ status: 413 }))).status, 413);
});

/** A server where 102 leaves, or is sent away by someone. */
function setup(more: any) {
  const { guild, members } = fakeServer();
  const store = openStore();
  guild.client = { user: { id: '999' }, users: { fetch: async (id: string) => members[id]?.user ?? { id, displayName: 'The Bot' } } };
  const settings = { channel: '21', leave: true, kick: true, ban: true, kickText: '{username} kicked by {moderator}: {reason}', banText: '{username} banned by {moderator}: {reason}', ...more };
  const leave = () => run('welcome', 'guildMemberRemove', settings, store, members[102]);
  const audit = (action: AuditLogEvent, executorId = '101', reason: string | null = null) => run('welcome', 'guildAuditLogEntryCreate', settings, store, { action, targetId: '102', executorId, reason }, guild);
  return { store, leave, audit, said: () => guild.channels.cache.get('21').sent.splice(0).map((m: any) => m.content) };
}

test('leaving, being kicked and being banned each have a message, and only that one is posted', async () => {
  const t = setup({});
  await t.leave();
  assert.deepEqual(t.said(), ['user102 has left the server.']);
  // Discord reports these in either order.
  await Promise.all([t.leave(), t.audit(AuditLogEvent.MemberKick, '101', 'Spam')]);
  assert.deepEqual(t.said(), ['user102 kicked by user101: Spam']);
  await t.audit(AuditLogEvent.MemberBanAdd);
  await t.leave();
  assert.deepEqual(t.said(), ['user102 banned by user101: No reason given']);
  await t.audit(AuditLogEvent.MemberBanRemove);
  assert.deepEqual(t.said(), []);

  const quiet = setup({ kick: false });
  await Promise.all([quiet.leave(), quiet.audit(AuditLogEvent.MemberKick)]);
  assert.deepEqual(quiet.said(), [], 'a kick that is not announced does not look like leaving');
});

test('what the bot did itself is credited to whoever was behind it', async () => {
  const t = setup({});
  const posting = t.audit(AuditLogEvent.MemberBanAdd, '999', 'user101: Raid');
  cases(t.store).add('1', 'ban', { id: '102', displayName: 'user102' }, { id: '101', displayName: 'user101' }, 'Raid');
  await posting;
  assert.deepEqual(t.said(), ['user102 banned by user101: Raid']);
  await t.audit(AuditLogEvent.MemberKick, '999', 'Something else');
  assert.deepEqual(t.said(), ['user102 kicked by The Bot: Something else'], 'the record of the ban says nothing about this kick');
});

test('Welcome Messages become Announcements, with what they said', () => {
  const store = openStore();
  const read = (settings: any) => {
    store.save('1', feature('welcome'), { enabled: true, settings });
    const { enabled, settings: now } = store.get('1', feature('welcome')) as any;
    assert.ok(enabled);
    return now;
  };
  const first = read({ channel: '9', message: 'Hi', ping: false });
  assert.deepEqual([first.channel, first.join, first.joinText, first.joinType, first.ping, first.card, first.leave, first.kick], ['9', true, 'Hi', 'plain', undefined, false, false, false]);
  assert.equal(read({ channel: '9', ping: false }).joinText, 'Welcome to {server}, {username}!', 'whoever was not notified still is not');
  assert.equal(read({ join: true, joinText: 'Yo {user}', ping: false }).joinText, 'Yo {username}');
  assert.equal(read({ join: true, joinText: 'Yo {user}', ping: true }).joinText, 'Yo {user}');
  const last = read({ channel: '9', message: 'Hi', embed: true, embedTitle: 'T', embedColor: '#123456', dm: true, dmMessage: 'psst', goodbye: true, goodbyeChannel: '8', goodbyeMessage: 'Bye' });
  assert.deepEqual([last.joinType, last.joinTitle, last.joinColor, last.joinThumbnail, last.dmMessage, last.leave, last.leaveText], ['embed', 'T', '#123456', '', 'psst', true, 'Bye']);
  assert.equal(read({ ...last, join: false }).join, false, 'only once');
});

test('placeholders are filled once and unknown ones are left alone', () => {
  assert.equal(fill('{user} in {server} {nope}', { user: '$&', server: '{user}' }), '$& in {user} {nope}');
});
