import { MINUTE } from '../../core/time.ts';
import { appOn, inBatches, many, pathOf, type Site } from './sites.ts';

const API = 'https://api.kick.com/public/v1';
const ask = appOn('https://id.kick.com/oauth/token', 'KICK_CLIENT_ID', 'KICK_CLIENT_SECRET');
/** What Kick answers per question at most. */
const MOST = 50;

const channelsOf = (accounts: string[]) => inBatches(accounts, MOST, async (some) => (await ask(`${API}/channels${many('slug', some)}`)).data);

/** Names and pictures, by the user's number. */
const people = new Map<string, { name: string; profile_picture: string }>();

export const kick: Site = {
  id: 'kick',
  name: 'Kick',
  keys: ['KICK_CLIENT_ID', 'KICK_CLIENT_SECRET'],

  read(text) {
    const name = pathOf(text, 'kick.com').split('/')[0].replace(/^@/, '').toLowerCase();
    return /^[a-z0-9_-]{1,25}$/.test(name) ? name : null;
  },

  find: async (accounts) => new Set((await channelsOf(accounts)).map((c) => c.slug.toLowerCase())),

  async look(accounts) {
    const live = (await channelsOf(accounts)).filter((c) => c.stream?.is_live);
    const strangers = live.map((c) => String(c.broadcaster_user_id)).filter((id) => !people.has(id));
    for (const user of await inBatches(strangers, MOST, async (some) => (await ask(`${API}/users${many('id', some)}`)).data)) people.set(String(user.user_id), user);
    return new Map(live.map((c) => {
      const person = people.get(String(c.broadcaster_user_id));
      return [c.slug.toLowerCase(), [{
        // Kick doesn't number its streams.
        id: c.stream.start_time,
        kind: 'stream',
        live: true,
        at: Date.parse(c.stream.start_time),
        name: person?.name || c.slug,
        title: c.stream_title,
        category: c.category?.name ?? '',
        link: `https://kick.com/${c.slug}`,
        preview: c.stream.thumbnail ?? '',
        avatar: person?.profile_picture ?? '',
      }]];
    }));
  },

  pace: () => MINUTE,
};
