import { MINUTE } from '../../core/time.ts';
import { ask, inBatches, inParallel, many, pathOf, type Post, type Site } from './sites.ts';

// Open to everyone, without a key.
const API = 'https://public.api.bsky.app/xrpc';
const MOST = 25;

function pictureIn(embed: any): string {
  const { images, thumbnail, external, media } = embed ?? {};
  return images?.[0]?.fullsize ?? thumbnail ?? external?.thumb ?? (media ? pictureIn(media) : '');
}

export const bluesky: Site = {
  id: 'bluesky',
  name: 'Bluesky',
  keys: [],

  read(text) {
    const name = pathOf(text, 'bsky.app').replace(/^profile\//, '').split('/')[0].replace(/^@/, '').toLowerCase();
    if (/^did:(plc:[a-z2-7]{24}|web:[a-z0-9.-]{3,200})$/.test(name)) return name;
    const handle = name.includes('.') ? name : `${name}.bsky.social`;
    return handle.length <= 253 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(handle) ? handle : null;
  },

  async find(accounts) {
    const profiles = await inBatches(accounts, MOST, async (some) => (await ask(`${API}/app.bsky.actor.getProfiles${many('actors', some)}`, {})).profiles);
    return new Set(profiles.flatMap(({ did, handle }) => [did, handle.toLowerCase()]));
  },

  async look(accounts) {
    const found = new Map<string, Post[]>();
    await inParallel(accounts, async (account) => {
      // An account that is gone is left out, and the others go on.
      const [feed] = await inBatches([account], 1, async () => [(await ask(`${API}/app.bsky.feed.getAuthorFeed?${new URLSearchParams({ actor: account, filter: 'posts_no_replies', limit: '30' })}`, {})).feed]);
      if (!feed) return;
      // With a reason, it is a post of someone else that they shared.
      found.set(account, feed.filter((item: any) => !item.reason).map(({ post: { uri, author, record, indexedAt, embed } }: any): Post => ({
        id: uri, kind: 'post', live: false, at: Date.parse(indexedAt), name: author.displayName || author.handle, title: '', text: record?.text ?? '', category: '',
        link: `https://bsky.app/profile/${author.handle}/post/${uri.split('/').pop()}`, preview: pictureIn(embed), avatar: author.avatar ?? '',
      })).reverse());
    });
    return found;
  },

  // Far below the 3,000 questions in five minutes that Bluesky allows.
  pace: (accounts) => Math.max(2 * MINUTE, accounts * 200),
};
