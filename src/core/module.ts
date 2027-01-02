import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Client,
  ClientEvents,
  GatewayIntentBits,
  Guild,
  GuildMember,
  MessageComponentInteraction,
  MessageContextMenuCommandInteraction,
  MessageCreateOptions,
  ModalSubmitInteraction,
  PermissionsString,
  User,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Placeholders } from './placeholders.ts';
import type { Settings, Store } from './store.ts';

/** Starts the description of a command, or of an option, that isn't for every member. */
export const SHIELD = '🛡️ ';

type Condition = string | { field: string; is: string[] } | { parent: string; is: (string | boolean)[] };

export type Field = {
  label: string;
  /** Explains the setting behind a ? icon. Only for names that can't speak for themselves. */
  help?: string;
  /** Half as wide, so two in a row sit side by side. */
  half?: true;
  /** Seldom needed, so while it is empty the website only shows a button that adds it. */
  extra?: true;
  /** Another name for it while a choice around the list it is in has one of these values. */
  relabel?: { parent: string; is: string[]; label: string };
  /** The setting next to it that the website draws this one as a part of, instead of on a row of its own. */
  partOf?: string;
  /** A part of the bot's profile. The website shows what the bot usually has there while it is empty, and draws the pictures in their place. */
  profile?: 'name' | 'avatar' | 'banner' | 'bio';
  /** Starts a new tab on the website. */
  tab?: string;
  /** Starts a new titled group on the website. */
  section?: string;
  /**
   * The field is hidden, and may be empty, unless this holds. A key means that toggle is there and on, or that text isn't empty.
   * A pair means that choice, or a toggle around the list, has one of those values. Both look among the field's neighbors, and `parent` looks
   * around the list the field is in. Of several, one is enough.
   */
  showIf?: Condition | Condition[];
} & (
  | {
      type: 'text';
      default: string;
      maxLength: number;
      multiline?: boolean;
      /** One entry on each line, as plain text that Discord never formats. */
      lines?: boolean;
      /** A date and time on the server's clocks, such as 2026-12-31T20:00. */
      clock?: boolean;
      optional?: boolean;
      /** Names usable as {name}. The website offers them in a list to search. */
      placeholders?: Placeholders;
      /** Also offers the server's roles and channels, where Discord shows those as mentions. */
      mentions?: boolean;
      /** Which emojis the website offers for a single line. any: the server's own too. standard: where Discord shows those as code, such as in names and footers. */
      emoji?: 'any' | 'standard';
      /** Key of a list next to this field whose entries' names can be used the same way. */
      placeholdersFrom?: string;
    }
  | { type: 'number'; default: number; min: number; max: number; unit?: string }
  // header: the switch sits in the section's title and turns the whole section on or off.
  // entry: inside a list, the switch sits on the entry's own row.
  | { type: 'toggle'; default: boolean; header?: true; entry?: true }
  // embed: the edge of an embed. Empty stands for the server's default embed color.
  | { type: 'color'; default: string; embed?: true }
  // Empty for none.
  | { type: 'emoji'; default: string }
  // cards: the website shows each choice as a rank card in that style, with the colors in cardColor and cardAccent next to it.
  | { type: 'choice'; default: string; options: { value: string; label: string }[]; cards?: true }
  // Points of a curve drawn by hand, each a level and the XP it takes. Empty until someone draws one.
  // The website's editor also works with curve, levelXp, xp and cooldown next to it.
  | { type: 'curve' }
  // Unless optional, a module can't be turned on until its channel is picked.
  | { type: 'channel'; optional?: boolean; category?: boolean }
  // voice: voice channels can be picked too.
  // narrows: none means everywhere, so a rule must not lose its last one by accident.
  | { type: 'channels'; voice?: true; narrows?: true }
  | { type: 'members' }
  // give: the bot hands these roles out, so only harmless ones are allowed.
  | { type: 'roles'; give?: boolean }
  // Holds nothing: it starts the module's action of the same name. confirm is what the website asks first.
  | { type: 'button'; button: string; confirm: string }
  // The website crops uploads to exactly this size.
  | { type: 'image'; width: number; height: number }
  // Any number of entries with settings of their own. Each gets a lasting id. titleKey names the field that titles it,
  // and prefix goes in front of that title. open: they are edited right there instead of on pages of their own. first: a new list starts with one.
  | { type: 'list'; open?: true; first?: true; item: string; titleKey: string; prefix?: string; max: number; fields: Fields }
);

export interface Fields {
  [key: string]: Field;
}

interface ValueOf {
  text: string;
  number: number;
  toggle: boolean;
  color: string;
  emoji: string;
  choice: string;
  curve: [level: number, xp: number][];
  channel: string | null;
  channels: string[];
  members: string[];
  roles: string[];
  image: string | null;
  button: null;
}

