import type { Guild } from 'discord.js';
import { HttpError } from '../../core/http.ts';
import type { PageRequest } from '../../core/module.ts';
import { nameOf, namesOf } from '../../core/people.ts';
import type { Store } from '../../core/store.ts';
import { levelAt, xpFor } from './curve.ts';
import { levels } from './data.ts';
import type { LevelSettings } from './settings.ts';

/** No more names than are looked up at once. */
const PAGE = 50;

/** The leaderboard, a page at a time. */
export async function answer({ settings, store, guild }: { settings: LevelSettings; store: Store; guild: Guild }, { method, path, query }: PageRequest) {
  if (method !== 'GET' || path.length) throw new HttpError(404, 'Not found.');
  const data = levels(store);
  const skip = Math.max(0, Math.trunc(Number(query.get('skip'))) || 0);
  const rows = data.top(guild.id, PAGE, skip);
  const ids = rows.map((r) => r.userId);
  // If the lookup is slow, everyone counts as still here.
  const members = ids.length ? await guild.members.fetch({ user: ids, time: 1500 }).catch(() => null) : null;
  const names = await namesOf({ guild, store }, ids);
  return {
    total: data.count(guild.id),
    entries: rows.map(({ userId, xp }, i) => {
      const level = levelAt(settings, xp);
      return { rank: skip + i + 1, name: nameOf(names, userId), level, xp, next: xpFor(settings, level + 1) - xp, hasLeft: !!members && !members.has(userId) };
    }),
  };
}
