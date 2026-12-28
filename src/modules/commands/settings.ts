import { logField } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import type { Fields, Item, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

/** What {names} are replaced with is in variables.ts. */
const user = {
  ...common('username'),
  'user.account': { label: 'Username', help: "The member's unique Discord username." },
  'user.id': { label: 'User ID', help: "The member's permanent Discord ID." },
};
const activity = {
  'user.level': { label: 'Level', help: "The member's current level. Requires Levels." },
  'user.xp': { label: 'Total XP', help: 'All the XP the member has earned. Requires Levels.' },
  'user.rank': { label: 'Rank', help: "The member's place on the leaderboard. Requires Levels." },
};
const server = {
  ...common('server', 'count'),
  'server.boosts': { label: 'Boost Count', help: 'The number of active boosts on this server.' },
  'server.id': { label: 'Server ID', help: "This server's permanent Discord ID." },
};
const channel = {
  'channel.name': { label: 'Channel Name', help: 'The name of the channel the command was used in.' },
  'channel.id': { label: 'Channel ID', help: "That channel's permanent Discord ID." },
};
const random = {
  'random:1-100': { label: 'Random Number', help: 'A whole number between the two you enter.' },
  'choose:heads|tails': { label: 'Random Choice', help: 'One option, picked at random. Separate them with |.' },
};
const placeholders = {
  User: {
    ...common('user'),
    ...user,
    'user.joined': { label: 'Join Date', help: 'The date the member joined this server.' },
    'user.created': { label: 'Account Created', help: 'The date the member signed up for Discord.' },
    ...activity,
  },
  Server: { ...server, 'server.created': { label: 'Server Created', help: 'The date this server was created.' } },
  Channel: { channel: { label: 'Channel Link', help: 'A clickable link to the channel the command was used in.' }, ...channel },
  'Date And Time': {
    date: { label: 'Current Date', help: "Shown in each reader's own language." },
    time: { label: 'Current Time', help: "Shown in each reader's own time zone." },
  },
  Random: random,
};
const text = { placeholders, mentions: true, placeholdersFrom: 'inputs' } as const;
// Discord shows mentions and times as codes in titles and footers.
const plain = { placeholders: { User: { ...user, ...activity }, Server: server, Channel: channel, Random: random }, placeholdersFrom: 'inputs' } as const;
const pictures = {
  placeholders: { User: common('avatar'), Server: { 'server.icon': { label: 'Server Icon', help: "A link to this server's icon." } } },
  placeholdersFrom: 'inputs',
} as const;

const input = {
  name: { type: 'text', label: 'Name', default: '', maxLength: 32 },
  description: { type: 'text', label: 'Description', default: '', maxLength: 100 },
  kind: {
    type: 'choice',
    label: 'What They Enter',
    default: 'text',
    options: [
      { value: 'text', label: 'Text' },
      { value: 'number', label: 'Number' },
      { value: 'member', label: 'Member' },
      { value: 'role', label: 'Role' },
      { value: 'channel', label: 'Channel' },
      { value: 'choice', label: 'Pick From A List' },
    ],
  },
  choices: { type: 'text', label: 'Choices, One Per Line', default: '', maxLength: 2500, multiline: true, showIf: { field: 'kind', is: ['choice'] } },
  required: { type: 'toggle', label: 'Required', default: true },
} as const satisfies Fields;

const link = {
  label: { type: 'text', label: 'Text', default: '', maxLength: 80 },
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
      { value: 'toggle', label: 'Give Or Remove Roles, Whichever Applies' },
      { value: 'post', label: 'Post In A Channel' },
      { value: 'dm', label: 'Send Them A Private Message' },
    ],
  },
  roles: { type: 'roles', give: true, label: 'Roles', showIf: { field: 'kind', is: ['give', 'remove', 'toggle'] } },
  target: {
    type: 'choice',
    label: 'For',
    default: 'user',
    options: [
      { value: 'user', label: 'Whoever Uses The Command' },
      { value: 'member', label: 'The Member They Enter' },
    ],
    showIf: { field: 'kind', is: ['give', 'remove', 'toggle'] },
  },
  channel: { type: 'channel', label: 'Channel', showIf: { field: 'kind', is: ['post'] } },
  message: { type: 'text', label: 'Message', default: '', maxLength: 2000, multiline: true, placeholders, mentions: true, showIf: { field: 'kind', is: ['post', 'dm'] } },
} as const satisfies Fields;

