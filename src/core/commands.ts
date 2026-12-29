import { ApplicationCommandOptionType, ApplicationCommandType, type Guild } from 'discord.js';
import { SHIELD, type AnyModule } from './module.ts';
import { modules } from './modules.ts';
import type { Settings, Store } from './store.ts';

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

type Option = { name: string; description: string; required?: boolean };
const shielded = (description: string) => ({ description: description.replace(SHIELD, ''), isShielded: description.startsWith(SHIELD) });

/** What a module adds to Discord, as the website lists it: every command, with subcommands as commands of their own. */
export function commandsOf({ commands = [], messageMenu = [] }: Pick<AnyModule, 'commands' | 'messageMenu'>, settings?: Settings) {
  const describe = (name: string, { description, options = [] }: { description: string; options?: Option[] }) => ({
    name,
    ...shielded(description),
    options: options.map((o) => ({ name: o.name, required: !!o.required, ...shielded(o.description.toLowerCase() === o.name ? '' : o.description) })),
  });
  return [
    ...commands.flatMap((command) => {
      const data = { ...command.data, ...(settings && command.adapt?.(settings)) };
      const parts = (data.options ?? []).filter((o) => o.type === ApplicationCommandOptionType.Subcommand);
      return parts.length ? parts.map((part) => describe(`/${data.name} ${part.name}`, part)) : [describe(`/${data.name}`, data as { description: string; options?: Option[] })];
    }),
    ...messageMenu.map(({ name }) => describe(`Apps > ${name}`, { description: 'Right-click a message, or hold it on a phone' })),
  ];
}
