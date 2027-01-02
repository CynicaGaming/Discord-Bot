import type { Guild } from 'discord.js';
import { FormError } from './form.ts';
import { HttpError } from './http.ts';
import { logFailure } from './log.ts';
import type { Store } from './store.ts';

const MOST_AT_ONCE = 500;

/** Deletes what was selected in a list. One that can't be deleted doesn't stop the others. Returns what `one` gave for those that are gone; null leaves it out. */
export async function deleteEach<T>({ store, guild }: { store: Store; guild: Guild }, module: string, numbers: unknown, one: (number: number) => Promise<T | null>) {
  if (!Array.isArray(numbers) || !numbers.length || numbers.length > MOST_AT_ONCE || !numbers.every(Number.isSafeInteger)) throw new HttpError(400, `Select up to ${MOST_AT_ONCE} at once.`);
  const done: T[] = [];
  for (const number of new Set<number>(numbers)) {
    try {
      const gone = await one(number);
      if (gone !== null) done.push(gone);
    } catch (error) {
      // A FormError is a reason for people, such as that someone else deleted it first.
      if (!(error instanceof FormError)) logFailure(store, guild, module, error);
    }
  }
  return done;
}