export type Values<S extends Fields> = {
  [K in keyof S]: S[K] extends { type: 'list'; fields: infer F extends Fields }
    ? Item<F>[]
    : S[K]['type'] extends keyof ValueOf
      ? ValueOf[S[K]['type']]
      : never;
};

/** One entry of a list setting. */
export type Item<F extends Fields> = Values<F> & { id: string };

export interface Context<S extends Fields> {
  settings: Values<S>;
  store: Store;
}

/** Only events that say which server they are about, so the right settings can be looked up. */
type GuildEvents = {
  [E in keyof ClientEvents as [Extract<ClientEvents[E][number], Guild | { guild: Guild | null } | { message: { guild: Guild | null } }>] extends [never]
    ? never
    : E]: ClientEvents[E];
};

/** How a module looks on the website. Its filled icon is in web/icons.js. Without one there, the website draws the symbol from here. */
export interface Look {
  /** Its color, from 0 to 360 around the color wheel, or gray without one. The website picks the brightness, so that any two go together. */
  hue?: number;
  /** Paths on a 24 by 24 grid, drawn as lines. */
  icon: string[];
  /** Something it might post, for the front page. <@0> is whoever is looking. */
  sample?: {
    content?: string;
    embed?: { title?: string; description: string; color: number; footer?: { text: string }; fields?: { name: string; value: string }[] };
    /** style: Discord's number for the color. */
    buttons?: { label: string; style: number }[];
    reactions?: string[];
  };
}

export interface PageRequest {
  member: GuildMember;
  method: string;
  /** What comes after the page's own address. */
  path: string[];
  query: URLSearchParams;
  body(): Promise<Record<string, unknown>>;
  /** A form with files, of up to so many bytes. */
  form(most: number): Promise<FormData>;
}

export interface OpenRequest {
  method: string;
  path: string[];
  query: URLSearchParams;
  headers: { authorization?: string };
  form(): Promise<URLSearchParams>;
}

/** What a preview shows instead of a message: voice channels that nobody can join. isOpen: the one being edited. */
export interface ChannelList {
  category: string | null;
  channels: { name: string; isOpen: boolean }[];
}

/** A page of charts. The website draws it without knowing what it is about. Days are written like 2026-12-29. */
export interface Report {
  /** The first day there are numbers for. */
  since: string | null;
  charts: {
    label: string;
    /** The number for the whole period. */
    value: string;
    note?: string;
    /** What a point counts: one, and more than one. */
    unit: [string, string];
    points: { from: string; to: string; value: number }[];
    /** It is how many there are, not how many were added, so the points don't add up and the line needn't start at 0. */
    isLevel?: true;
    /** share: how long its bar is, from 0 to 1. */
    tops?: { title: string; rows: { name: string; value: string; share: number }[] }[];
  }[];
}

