import assert from 'node:assert/strict';
import { beforeEach, test, type TestContext } from 'node:test';
import { PermissionsBitField } from 'discord.js';
import { defaults, fakeServer, feature, logTo, openStore, website } from '../../../test/fake.ts';
import { kick } from './kick.ts';
import { isPublic, webAddress } from '../../core/outside.ts';
import { bluesky } from './bluesky.ts';
import { readFeed } from './feed.ts';
import { rss, source } from './rss.ts';
import { inBatches, Refused, type Post } from './sites.ts';
import { twitch } from './twitch.ts';
import { SITES, state, watch } from './watch.ts';
import { youtube } from './youtube.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const KEYS = SITES.flatMap((site) => site.keys);
const alert = (more: object) => ({ enabled: true, account: 'luna', channel: '21', notify: 'nobody', roles: [], ownText: false, text: 'x', ...more });

// The keys on the NAS must never be used by a test.
beforeEach(() => {
  for (const key of KEYS) process.env[key] = 'key';
  state.clear();
});

/** Answers instead of the websites. Each question is written down. */
function internet(t: TestContext, answer: (url: URL) => unknown) {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (address: any, { headers = {} }: any = {}) => {
    const url = new URL(address);
    if (url.pathname.includes('/oauth')) return Response.json({ access_token: 'token' });
    asked.push(url.pathname.split('/').pop() + url.search);
    assert.ok(headers.Authorization === 'Bearer token' || headers['X-Goog-Api-Key'] === 'key');
    const body = await answer(url);
    return body instanceof Response ? body : Response.json(body);
  });
  return asked;
}

/** A server with alerts, where the hands of the clock can be turned. */
function scene(t: TestContext, settings: object, site = twitch) {
  const { guild } = fakeServer();
  const store = openStore();
  store.save('1', { id: 'alerts' }, { enabled: true, settings: { ...defaults('alerts'), ...settings } });
  const channel = guild.channels.cache.get('21');
  const deleted: string[] = [];
  let count = 0;
  channel.send = async (message: any) => (channel.sent.push(message), { id: `m${++count}`, url: 'https://discord.com/x' });
  channel.messages = { delete: async (id: string) => void deleted.push(id) };
  let posts: Post[] | null = [];
  t.mock.method(site, 'look', async () => (posts ? new Map([['luna', posts]]) : Promise.reject(new Error('down'))));
  for (const other of SITES) t.mock.method(other, 'pace', () => 0);
  const start = Date.now();
  return {
    guild, store, channel, deleted, start, isDown: false,
    /** What is on so many minutes after the start. */
    async at(minutes: number, ...now: Partial<Post>[]) {
      posts = this.isDown ? null : now.map((post) => ({ id: 'a', kind: 'stream', live: true, at: start + minutes * MINUTE, name: 'Luna', title: 'Hello', category: 'Minecraft', link: 'https://x.y/luna', preview: 'https://x.y/p.png', avatar: '', ...post }) as Post);
      await Promise.all(watch({ guilds: { cache: new Map([['1', guild]]) } } as any, store, feature('alerts'), start + minutes * MINUTE));
      return channel.sent.length;
    },
  };
}

test('names and links are read', () => {
  const all = (site: typeof twitch, ...texts: string[]) => texts.map((text) => site.read(text));
  assert.deepEqual(all(twitch, 'Luna_1', '@luna', 'https://www.twitch.tv/Luna?x=1', 'm.twitch.tv/luna/videos', 'no way', '', 'https://kick.com/luna'), ['luna_1', 'luna', 'luna', 'luna', null, null, null]);
  assert.deepEqual(all(kick, 'some-one', 'https://kick.com/Luna', 'a'.repeat(26)), ['some-one', 'luna', null]);
  const id = `UC${'aB3_-'.repeat(4)}xy`;
  assert.deepEqual(
    all(youtube, id, `https://www.youtube.com/channel/${id}/videos`, 'youtube.com/@Luna.Plays/streams', 'Luna', 'https://youtube.com/c/Luna', 'youtube.com/user/Luna', 'https://www.youtube.com/@%E3%83%AB%E3%83%8A%E3%83%AB', 'a b'),
    [id, id, '@luna.plays', '@luna', '@luna', 'user/luna', '@ルナル', null],
  );
});

