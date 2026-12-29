import { ApplicationCommandOptionType, ApplicationCommandType, type Guild } from 'discord.js';
import type { AnyModule } from './module.ts';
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

/** What a module adds to Discord, as the website lists it: every command, with subcommands as commands of their own. */
export function commandsOf({ commands = [], messageMenu = [] }: Pick<AnyModule, 'commands' | 'messageMenu'>) {
  const optionsOf = (options: { name: string; description: string; required?: boolean }[] = []) => options.map(({ name, description, required }) => ({ name, description, required: !!required }));
  return [
    ...commands.flatMap(({ data }) => {
      const parts = (data.options ?? []).filter((o) => o.type === ApplicationCommandOptionType.Subcommand);
      if (!parts.length) return [{ name: `/${data.name}`, description: data.description, options: optionsOf(data.options) }];
      return parts.map((part) => ({ name: `/${data.name} ${part.name}`, description: part.description, options: optionsOf(part.options) }));
    }),
    ...messageMenu.map(({ name }) => ({ name: `Apps > ${name}`, description: 'In the menu of every message. Right-click a message, or hold it on a phone.', options: [] })),
  ];
}