const command = {
  name: { type: 'text', label: 'Name', default: '', maxLength: 32 },
  description: { type: 'text', label: 'Description', default: '', maxLength: 100 },
  message: { type: 'text', label: 'Reply', default: '', maxLength: 2000, multiline: true, optional: true, ...text },
  hidden: { type: 'toggle', label: 'Ephemeral Reply', help: 'Only the person who used the command sees the reply. It disappears when they dismiss it or restart Discord.', default: false },

  embed: { type: 'toggle', header: true, label: 'Embed', section: 'Embed', default: false },
  embedTitle: { type: 'text', label: 'Title', default: '', maxLength: 200, optional: true, showIf: 'embed', ...plain },
  embedText: { type: 'text', label: 'Text', default: '', maxLength: 3500, multiline: true, optional: true, showIf: 'embed', ...text },
  embedColor: { type: 'color', label: 'Color', default: '#f2b84b', showIf: 'embed' },
  embedImage: { type: 'text', label: 'Image Link', default: '', maxLength: 500, optional: true, showIf: 'embed', ...pictures },
  embedThumbnail: { type: 'text', label: 'Small Image Link', default: '', maxLength: 500, optional: true, showIf: 'embed', ...pictures },
  embedFooter: { type: 'text', label: 'Footer', default: '', maxLength: 500, optional: true, showIf: 'embed', ...plain },

  random: { type: 'toggle', header: true, label: 'Random Replies', section: 'Random Replies', default: false },
  replies: {
    type: 'list',
    item: 'Reply',
    titleKey: 'message',
    label: 'Other Replies',
    max: 50,
    showIf: 'random',
    fields: { message: { type: 'text', label: 'Reply', default: '', maxLength: 2000, multiline: true, placeholders, mentions: true } },
  },

  buttons: { type: 'toggle', header: true, label: 'Link Buttons', section: 'Link Buttons', default: false },
  links: { type: 'list', item: 'Button', titleKey: 'label', label: 'Buttons', max: 5, showIf: 'buttons', fields: link },

  asks: { type: 'toggle', header: true, label: 'Ask For Input', section: 'Ask For Input', default: false },
  inputs: { type: 'list', item: 'Input', titleKey: 'name', label: 'Inputs', max: 25, showIf: 'asks', fields: input },

  acts: { type: 'toggle', header: true, label: 'More Actions', section: 'More Actions', default: false },
  actions: { type: 'list', item: 'Action', titleKey: 'kind', label: 'Actions', max: 10, showIf: 'acts', fields: action },

  // Administrators skip all of these.
  limited: { type: 'toggle', header: true, label: 'Permissions', section: 'Permissions', default: false },
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only these roles can use the command. Leave empty for everyone. Administrators always can.', showIf: 'limited' },
  blockedRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "These roles can't use the command, even if they also have an allowed role.", showIf: 'limited' },
  channels: { type: 'channels', half: true, label: 'Allowed Channels', help: 'The command only works in these channels. Leave empty for all of them. Their threads are included.', showIf: 'limited' },
  ignoredChannels: { type: 'channels', half: true, label: 'Ignored Channels', help: "The command doesn't work in these channels.", showIf: 'limited' },

  cools: { type: 'toggle', header: true, label: 'Cooldown', section: 'Cooldown', default: false },
  cooldown: { type: 'number', label: 'Wait Between Uses', unit: 'seconds', default: 30, min: 1, max: 86400, showIf: 'cools' },
  cooldownFor: {
    type: 'choice',
    label: 'Counted For',
    default: 'member',
    options: [
      { value: 'member', label: 'Each Member' },
      { value: 'server', label: 'The Whole Server' },
    ],
    showIf: 'cools',
  },
} as const satisfies Fields;

export const settings = {
  ignoredChannels: { type: 'channels', half: true, label: 'Ignored Channels', help: "None of your commands work in these channels and their threads. Administrators can always use them.", tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these roles can't use any of your commands." },
  log: logField,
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
    if (names.has(command.name)) throw fail(`There are two commands called /${command.name}.`);
    names.add(command.name);

    const inputs = command.asks ? command.inputs : [];
    const seen = new Set<string>();
    for (const { name } of inputs) {
      checkName(name, `Input name "${name}"`);
      if (seen.has(name)) throw fail(`There are two inputs called ${name}.`);
      seen.add(name);
    }
    if (command.embed && !command.embedTitle && !command.embedText && !command.embedImage) throw fail('The embed needs a title, a text or an image.');
    if (command.buttons) {
      for (const { label, url } of command.links) if (!isLink(url)) throw fail(`The link of "${label}" must start with https://.`);
    }
    const actions = command.acts ? command.actions : [];
    for (const { kind, roles, target } of actions) {
      if (!['give', 'remove', 'toggle'].includes(kind)) continue;
      if (!roles.length) throw fail('An action has no roles.');
      if (target === 'member' && !inputs.some((i) => i.kind === 'member')) throw fail('An action is for the member they enter, so add an input for a member.');
    }
    if (!command.message && !command.embed && !(command.random && command.replies.length) && !actions.length) throw fail('It needs a reply or an action.');
  });
}

export function isLink(text: string) {
  return /^https?:\/\//i.test(text) && URL.canParse(text);
}
