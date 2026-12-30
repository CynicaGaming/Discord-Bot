import { isLink } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import type { Fields, Item, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

/** What {names} are replaced with is in variables.ts. */
const user = {
  ...common('username'),
  'user.account': { label: 'Username', help: 'Unique Discord username.' },
  'user.id': { label: 'User ID', help: '' },
};
const activity = {
  'user.level': { label: 'Level', help: 'Requires Levels.' },
  'user.xp': { label: 'Total XP', help: 'Requires Levels.' },
  'user.messages': { label: 'Messages', help: 'In the last 30 days. Requires Server Stats.' },
  'user.voicehours': { label: 'Hours in Voice', help: 'In the last 30 days. Requires Server Stats.' },
  'user.rank': { label: 'Rank', help: 'Leaderboard position. Requires Levels.' },
};
const server = {
  ...common('server', 'count'),
  'server.boosts': { label: 'Boost Count', help: '' },
  'server.id': { label: 'Server ID', help: '' },
};
const channel = {
  'channel.name': { label: 'Channel Name', help: '' },
  'channel.id': { label: 'Channel ID', help: '' },
};
const random = {
  'random:1-100': { label: 'Random Number', help: 'Whole number between two values.' },
  'choose:heads|tails': { label: 'Random Choice', help: 'Separate options with |.' },
};
const placeholders = {
  User: {
    ...common('user'),
    ...user,
    'user.joined': { label: 'Join Date', help: 'Date the member joined this server.' },
    'user.created': { label: 'Account Created', help: 'Date the Discord account was created.' },
    ...activity,
  },
  Server: { ...server, 'server.created': { label: 'Server Created', help: '' } },
  Channel: { channel: { label: 'Channel Link', help: 'Links to the current channel.' }, ...channel },
  'Date and Time': {
    date: { label: 'Current Date', help: "Shown in each reader's language." },
    time: { label: 'Current Time', help: "Shown in each reader's time zone." },
  },
  Random: random,
};
const text = { placeholders, mentions: true, placeholdersFrom: 'inputs' } as const;
// Discord shows mentions and times as codes in titles and footers.
const plain = { placeholders: { User: { ...user, ...activity }, Server: server, Channel: channel, Random: random }, placeholdersFrom: 'inputs' } as const;
const pictures = {
  placeholders: { User: common('avatar'), Server: { 'server.icon': { label: 'Server Icon', help: '' } } },
  placeholdersFrom: 'inputs',
} as const;

const input = {
  name: { type: 'text', label: 'Name', default: '', maxLength: 32 },
  description: { type: 'text', emoji: 'standard', label: 'Description', default: '', maxLength: 100 },
  kind: {
    type: 'choice',
    label: 'Input Type',
    default: 'text',
    options: [
      { value: 'text', label: 'Text' },
      { value: 'number', label: 'Number' },
      { value: 'member', label: 'Member' },
      { value: 'role', label: 'Role' },
      { value: 'channel', label: 'Channel' },
      { value: 'choice', label: 'Pick From a List' },
    ],
  },
  choices: { type: 'text', emoji: 'standard', label: 'Choices, One per Line', default: '', maxLength: 2500, multiline: true, showIf: { field: 'kind', is: ['choice'] } },
  required: { type: 'toggle', label: 'Required', default: true },
} as const satisfies Fields;

const link = {
  label: { type: 'text', emoji: 'standard', label: 'Text', default: '', maxLength: 80 },
  url: { type: 'text', label: 'Link', default: '', maxLength: 500 },
} as const satisfies Fields;

const action = {
  kind: {
    type: 'choice',
    label: 'Action',
    default: 'give',
    options: [
      { value: 'give', label: 'Give Roles' },
      { value: 'remove', label: 'Remove Roles' },
      { value: 'toggle', label: 'Toggle Roles' },
      { value: 'post', label: 'Post in a Channel' },
      { value: 'dm', label: 'Send a Private Message' },
    ],
  },
  roles: { type: 'roles', give: true, label: 'Roles', showIf: { field: 'kind', is: ['give', 'remove', 'toggle'] } },
  target: {
    type: 'choice',
    label: 'For',
    default: 'user',
    options: [
      { value: 'user', label: 'Command User' },
      { value: 'member', label: 'Entered Member' },
    ],
    showIf: { field: 'kind', is: ['give', 'remove', 'toggle'] },
  },
  channel: { type: 'channel', label: 'Channel', showIf: { field: 'kind', is: ['post'] } },
  message: { type: 'text', label: 'Message', default: '', maxLength: 2000, multiline: true, placeholders, mentions: true, showIf: { field: 'kind', is: ['post', 'dm'] } },
} as const satisfies Fields;

const command = {
  name: { type: 'text', label: 'Name', default: '', maxLength: 32 },
  description: { type: 'text', emoji: 'standard', label: 'Description', help: "Shown in Discord's command list.", default: '', maxLength: 100 },
  message: { type: 'text', label: 'Reply', default: '', maxLength: 2000, multiline: true, optional: true, ...text },
  hidden: { type: 'toggle', label: 'Ephemeral Reply', help: 'Only visible to the member who used the command.', default: false },

  embed: { type: 'toggle', header: true, label: 'Embed', section: 'Embed', default: false },
  embedTitle: { type: 'text', emoji: 'any', label: 'Title', default: '', maxLength: 200, optional: true, showIf: 'embed', ...plain },
  embedText: { type: 'text', label: 'Text', default: '', maxLength: 3500, multiline: true, optional: true, showIf: 'embed', ...text },
  embedColor: { type: 'color', label: 'Color', default: '', embed: true, showIf: 'embed' },
  embedImage: { type: 'text', label: 'Image Link', default: '', maxLength: 500, optional: true, showIf: 'embed', ...pictures },
  embedThumbnail: { type: 'text', label: 'Thumbnail Link', default: '', maxLength: 500, optional: true, showIf: 'embed', ...pictures },
  embedFooter: { type: 'text', emoji: 'standard', label: 'Footer', default: '', maxLength: 500, optional: true, showIf: 'embed', ...plain },

  random: { type: 'toggle', header: true, label: 'Random Replies', section: 'Random Replies', default: false },
  replies: {
    type: 'list',
    item: 'Reply',
    titleKey: 'message',
    label: 'Other Replies',
    help: 'The reply above is also included.',
    max: 50,
    showIf: 'random',
    fields: { message: { type: 'text', label: 'Reply', default: '', maxLength: 2000, multiline: true, placeholders, mentions: true } },
  },

  buttons: { type: 'toggle', header: true, label: 'Link Buttons', section: 'Link Buttons', default: false },
  links: { type: 'list', item: 'Button', titleKey: 'label', label: 'Buttons', help: 'Up to five.', max: 5, showIf: 'buttons', fields: link },

  asks: { type: 'toggle', header: true, label: 'Ask for Input', help: 'Adds options to the command, such as a member or a number.', section: 'Ask for Input', default: false },
  inputs: { type: 'list', item: 'Input', titleKey: 'name', label: 'Inputs', max: 25, showIf: 'asks', fields: input },

  acts: { type: 'toggle', header: true, label: 'More Actions', help: 'Such as giving roles or posting in a channel.', section: 'More Actions', default: false },
  actions: { type: 'list', item: 'Action', titleKey: 'kind', label: 'Actions', help: 'Performed in order.', max: 10, showIf: 'acts', fields: action },

  // Administrators skip all of these.
  limited: { type: 'toggle', header: true, label: 'Permissions', section: 'Permissions', default: false },
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: "Everyone if empty. Members with Discord's Administrator permission are exempt.", showIf: 'limited' },
  blockedRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.', showIf: 'limited' },
  channels: { type: 'channels', half: true, label: 'Allowed Channels', help: 'All channels if empty. Includes threads.', showIf: 'limited' },
  ignoredChannels: { type: 'channels', half: true, label: 'Ignored Channels', showIf: 'limited' },

  cools: { type: 'toggle', header: true, label: 'Cooldown', section: 'Cooldown', default: false },
  cooldown: { type: 'number', label: 'Duration', unit: 'seconds', default: 30, min: 1, max: 86400, showIf: 'cools' },
  cooldownFor: {
    type: 'choice',
    label: 'Applies To',
    default: 'member',
    options: [
      { value: 'member', label: 'Each Member' },
      { value: 'server', label: 'Entire Server' },
    ],
    showIf: 'cools',
  },
} as const satisfies Fields;