export interface Module<S extends Fields> {
  /** The name of the module's folder. Saved in the database: never change it once the module is live. */
  id: string;
  name: string;
  description: string;
  look?: Look;
  intents?: GatewayIntentBits[];
  /** What the bot needs in a server for this module. Asked for in the invite link. */
  permissions?: PermissionsString[];
  /** Keys are saved in the database: never change them once the module is live. */
  settings: S;
  /** SQL that creates the module's own tables, reached through store.db. Runs at every start. */
  tables?: string;
  /** Turns settings saved by an older version into today's shape. Runs whenever they are read. */
  upgrade?(saved: Settings): Settings;
  /**
   * An option whose name says it all has just that as its description, such as Member, and the website leaves it out.
   */
  commands?: {
    data: RESTPostAPIChatInputApplicationCommandsJSONBody;
    /** What a server's settings change about it, such as who can see it. */
    adapt?(settings: Values<S>): Partial<RESTPostAPIChatInputApplicationCommandsJSONBody>;
    run(interaction: ChatInputCommandInteraction<'cached'>, context: Context<S>): Promise<unknown>;
    autocomplete?(interaction: AutocompleteInteraction<'cached'>, context: Context<S>): Promise<unknown>;
  }[];
  /** Who SHIELD stands for here, if not administrators. */
  shieldedFor?: string;
  /** Entries in the menu of every message, under Apps. A command can't know which message someone replies to, and these can. */
  messageMenu?: { name: string; run(interaction: MessageContextMenuCommandInteraction<'cached'>, context: Context<S>): Promise<unknown> }[];
  /**
   * Handles the module's buttons, menus and forms. Their custom ids start with "<module id>:", and args is the rest,
   * split at each ":". In a private message they start with "<module id>@<server id>:" instead.
   */
  component?(
    interaction: MessageComponentInteraction | ModalSubmitInteraction,
    context: Context<S> & { guild: Guild },
    ...args: string[]
  ): Promise<unknown>;
  events?: { [E in keyof GuildEvents]?: (context: Context<S>, ...args: GuildEvents[E]) => Promise<unknown> };
  /**
   * Checks what single fields can't, such as names that must differ. Throws a FormError.
   * isTaken says whether one of the bot's own commands has a name.
   */
  check?(settings: Values<S>, isTaken: (name: string) => boolean, guild: Guild): void;
  /** What the feature knows about a member, for custom commands: { level: '5' } is used as {user.level}. */
  facts?(context: Context<S>, member: GuildMember): Record<string, string>;
  /** What the feature knows about how a new member got here, for the welcome message: { invitername: 'Robin' }. */
  joined?(context: Context<S>, member: GuildMember): Promise<Record<string, string>>;
  /** Why a text can't be posted in a channel for a member, or null. For what members write in a form: the bot posts it, so no rule about messages sees it. */
  refuses?(context: Context<S>, member: GuildMember, channelId: string, text: string): string | null;
  /** Commands that a server makes for itself. */
  custom?: {
    commands(settings: Values<S>): RESTPostAPIChatInputApplicationCommandsJSONBody[];
    run(interaction: ChatInputCommandInteraction<'cached'>, context: Context<S>): Promise<unknown>;
  };
  /** What the buttons in the settings do, by their key. Returns what to tell the admin. */
  actions?: { [key: string]: (context: Context<S>, member: GuildMember) => Promise<string> };
  /** Runs after an admin saves. Returns a warning for them if something didn't work. */
  saved?(context: Context<S> & { enabled: boolean }, guild: Guild, by: GuildMember): Promise<string | undefined>;
  /** Runs when the server's staff roles change, for access that was given to them. */
  staffChanged?(context: Context<S>, guild: Guild): Promise<unknown>;
  /** What it posts stays in a channel, so saved() also runs when the server's default embed color changes. */
  stays?: true;
  /** Hides the Send Test button. */
  noTest?: true;
  /** What the module would post, as shown on the website and sent by its Send Test button. */
  messages?(
    context: Context<S>,
    member: GuildMember,
    /** Position of the list entry being edited, if any. */
    focus?: number,
    /** The tab that is open on the website. */
    tab?: string,
  ): Promise<{ label: string; channel: string | null; message: MessageCreateOptions; reactions?: string[]; channels?: ChannelList; /** Whose name and picture it has, if not the bot's. */ as?: GuildMember }[]>;
  /** A page of its own on the website, at #page/<server>/<module>. It decides for itself who may see what, whether or not they may open the dashboard. */
  page?: {
    /** Without one it has no tab, and only answers what the website draws among its settings. See PARTS in web/pages.js. */
    name?: string;
    /** What it is called where every member finds it, if it is for all of them. */
    forAll?: string;
    mayOpen(context: Context<S> & { guild: Guild }, member: GuildMember): boolean;
    /** Answers with JSON, or with a Download. */
    answer(context: Context<S> & { guild: Guild }, request: PageRequest): Promise<unknown>;
    /** A file for whoever has the secret link that an administrator made. See links in export.ts. */
    shared?(context: Context<S> & { guild: Guild }, file: string, isFull: boolean): Promise<string | null>;
  };
  /** A page at #<path>/<server> for people who may not be members, such as those who are banned. It decides for itself who gets an answer. */
  visitor?: {
    path: string;
    answer(context: Context<S> & { guild: Guild }, user: { id: string }, request: Pick<PageRequest, 'method' | 'body' | 'path'>): Promise<unknown>;
  };
  /** Answers other programs at /<path>/<server>/…, where nobody is logged in. */
  open?: { path: string; answer(context: Context<S> & { guild: Guild }, request: OpenRequest): Promise<{ status: number; to?: string; body?: unknown; headers?: Record<string, string> }> };
  /** Only administrators can see and change it, and not everyone with dashboard access. */
  adminOnly?: true;
  /** Numbers and charts that those with dashboard access can read, in a tab of the module's page. */
  report?: { name: string; read(store: Store, guild: Guild, days: number): Promise<Report> };
  /** What people set for themselves, in their profile. Reached with store.get(personOf(userId), page). */
  personal?: Personal<any>;
  /** Runs every few seconds, for work that has to survive a restart. */
  tick?(client: Client<true>, store: Store): Promise<unknown>;
}

export type AnyModule = Module<any>;

/**
 * A page of everyone's profile on the website, for something they set for themselves. It is the same in every server, and anyone who
 * logs in can open it.
 */
export interface Personal<S extends Fields> {
  /** The module's. */
  id: string;
  name: string;
  description: string;
  look?: Look;
  /** Only types that work without a server: text, number, toggle, color, choice and image. */
  settings: S;
  /** Brings what someone saved before up to date. */
  upgrade?(saved: Settings): Settings;
  /** What it looks like, as shown next to the settings. */
  preview(context: Context<S>, user: User): Promise<{ label: string; message: MessageCreateOptions }[]>;
}

export const definePersonal = <const S extends Fields>(page: Personal<S>): Personal<S> => page;

/** Gives each module's code typed settings. */
export const defineModule = <const S extends Fields>(module: Module<S>): AnyModule => module;
