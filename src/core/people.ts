import type { Guild } from 'discord.js';
import type { Store } from './store.ts';

/** Usernames of whoever the website lists, to show and find them by, also after they left. */
export const peopleTable = `
  CREATE TABLE IF NOT EXISTS person (
    id       TEXT PRIMARY KEY,
    username TEXT NOT NULL
  )`;

/** Usernames by id, since the names that members show change often. Those the bot never saw are asked for, but only so many at once. */
export async function namesOf({ guild, store: { db } }: { guild: Guild; store: Store }, ids: (string | null)[]) {
  const known = db.prepare('SELECT username FROM person WHERE id = ?');
  const keep = db.prepare('INSERT INTO person VALUES (?, ?) ON CONFLICT DO UPDATE SET username = excluded.username');
  const names = new Map<string, string>();
  const unknown: string[] = [];
  for (const id of new Set(ids)) {
    if (!id) continue;
    const before = known.get(id)?.username as string | undefined;
    const name = (guild.members.cache.get(id)?.user ?? guild.client.users.cache.get(id))?.username ?? before;
    if (!name) unknown.push(id);
    else if (names.set(id, name) && name !== before) keep.run(id, name);
  }
  await Promise.all(unknown.slice(0, 50).map(async (id) => {
    const user = await guild.client.users.fetch(id).catch(() => null);
    if (user) (names.set(id, user.username), keep.run(id, user.username));
  }));
  return names;
}
export type Names = Awaited<ReturnType<typeof namesOf>>;
export const nameOf = (names: Names, id: string | null) => (id ? (names.get(id) ?? id) : null);
