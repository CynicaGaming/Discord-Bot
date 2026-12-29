import { DAY, MINUTE } from '../../core/time.ts';
import { ask as askAs, inBatches, pathOf, Refused, type Post, type Site } from './sites.ts';

const ask = (path: string, about: Record<string, string>) =>
  // As a header, because addresses end up in error messages.
  askAs(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(about)}`, { 'X-Goog-Api-Key': process.env.YOUTUBE_API_KEY! });
const MOST = 50;
/** YouTube answers 10,000 questions a day, and looking at a channel takes one. The rest is for details about what is new. */
const LOOKS_A_DAY = 8000;

interface Channel {
  id: string;
  name: string;
  avatar: string;
}
const channels = new Map<string, Channel>();

async function channelOf(account: string): Promise<Channel | undefined> {
  const known = channels.get(account);
  if (known) return known;
  const key = account.startsWith('UC') ? 'id' : account.startsWith('user/') ? 'forUsername' : 'forHandle';
  const [found] = (await ask('channels', { part: 'snippet', [key]: account.replace('user/', '') })).items ?? [];
  if (!found) return;
  const { title, thumbnails } = found.snippet;
  const channel = { id: found.id, name: title, avatar: (thumbnails?.medium ?? thumbnails?.default)?.url ?? '' };
  channels.set(account, channel);
  return channel;
}

/** What is in one of a channel's own playlists, newest first. Their ids are the channel's, with other letters in front. */
async function playlist(channel: Channel, letters: string, more = {}): Promise<string[]> {
  try {
    const { items } = await ask('playlistItems', { part: 'contentDetails', maxResults: String(MOST), playlistId: letters + channel.id.slice(2), ...more });
    return items.map((item: any) => item.contentDetails.videoId);
  } catch (error) {
    // There is no list until something is in it.
    if (error instanceof Refused && error.status === 404) return [];
    throw error;
  }
}

/** Videos that won't change anymore: what to tell about them, or null for nothing. The others are looked at every time. */
let settled = new Map<string, Post | null>();

async function describe(video: any, channel: Channel): Promise<Post | null> {
  const { id, snippet, contentDetails, liveStreamingDetails } = video;
  const { default: small, high = small, maxres = high } = snippet.thumbnails ?? {};
  const about = { id, name: channel.name, title: snippet.title, category: '', link: `https://www.youtube.com/watch?v=${id}`, preview: maxres?.url ?? '', avatar: channel.avatar };
  if (snippet.liveBroadcastContent === 'live') return { ...about, kind: 'stream', live: true, at: Date.parse(liveStreamingDetails?.actualStartTime ?? snippet.publishedAt) };
  const at = Date.parse(snippet.publishedAt);
  // A stream that is over, or something too old for an alert.
  if (liveStreamingDetails || at < Date.now() - DAY) return null;
  // Shorts are up to 3 minutes long, but so are many videos. Only the channel's list of Shorts tells them apart.
  const isShort = /^PT(([0-2]M)?(\d+S)?|3M)$/.test(contentDetails.duration) && (await playlist(channel, 'UUSH', { videoId: id })).includes(id);
  return { ...about, kind: isShort ? 'short' : 'video', live: false, at, ...(isShort && { link: `https://www.youtube.com/shorts/${id}` }) };
}

export const youtube: Site = {
  id: 'youtube',
  name: 'YouTube',
  keys: ['YOUTUBE_API_KEY'],

  read(text) {
    const [first, second = ''] = pathOf(text, 'youtube.com').split('/');
    const id = first === 'channel' ? second : first;
    if (/^UC[\w-]{22}$/.test(id)) return id;
    if (first === 'user' && /^\w+$/.test(second)) return `user/${second.toLowerCase()}`;
    const handle = (first === 'c' ? second : first).replace(/^@/, '').toLowerCase();
    return /^[\p{L}\p{M}\p{N}._·-]{3,30}$/u.test(handle) ? `@${handle}` : null;
  },

  async find(accounts) {
    const found = new Set<string>();
    for (const account of accounts) if (await channelOf(account)) found.add(account);
    return found;
  },

  async look(accounts) {
    const uploads: { account: string; channel: Channel; ids: string[] }[] = [];
    for (const account of accounts) {
      const channel = await channelOf(account);
      if (channel) uploads.push({ account, channel, ids: await playlist(channel, 'UU') });
    }
    const all = new Set(uploads.flatMap(({ ids }) => ids));
    const unsure = [...all].filter((id) => !settled.has(id));
    const videos = new Map((await inBatches(unsure, MOST, async (some) => (await ask('videos', { part: 'snippet,contentDetails,liveStreamingDetails', id: some.join() })).items)).map((v) => [v.id, v]));

    const now = new Map([...settled].filter(([id]) => all.has(id)));
    const found = new Map<string, Post[]>();
    for (const { account, channel, ids } of uploads) {
      const posts: Post[] = [];
      for (const id of ids) {
        const video = videos.get(id);
        // Announced for later. It is looked at again until it starts.
        if (video?.snippet.liveBroadcastContent === 'upcoming') continue;
        const post = video ? await describe(video, channel) : now.get(id);
        if (video && !post?.live) now.set(id, post ?? null);
        if (post) posts.push(post);
      }
      found.set(account, posts);
    }
    settled = now;
    return found;
  },

  // shortcut: with 100 channels a look every 18 minutes, use YouTube's push notifications when that is too slow
  pace: (accounts) => Math.max(2 * MINUTE, (accounts * DAY) / LOOKS_A_DAY),
};
