import type { Guild } from 'discord.js';
import { modules } from './modules.ts';
import type { Store } from './store.ts';

/** Gives a server the commands of the modules it has turned on, and no others. */
export const syncCommands = (guild: Guild, store: Store) =>
  guild.commands.set(
    modules.filter((m) => store.get(guild.id, m).enabled).flatMap((m) => (m.commands ?? []).map((c) => c.data)),
  );