test('a stream is announced once, in every channel that wants it, and what was on before is not', async (t) => {
  const s = scene(t, { twitch: [alert({}), alert({ account: 'https://twitch.tv/Luna', notify: 'everyone', ownText: true, text: 'Go see {name} play {category}!' }), alert({ enabled: false })] });
  assert.equal(await s.at(0, { at: s.start - HOUR }), 0, 'already live when the alert was added');
  assert.equal(await s.at(30), 0);
  assert.equal(await s.at(60, { id: 'b' }), 2);
  assert.equal(await s.at(61, { id: 'b' }), 2);
  const [first, second] = s.channel.sent;
  assert.deepEqual([first.content, first.allowedMentions, first.embeds[0].data.title, first.embeds[0].data.url], ['', { parse: [] }, 'Hello', 'https://x.y/luna']);
  assert.equal(first.embeds[0].data.description, '**Luna** is now live on Twitch in Minecraft.');
  assert.equal(first.embeds[0].data.image.url, 'https://x.y/p.png');
  assert.equal(first.components[0].components[0].data.url, 'https://x.y/luna');
  assert.deepEqual([second.content, second.allowedMentions, second.embeds[0].data.description], ['@everyone', { parse: ['everyone'] }, 'Go see Luna play Minecraft!']);
});

test('a short break is the same stream, a long one is not, and ended streams are cleaned up', async (t) => {
  const s = scene(t, { deleteEnded: true, twitch: [alert({})] });
  await s.at(0);
  assert.equal(await s.at(1, {}), 1);
  await s.at(5);
  assert.equal(await s.at(9, { id: 'b' }), 1, 'back after a few minutes');
  await s.at(15);
  assert.deepEqual(s.deleted, [], 'it may still come back');
  await s.at(20);
  assert.deepEqual(s.deleted, ['m1']);
  assert.equal(await s.at(21, { id: 'c' }), 2);
  // The bot was off for a while, and the stream went on.
  assert.equal(await s.at(300, { id: 'c' }), 2);
  assert.deepEqual(s.deleted, ['m1']);
});

test('an outage delays alerts, a broken channel is reported, and a stranger pings nobody', async (t) => {
  const s = scene(t, { twitchType: 'plain', twitchText: '{title}', twitch: [alert({ channel: '404' }), alert({ notify: 'roles', roles: ['11'] })] });
  await s.at(0);
  s.guild.available = false;
  assert.equal(await s.at(1, { title: '@everyone <@&12>' }), 0);
  s.guild.available = true;
  assert.equal(await s.at(2, { at: s.start + MINUTE, title: '@everyone <@&12>' }), 1);
  assert.deepEqual([s.channel.sent[0].content, s.channel.sent[0].allowedMentions], ['<@&11> @\u200beveryone <@\u200b&12>', { roles: ['11'] }]);
  const titles = s.store.db.prepare('SELECT title FROM log_entry ORDER BY id').all().map((row) => row.title);
  assert.deepEqual(titles, ['Alert Failed', 'Alert Posted']);
});

test('YouTube alerts can be for some kinds only, and an alert that was removed starts over', async (t) => {
  const s = scene(t, { youtube: [alert({ account: 'luna', videos: false, shorts: true, streams: true })] }, youtube);
  t.mock.method(youtube, 'read', () => 'luna');
  await s.at(0);
  assert.equal(await s.at(1, { kind: 'video', live: false }), 0);
  assert.equal(await s.at(2, { id: 'b', kind: 'short', live: false }), 1);
  assert.match(s.channel.sent[0].embeds[0].data.description, /has a new Short on YouTube/);
  const { settings } = s.store.get('1', feature('alerts'));
  s.store.save('1', { id: 'alerts' }, { enabled: false, settings });
  await s.at(3);
  s.store.save('1', { id: 'alerts' }, { enabled: true, settings });
  assert.equal(await s.at(4, { id: 'c', kind: 'short', live: false, at: s.start + 3 * MINUTE }), 1, 'came out while alerts were off');
});

