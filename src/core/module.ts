import type {
  ChatInputCommandInteraction,
  Client,
  ClientEvents,
  GatewayIntentBits,
  Guild,
  GuildMember,
  MessageCreateOptions,
  PermissionsString,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Store } from './store.ts';

export type Field = {
  label: string;
  /** Starts a new titled group on the website. */
  section?: string;
  /** Key of a toggle: the field is hidden, and may be empty, while that toggle is off. */
  showIf?: string;
} & (
  | { type: 'text'; default: string; maxLength: number; multiline?: boolean; optional?: boolean }
  | { type: 'number'; default: number; min: number; max: number; unit?: string }
  | { type: 'toggle'; default: boolean }
  | { type: 'color'; default: string }
  // Unless optional, a module can't be turned on until its channel is picked.
  | { type: 'channel'; optional?: boolean }
  | { type: 'roles' }
  // The website crops uploads to exactly this size.
  | { type: 'image'; width: number; height: number }
);

export type Fields = Record<string, Field>;

export type Values<S extends Fields> = {
  [K in keyof S]: {
    text: string;
    number: number;
    toggle: boolean;
    color: string;
    channel: string | null;
    roles: string[];
    image: string | null;
  }[S[K]['type']];
};

export interface Context<S extends Fields> {
  settings: Values<S>;
  store: Store;
}

/** Only events that belong to a server, so the right server's settings can be looked up. */
type GuildEvents = {
  [E in keyof ClientEvents as ClientEvents[E][0] extends { guild: Guild | null } ? E : never]: ClientEvents[E];
};

export interface Module<S extends Fields> {
  /** The name of the module's folder. Saved in the database: never change it once the module is live. */
  id: string;
  name: string;
  description: string;
  intents?: GatewayIntentBits[];
  /** What the bot needs in a server for this module. Asked for in the invite link. */
  permissions?: PermissionsString[];
  /** Keys are saved in the database: never change them once the module is live. */
  settings: S;
  /** SQL that creates the module's own tables, reached through store.db. Runs at every start. */
  tables?: string;
  /** Names usable as {name} in text settings. The website offers them as buttons. */
  placeholders?: string[];
  commands?: {
    data: RESTPostAPIChatInputApplicationCommandsJSONBody;
    run(interaction: ChatInputCommandInteraction<'cached'>, context: Context<S>): Promise<unknown>;
  }[];
  events?: { [E in keyof GuildEvents]?: (context: Context<S>, ...args: GuildEvents[E]) => Promise<unknown> };
  /** What the module would post, as shown on the website and sent by its Send Test button. */
  messages?(
    context: Context<S>,
    member: GuildMember,
  ): Promise<{ label: string; channel: string | null; message: MessageCreateOptions }[]>;
  /** Runs every few seconds, for work that has to survive a restart. */
  tick?(client: Client<true>, store: Store): Promise<unknown>;
}

export type AnyModule = Module<any>;

/** Gives each module's code typed settings. */
export const defineModule = <const S extends Fields>(module: Module<S>): AnyModule => module;
