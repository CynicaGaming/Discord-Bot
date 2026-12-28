import type { Guild } from 'discord.js';
import { modules } from './modules.ts';
import type { Store } from './store.ts';

/** Gives a server the commands of the modules it has turned on, and no others. */
export const syncCommands = (guild: Guild, store: Store) =>
  guild.commands.set(
    modules.flatMap((m) => {
      const { enabled, settings } = store.get(guild.id, m);
      return enabled ? [...(m.commands ?? []).map((c) => c.data), ...(m.custom?.commands(settings) ?? [])] : [];
    }),
  );

/** Names taken by the bot's own commands, also while they are turned off. */
export const isTaken = (name: string) => modules.some((m) => m.commands?.some((c) => c.data.name === name));