test('servers are told when a website stays away, once', async (t) => {
  const s = scene(t, { twitch: [alert({})] });
  logTo(s.store, '21');
  await s.at(0);
  s.isDown = true;
  t.mock.method(console, 'error', () => {});
  for (let i = 1; i < 12; i++) await s.at(i);
  assert.deepEqual(s.channel.sent.map((m: any) => m.embeds[0].data.title), ['Twitch Alerts Delayed']);
});

test('Twitch is asked for 100 people at a time, and logs in again when it has to', async (t) => {
  let isExpired = true;
  const asked = internet(t, ({ pathname, searchParams: q }) => {
    if (isExpired) return (isExpired = false), new Response('{}', { status: 401 });
    if (pathname.endsWith('users')) return { data: q.getAll('login').filter((l) => l !== 'nobody').map((login) => ({ login, profile_image_url: `https://x.y/${login}.png` })) };
    return { data: q.has('user_login', 'user7') ? [{ id: '9', user_login: 'user7', user_name: 'User7', title: 'Hi', game_name: '', started_at: '2026-12-28T10:00:00Z', thumbnail_url: 'https://x.y/a-{width}x{height}.jpg' }] : [] };
  });
  const live = await twitch.look(Array.from({ length: 150 }, (_, i) => `user${i}`));
  assert.equal(asked.length, 4, 'refused, two batches, one new face');
  assert.deepEqual(live, new Map([['user7', [{ id: '9', kind: 'stream', live: true, at: Date.parse('2026-12-28T10:00:00Z'), name: 'User7', title: 'Hi', category: '', link: 'https://www.twitch.tv/user7', preview: 'https://x.y/a-1280x720.jpg?stream=9', avatar: 'https://x.y/user7.png' }]]]));
  assert.deepEqual(await twitch.find(['luna', 'nobody']), new Set(['luna']));
});

test('Kick is asked for channels, and for names only when someone is live', async (t) => {
  const asked = internet(t, ({ pathname }) =>
    pathname.endsWith('users')
      ? { data: [{ user_id: 5, name: 'Luna', profile_picture: 'https://x.y/luna.png' }] }
      : { data: [{ slug: 'luna', broadcaster_user_id: 5, stream_title: 'Hi', category: { name: 'Chess' }, stream: { is_live: true, start_time: '2026-12-28T10:00:00Z', thumbnail: 'https://x.y/t.jpg' } }, { slug: 'off', broadcaster_user_id: 6, stream: { is_live: false, start_time: '0001-01-01T00:00:00Z' } }] });
  const live = await kick.look(['luna', 'off']);
  await kick.look(['luna', 'off']);
  assert.deepEqual(asked, ['channels?slug=luna&slug=off', 'users?id=5', 'channels?slug=luna&slug=off']);
  assert.deepEqual([...live.keys()], ['luna']);
  assert.deepEqual(live.get('luna')![0], { id: '2026-12-28T10:00:00Z', kind: 'stream', live: true, at: Date.parse('2026-12-28T10:00:00Z'), name: 'Luna', title: 'Hi', category: 'Chess', link: 'https://kick.com/luna', preview: 'https://x.y/t.jpg', avatar: 'https://x.y/luna.png' });
});

test('one name that a website chokes on does not stop the others', async (t) => {
  t.mock.method(console, 'error', () => {});
  const picky = async (some: string[]) => (some.includes('bad') ? Promise.reject(Object.assign(new Refused('no'), { status: 400 })) : some);
  assert.deepEqual(await inBatches(['a', 'b', 'bad', 'c', 'd'], 5, picky), ['a', 'b', 'c', 'd']);
  await assert.rejects(inBatches(['a'], 5, async () => Promise.reject(Object.assign(new Refused('busy'), { status: 500 }))));
});

