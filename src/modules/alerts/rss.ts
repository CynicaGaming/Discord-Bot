import { getText, webAddress } from '../../core/outside.ts';
import { fail } from '../../core/output.ts';
import { MINUTE } from '../../core/time.ts';
import { readFeed, type Feed } from './feed.ts';
import { inParallel, type Post, type Site } from './sites.ts';

/** Replaced in tests. */
export const source = { getText };
const MOST_BYTES = 5 * 1024 * 1024;
/** Feeds that didn't work last time. Said once. */
const broken = new Set<string>();

async function get(address: string): Promise<Feed | null> {
  try {
    const feed = readFeed(await source.getText(address, { most: MOST_BYTES }), address);
    if (!feed) throw new Error("It isn't an RSS or Atom feed");
    broken.delete(address);
    return feed;
  } catch (error) {
    if (!broken.has(address)) fail('alerts', `Couldn't read the feed ${address}`, error);
    broken.add(address);
    return null;
  }
}

/** When posts without a date first showed up, by feed. shortcut: in memory, so what comes out during a restart is missed for such feeds. */
const undated = new Map<string, Map<string, number>>();

export const rss: Site = {
  id: 'rss',
  name: 'RSS',
  keys: [],
  invalid: "isn't a valid link. Enter the address of an RSS or Atom feed.",
  unfound: 'The link must lead to an RSS or Atom feed.',

  read: (text) => (text.trim() ? (webAddress(text)?.href ?? null) : null),

  find: async (accounts) => new Set((await inParallel(accounts, async (account) => ((await get(account)) ? [account] : []))).flat()),

  async look(accounts) {
    const found = new Map<string, Post[]>();
    await inParallel(accounts, async (account) => {
      const feed = await get(account);
      if (!feed) return;
      const before = undated.get(account);
      const now = new Map<string, number>();
      const posts = new Map<string, Post>();
      for (const { id, title, text, link, image, at } of feed.items) {
        if (at === null) now.set(id, before?.get(id) ?? (before ? Date.now() : 0));
        if (!posts.has(id)) posts.set(id, { id, kind: 'post', live: false, at: at ?? now.get(id)!, name: feed.title, title: title || feed.title, text, category: '', link, preview: image, avatar: '' });
      }
      undated.set(account, now);
      // The oldest first, as they came out.
      found.set(account, [...posts.values()].sort((a, b) => a.at - b.at));
    });
    return found;
  },

  pace: () => 5 * MINUTE,
};
