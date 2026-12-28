import { ApplicationCommandType, type Guild } from 'discord.js';
import { modules } from './modules.ts';
import type { Store } from './store.ts';

/** Gives a server the commands of the modules it has turned on, and no others. */
export function syncCommands(guild: Guild, store: Store) {
  const on = modules.map((module) => ({ module, ...store.get(guild.id, module) })).filter((m) => m.enabled);
  const own = on.flatMap(({ module, settings }) => (module.commands ?? []).map((c) => ({ ...c.data, ...c.adapt?.(settings) })));
  // Discord refuses the whole list if a name is in it twice. The bot's own command wins.
  const custom = on.flatMap(({ module, settings }) => module.custom?.commands(settings) ?? []).filter((c) => !own.some(({ name }) => name === c.name));
  const menu = on.flatMap(({ module }) => module.messageMenu ?? []).map(({ name }) => ({ name, type: ApplicationCommandType.Message as const }));
  return guild.commands.set([...own, ...custom, ...menu]);
}

/** Names taken by the bot's own commands, also while they are turned off. */
export const isTaken = (name: string) => modules.some((m) => m.commands?.some((c) => c.data.name === name));
