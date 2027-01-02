import type { Guild } from 'discord.js';
import { FormError } from './form.ts';
import { HttpError } from './http.ts';
import { logFailure } from './log.ts';
import type { Store } from './store.ts';

const MOST_AT_ONCE = 500;

/** Deletes what was selected in a list. One that can't be deleted doesn't stop the others. Returns what `one` gave for those that are gone; null leaves it out. */
export async function deleteEach<T, K = number>({ store, guild }: { store: Store; guild: Guild }, module: string, ids: unknown, one: (id: K) => Promise<T | null>, isId: (id: unknown) => boolean = Number.isSafeInteger) {
  if (!Array.isArray(ids) || !ids.length || ids.length > MOST_AT_ONCE || !ids.every(isId)) throw new HttpError(400, `Select up to ${MOST_AT_ONCE} at once.`);
  const done: T[] = [];
  for (const id of new Set<K>(ids)) {
    try {
      const gone = await one(id);
      if (gone !== null) done.push(gone);
    } catch (error) {
      // A FormError is a reason for people, such as that someone else deleted it first.
      if (!(error instanceof FormError)) logFailure(store, guild, module, error);
    }
  }
  return done;
}