test('YouTube tells videos, Shorts and streams apart, and asks no more than it has to', async (t) => {
  const recent = new Date(Date.now() - MINUTE).toISOString();
  const video = (id: string, duration: string, more: any = {}) => ({ id, snippet: { title: id, publishedAt: recent, liveBroadcastContent: 'none', thumbnails: { high: { url: `https://x.y/${id}.jpg` } }, ...more.snippet }, contentDetails: { duration }, ...(more.live && { liveStreamingDetails: more.live }) });
  const videos: Record<string, any> = {
    long: video('long', 'PT12M3S'),
    brief: video('brief', 'PT1M'),
    short: video('short', 'PT2M59S'),
    old: video('old', 'PT10M', { snippet: { publishedAt: '2020-01-01T00:00:00Z' } }),
    over: video('over', 'PT2H', { live: { actualStartTime: recent, actualEndTime: recent } }),
    soon: video('soon', 'P0D', { snippet: { liveBroadcastContent: 'upcoming' }, live: {} }),
  };
  const asked = internet(t, ({ pathname, searchParams: q }) => {
    if (pathname.endsWith('channels')) return q.get('forHandle') === '@luna' ? { items: [{ id: 'UCabc', snippet: { title: 'Luna', thumbnails: { default: { url: 'https://x.y/l.png' } } } }] } : {};
    if (pathname.endsWith('videos')) return { items: q.get('id')!.split(',').map((id) => videos[id]) };
    if (q.get('playlistId') === 'UUabc') return { items: Object.keys(videos).map((videoId) => ({ contentDetails: { videoId } })) };
    return q.get('videoId') === 'short' ? { items: [{ contentDetails: { videoId: 'short' } }] } : new Response('{}', { status: 404 });
  });
  const kinds = async () => (await youtube.look(['@luna'])).get('@luna')!.map((p) => [p.title, p.kind, p.live, p.link.replace('https://www.youtube.com/', '')]);
  const known = [['long', 'video', false, 'watch?v=long'], ['brief', 'video', false, 'watch?v=brief'], ['short', 'short', false, 'shorts/short']];
  assert.deepEqual(await kinds(), known);
  assert.equal(asked.length, 5, 'the channel, its uploads, their details, and two that may be Shorts');
  videos.soon = video('soon', 'P0D', { snippet: { liveBroadcastContent: 'live' }, live: { actualStartTime: recent } });
  assert.deepEqual(await kinds(), [...known, ['soon', 'stream', true, 'watch?v=soon']]);
  assert.deepEqual(asked.slice(5).map((q) => q.split('?')[0]), ['playlistItems', 'videos']);
  assert.match(asked.at(-1)!, /id=soon$/);
  assert.deepEqual(await youtube.find(['@luna', '@nobody']), new Set(['@luna']));
  assert.ok(youtube.pace(1) === 2 * MINUTE && youtube.pace(100) * 8000 >= 100 * 24 * HOUR);
});

