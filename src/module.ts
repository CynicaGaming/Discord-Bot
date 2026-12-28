import type {
  ChatInputCommandInteraction,
  ClientEvents,
  GatewayIntentBits,
  Guild,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';

export type Field = { label: string; hint?: string } & (
  | { type: 'text'; default: string; maxLength: number }
  | { type: 'number'; default: number; min: number; max: number }
  | { type: 'toggle'; default: boolean }
  // Channels have no default, so a module can't be turned on until each one is picked.
  | { type: 'channel' }
);

export type Values<S extends Record<string, Field>> = {
  [K in keyof S]: { text: string; number: number; toggle: boolean; channel: string | null }[S[K]['type']];
};

/** Only events that belong to a server, so the right server's settings can be looked up. */
type GuildEvents = {
  [E in keyof ClientEvents as ClientEvents[E][0] extends { guild: Guild | null } ? E : never]: ClientEvents[E];
};

export interface Module<S extends Record<string, Field>> {
  /** Saved in the database: never change it once the module is live. */
  id: string;
  name: string;
  description: string;
  intents?: GatewayIntentBits[];
  /** Discord forms hold at most 5 inputs. Keys are saved in the database. */
  settings: S;
  commands?: {
    data: RESTPostAPIChatInputApplicationCommandsJSONBody;
    run(interaction: ChatInputCommandInteraction<'cached'>, settings: Values<S>): Promise<unknown>;
  }[];
  events?: { [E in keyof GuildEvents]?: (settings: Values<S>, ...args: GuildEvents[E]) => Promise<unknown> };
}

export type AnyModule = Module<any>;

/** Gives each module's code typed settings. */
export const defineModule = <const S extends Record<string, Field>>(module: Module<S>): AnyModule => module;
