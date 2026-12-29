import { MINUTE } from '../../core/time.ts';
import { appOn, inBatches, many, pathOf, type Site } from './sites.ts';

const API = 'https://api.twitch.tv/helix';
const ask = appOn('https://id.twitch.tv/oauth2/token', 'TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET');
/** What Twitch answers per question at most. */
const MOST = 100;

const avatars = new Map<string, string>();

/** Looks people up. Twitch leaves out those it doesn't know. */
async function meet(accounts: string[]) {
  const users = await inBatches(accounts, MOST, async (some) => (await ask(`${API}/users${many('login', some)}`)).data);
  for (const user of users) avatars.set(user.login, user.profile_image_url);
  return users.map((user) => user.login as string);
}

export const twitch: Site = {
  id: 'twitch',
  name: 'Twitch',
  keys: ['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET'],

  read(text) {
    const name = pathOf(text, 'twitch.tv').split('/')[0].replace(/^@/, '').toLowerCase();
    return /^[a-z0-9_]{1,25}$/.test(name) ? name : null;
  },

  find: async (accounts) => new Set(await meet(accounts)),

  async look(accounts) {
    const streams = await inBatches(accounts, MOST, async (some) => (await ask(`${API}/streams${many('user_login', some)}&first=${MOST}`)).data);
    await meet(streams.map((s) => s.user_login).filter((login) => !avatars.has(login)));
    return new Map(streams.map((s) => [s.user_login, [{
      id: s.id,
      kind: 'stream',
      live: true,
      at: Date.parse(s.started_at),
      name: s.user_name,
      title: s.title,
      category: s.game_name,
      link: `https://www.twitch.tv/${s.user_login}`,
      // The address is the same for every stream, and Discord would keep showing the picture of the first one.
      preview: `${s.thumbnail_url.replace('{width}', '1280').replace('{height}', '720')}?stream=${s.id}`,
      avatar: avatars.get(s.user_login) ?? '',
    }]]));
  },

  pace: () => MINUTE,
};