test('saving says what is wrong, and the preview shows the open alert', async (t) => {
  const { logIn, call, guild } = await website();
  const admin = await logIn('101');
  t.mock.method(twitch, 'find', async () => new Set(['luna']));
  const settings = (more: object) => ({ ...defaults('alerts'), ...more });
  const save = async (more: object) => (await (await call(admin, 'PUT', 'servers/1/modules/alerts', { enabled: true, settings: settings(more) })).json()) as any;
  assert.equal((await save({ twitch: [alert({ account: 'not a name' })] })).error, `Twitch Alert 1: "not a name" isn't a valid Twitch channel. Enter its name or link.`);
  assert.equal((await save({ twitch: [alert({})] })).warning, undefined);
  assert.match((await save({ twitch: [alert({ account: 'lnua' })] })).warning, /Twitch couldn't find lnua/);
  guild.members.me.permissions = new PermissionsBitField(0n);
  assert.match((await save({ twitch: [alert({ notify: 'here' })] })).warning, /The bot needs the Mention Everyone permission to notify everyone selected under Notify/);
  guild.members.me.permissions = new PermissionsBitField(PermissionsBitField.All);
  delete process.env.KICK_CLIENT_SECRET;
  assert.match((await save({ kick: [alert({})] })).warning, /Kick alerts are unavailable until the bot's owner adds KICK_CLIENT_ID and KICK_CLIENT_SECRET/);

  const twitchAlerts = [alert({}), alert({ account: 'sol', notify: 'here' })];
  const show = async (more: object) => (await (await call(admin, 'POST', 'servers/1/modules/alerts/preview', { settings: settings({ twitch: twitchAlerts }), ...more })).json()) as any;
  const [message] = await show({ tab: 'Twitch', focus: 1 });
  assert.equal(message.content, '@here');
  assert.match(message.embed.description, /^\*\*sol\*\* is now live/);
  assert.match(message.image, /^data:image\/png/);
  assert.deepEqual((await show({ tab: 'YouTube', focus: 1 })).map((m: any) => m.label), ['YouTube Alert']);
  assert.deepEqual((await show({ tab: 'General' })).map((m: any) => m.label), ['Twitch Alert']);
  await save({ twitch: twitchAlerts });
  await call(admin, 'POST', 'servers/1/modules/alerts/test', { tab: 'Twitch', focus: 1 });
  const { sent } = guild.channels.cache.get('21');
  assert.deepEqual([sent.length, sent[0].allowedMentions], [1, { parse: [] }], 'a test notifies nobody');
});

test('feeds are read, RSS and Atom alike, whatever is in them', () => {
  const rssFeed = `<?xml version="1.0"?><rss xmlns:media="x"><channel><title>News &amp; More</title><link>https://a.example/</link>
    <item><title><![CDATA[Big <b>Update</b>]]></title><link>/one</link><guid isPermaLink="false">1</guid><pubDate>Mon, 28 Dec 2026 10:00:00 GMT</pubDate>
      <description>&lt;p&gt;Hello &amp;amp; welcome&lt;/p&gt;&lt;p&gt;Second&lt;/p&gt;</description><media:content url="https://a.example/p.png?x=1&amp;y=2" medium="image"/></item>
    <item><title>No Date</title><link>https://a.example/two</link></item>
    <item><title>Bad Link</title><link>javascript:alert(1)</link></item></channel></rss>`;
  const feed = readFeed(rssFeed, 'https://a.example/feed')!;
  assert.equal(feed.title, 'News & More');
  assert.deepEqual(feed.items, [
    { id: '1', title: 'Big Update', link: 'https://a.example/one', text: 'Hello & welcome\nSecond', image: 'https://a.example/p.png?x=1&y=2', at: Date.parse('2026-12-28T10:00:00Z') },
    { id: 'https://a.example/two', title: 'No Date', link: 'https://a.example/two', text: '', image: '', at: null },
  ]);
  const atom = readFeed(`<feed xmlns="x"><title>Releases</title><link rel="self" href="https://b.example/feed"/><entry><id>tag:1</id><link rel="enclosure" href="https://b.example/file"/><link rel="alternate" href="https://b.example/v1"/><title type="html">v1</title><updated>2026-12-28T10:00:00Z</updated><content type="html">Fixes</content></entry></feed>`, 'https://b.example/feed')!;
  assert.partialDeepStrictEqual(atom, { title: 'Releases', items: [{ id: 'tag:1', title: 'v1', link: 'https://b.example/v1', text: 'Fixes' }] });
  assert.equal(readFeed('<html><title>Hi</title></html>', 'https://a.example'), null);

  const start = Date.now();
  for (const evil of ['<item', '<item>', '<item><link', '<', '&#']) readFeed(`<rss><channel>${evil.repeat(400_000)}`, 'https://a.example');
  assert.ok(Date.now() - start < 5000, 'a hostile feed never holds up the bot');
});

test('a feed can not lead into the home network', () => {
  assert.deepEqual(['8.8.8.8', '2606:4700::1111'].map(isPublic), [true, true]);
  for (const address of ['127.0.0.1', '10.1.2.3', '192.168.1.2', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::', 'x']) assert.equal(isPublic(address), false, address);
  assert.equal(webAddress('github.blog/feed')?.href, 'https://github.blog/feed');
  for (const text of ['http://nas:8080/x', 'https://a.example:8443', 'file:///etc/passwd', 'https://me:pw@a.example', 'localhost', 'ftp://a.example']) assert.equal(webAddress(text), null, text);
});

test('new posts of a feed are announced, also without dates', async (t) => {
  let items = ['a', 'b'];
  t.mock.method(source, 'getText', async () => `<rss><channel><title>Blog</title>${items.map((i) => `<item><title>${i}</title><link>https://a.example/${i}</link><description>About ${i} @everyone</description></item>`).join('')}</channel></rss>`);
  const { guild } = fakeServer();
  const store = openStore();
  store.save('1', { id: 'alerts' }, { enabled: true, settings: { ...defaults('alerts'), rss: [alert({ account: 'a.example/feed' })] } });
  const channel = guild.channels.cache.get('21');
  channel.send = async (message: any) => (channel.sent.push(message), { id: 'm', url: 'https://discord.com/x' });
  t.mock.method(rss, 'pace', () => 0);
  const look = (now: number) => Promise.all(watch({ guilds: { cache: new Map([['1', guild]]) } } as any, store, feature('alerts'), now));
  const start = Date.now() - 1000;
  await look(start);
  assert.equal(channel.sent.length, 0, 'what was there before is no news');
  items = ['c', 'a', 'b'];
  await look(start + 1);
  await look(start + 2);
  assert.equal(channel.sent.length, 1);
  const { title, url, description } = channel.sent[0].embeds[0].data;
  assert.deepEqual([title, url, description], ['c', 'https://a.example/c', 'About c @\u200beveryone']);
  assert.equal(channel.sent[0].components[0].components[0].data.label, 'View Post');
});

test('Bluesky needs no key, and what someone shared of others is left out', async (t) => {
  assert.deepEqual(['luna', '@Luna.Example.com', 'https://bsky.app/profile/luna.bsky.social/post/3k', 'no way', ''].map(bluesky.read), ['luna.bsky.social', 'luna.example.com', 'luna.bsky.social', null, null]);
  const post = (id: string, more: any = {}) => ({ post: { uri: `at://did:plc:x/app.bsky.feed.post/${id}`, author: { handle: 'luna.bsky.social', displayName: 'Luna', avatar: 'https://x.y/a.jpg' }, record: { text: id }, indexedAt: '2026-12-28T10:00:00Z', embed: { media: { images: [{ fullsize: 'https://x.y/p.jpg' }] } } }, ...more });
  t.mock.method(globalThis, 'fetch', async (address: any) => {
    const { pathname, searchParams: q } = new URL(address);
    if (pathname.endsWith('getProfiles')) return Response.json({ profiles: [{ did: 'did:plc:x', handle: 'Luna.bsky.social' }] });
    return q.get('actor') === 'gone.bsky.social' ? new Response('{}', { status: 400 }) : Response.json({ feed: [post('new'), post('shared', { reason: {} }), post('old')] });
  });
  t.mock.method(console, 'error', () => {});
  assert.ok((await bluesky.find(['luna.bsky.social', 'gone.bsky.social'])).has('luna.bsky.social'));
  const found = await bluesky.look(['gone.bsky.social', 'luna.bsky.social']);
  assert.deepEqual([...found.keys()], ['luna.bsky.social']);
  assert.deepEqual(found.get('luna.bsky.social')!.map((p) => [p.text, p.link, p.preview]), [['old', 'https://bsky.app/profile/luna.bsky.social/post/old', 'https://x.y/p.jpg'], ['new', 'https://bsky.app/profile/luna.bsky.social/post/new', 'https://x.y/p.jpg']]);
});
