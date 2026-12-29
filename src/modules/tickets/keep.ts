// Screenshots and other files of a ticket, kept for the website before Discord deletes them with the channel.
import type { Guild } from 'discord.js';
import { fail } from '../../core/output.ts';
import type { Store } from '../../core/store.ts';
import type { FileInfo } from './content.ts';
import type { Ticket } from './data.ts';

/** Long enough for the largest file Discord takes. */
const PATIENCE = 60 * 60_000;
export const placeOf = (ticket: Pick<Ticket, 'guild_id' | 'number'>, id = '') => [ticket.guild_id, String(ticket.number), ...(id ? [id] : [])];

/** Tickets whose files are on their way. Their channels have to wait. */
const saving = new Map<string, Promise<void>>();
const keyOf = (ticket: Ticket) => `${ticket.guild_id} ${ticket.number}`;
export const whenKept = (ticket: Ticket) => saving.get(keyOf(ticket));

/** Saves these files, and drops others of the ticket. What fails is only listed by its name. */
export function keep({ store, guild }: { store: Store; guild: Guild }, ticket: Ticket, files: FileInfo[]) {
  async function run() {
    for (const name of store.files.list(placeOf(ticket))) if (/^\d+$/.test(name) && !files.some(({ id }) => id === name)) store.files.drop(placeOf(ticket, name));
    for (const { id, url, size, name } of files) {
      if (!url || store.files.has(placeOf(ticket, id))) continue;
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) });
        if (!response.ok || !response.body) throw new Error(`Discord answered ${response.status}.`);
        await store.files.save(placeOf(ticket, id), response.body, size);
      } catch (error) {
        fail('tickets', `Couldn't save ${name} of ticket #${ticket.number} in ${guild.name}`, error);
      }
    }
  }
  const before = saving.get(keyOf(ticket));
  const job = Promise.resolve(before).then(run).catch((error) => fail('tickets', `Couldn't save the files of ticket #${ticket.number} in ${guild.name}`, error)).finally(() => saving.get(keyOf(ticket)) === job && saving.delete(keyOf(ticket)));
  saving.set(keyOf(ticket), job);
  return job;
}