export const settings = {
  ignoredChannels: { type: 'channels', half: true, label: 'Ignored Channels', help: "Custom commands are disabled here, including threads. Members with Discord's Administrator permission are exempt.", tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Can't use any custom command." },
  // Discord allows 100 commands per server, and the bot's own need a few.
  commands: { type: 'list', item: 'Command', titleKey: 'name', prefix: '/', label: 'Commands', tab: 'Commands', section: 'Commands', max: 90, fields: command },
} as const satisfies Fields;

export type CommandSettings = Values<typeof settings>;
export type Command = Item<typeof command>;
export type Input = Item<typeof input>;

/** What Discord accepts as the name of a command or input. */
const NAME = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;

/** Checks that need more than one field. `isTaken` says if one of the bot's own commands has a name. */
export function check({ commands }: CommandSettings, isTaken: (name: string) => boolean) {
  const names = new Set<string>();
  commands.forEach((command, index) => {
    const fail = (problem: string) => new FormError(`Command ${index + 1}: ${problem}`);
    const checkName = (name: string, what: string) => {
      if (!NAME.test(name) || name !== name.toLowerCase()) throw fail(`${what} can only have lowercase letters, numbers, - and _, without spaces.`);
    };
    checkName(command.name, 'Name');
    if (isTaken(command.name)) throw fail(`/${command.name} is already one of the bot's own commands.`);
    if (names.has(command.name)) throw fail(`The name /${command.name} is used by more than one command.`);
    names.add(command.name);

    const inputs = command.asks ? command.inputs : [];
    const seen = new Set<string>();
    for (const { name } of inputs) {
      checkName(name, `Input name "${name}"`);
      if (seen.has(name)) throw fail(`The input name ${name} is used more than once.`);
      seen.add(name);
    }
    if (command.embed && !command.embedTitle && !command.embedText && !command.embedImage) throw fail('The embed needs a title, text or image.');
    if (command.buttons) {
      for (const { label, url } of command.links) if (!isLink(url)) throw fail(`The link of "${label}" must start with https://.`);
    }
    const actions = command.acts ? command.actions : [];
    for (const { kind, roles, target } of actions) {
      if (!['give', 'remove', 'toggle'].includes(kind)) continue;
      if (!roles.length) throw fail('Select roles for every action.');
      if (target === 'member' && !inputs.some((i) => i.kind === 'member')) throw fail('Add a member input to use Entered Member.');
    }
    if (!command.message && !command.embed && !(command.random && command.replies.length) && !actions.length) throw fail('Add a reply or an action.');
  });
}
