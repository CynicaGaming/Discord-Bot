import type { Fields, Item, Values } from '../../core/module.ts';
import { byBot, kindFields, kinds, ruleSwitch } from '../../core/messages.ts';
import { common } from '../../core/placeholders.ts';

const none = { value: 'none', label: 'None' };
const harsh = [
  { value: 'timeout', label: 'Time Out' },
  { value: 'kick', label: 'Kick' },
  { value: 'ban', label: 'Ban' },
];

/** What can happen to whoever breaks a rule. */
const punishment = {
  punish: {
    type: 'choice',
    label: 'Punishment',
    help: 'What happens to the member who broke the rule.',
    section: 'Actions',
    default: 'none',
    options: [none, ...harsh],
  },
  minutes: { type: 'number', label: 'Time Out For', help: "How long they can't write or talk.", unit: 'minutes', default: 10, min: 1, max: 40_320, showIf: { field: 'punish', is: ['timeout'] } },
} as const satisfies Fields;

const placeholders = {
  Rule: { rule: { label: 'Rule Name', help: 'The name of the rule that was broken.' } },
  User: common('user', 'username'),
  Server: common('server'),
};

const tell = {
  tell: { type: 'toggle', header: true, label: 'Private Message', help: 'Tells the member what they did wrong.', section: 'Private Message', default: false },
  message: {
    type: 'text',
    label: 'Message',
    help: "Sent each time the rule is broken. Many members don't accept private messages.",
    default: 'You broke a rule in {server}: {rule}.',
    maxLength: 1500,
    multiline: true,
    placeholders,
    showIf: 'tell',
  },
} as const satisfies Fields;

const name = { type: 'text', label: 'Name', help: 'To recognize the rule here and in the logs.', default: '', maxLength: 60 } as const;

const rule = {
  enabled: ruleSwitch,
  name,
  kind: {
    type: 'choice',
    label: 'Rule Type',
    default: 'words',
    help: 'Bots are left alone, except by Any Message and Sent by a Bot. Those can only delete what a bot wrote, not punish it.',
    options: [
      ...kinds,
      { value: 'spam', label: 'Sending Messages Too Fast' },
      { value: 'repeat', label: 'Repeating the Same Message' },
      byBot,
      { value: 'any', label: 'Any Message' },
    ],
  },
  ...kindFields,
  count: { type: 'number', half: true, label: 'Messages', help: 'How many messages it takes.', default: 5, min: 2, max: 30, showIf: { field: 'kind', is: ['spam', 'repeat'] } },
  seconds: { type: 'number', half: true, label: 'Within', help: 'How quickly those messages have to follow each other.', unit: 'seconds', default: 5, min: 1, max: 60, showIf: { field: 'kind', is: ['spam', 'repeat'] } },

  not: {
    type: 'toggle',
    label: 'Reverse This Rule',
    help: "Applies to the messages that don't fit. Reverse Has an Attachment for a channel that is only for pictures.",
    default: false,
    showIf: { field: 'kind', is: kinds.map((k) => k.value) },
  },
  channels: { type: 'channels', narrows: true, label: 'Channels', help: 'Leave empty for every channel. Their threads are included.' },

  remove: { type: 'toggle', label: 'Delete Message', help: 'Takes the message away right after it is posted.', section: 'Actions', default: true },
  ...punishment,
  // The section starts with the switch above. Only here is there a chat to warn someone in.
  punish: { ...punishment.punish, section: undefined, options: [none, { value: 'warn', label: 'Warning' }, ...harsh] },
  warning: {
    type: 'text',
    label: 'Warning',
    help: 'Posted in the channel where the rule was broken, for everyone to see.',
    default: '{user}, please follow the rules: {rule}.',
    maxLength: 1500,
    multiline: true,
    placeholders,
    showIf: { field: 'punish', is: ['warn'] },
  },
  strikes: {
    type: 'number',
    half: true,
    label: 'Punish After',
    help: 'How many times a member has to break this rule first.',
    unit: 'times',
    default: 1,
    min: 1,
    max: 100,
    showIf: { field: 'punish', is: ['warn', 'timeout', 'kick', 'ban'] },
  },
  window: { type: 'number', half: true, label: 'Within', help: 'Older times no longer count.', unit: 'hours', default: 24, min: 1, max: 8760, showIf: { field: 'punish', is: ['warn', 'timeout', 'kick', 'ban'] } },
  ...tell,
} as const satisfies Fields;

const joinRule = {
  enabled: ruleSwitch,
  name,
  kind: {
    type: 'choice',
    label: 'Rule Type',
    help: 'What to look for when someone joins.',
    default: 'age',
    options: [
      { value: 'age', label: 'New Discord Account' },
      { value: 'picture', label: 'No Profile Picture' },
      { value: 'words', label: 'Name Contains Words' },
    ],
  },
  days: { type: 'number', label: 'Account Younger Than', help: 'Accounts made more recently than this break the rule.', unit: 'days', default: 7, min: 1, max: 3650, showIf: { field: 'kind', is: ['age'] } },
  words: kindFields.words,
  ...punishment,
  ...tell,
} as const satisfies Fields;

export const settings = {
  ignoredChannels: { type: 'channels', half: true, label: 'Ignored Channels', help: 'Message rules are off in these channels and their threads.', tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Members with any of these roles are left alone. Add your moderator roles here if the rules should not apply to them.' },
  rules: { type: 'list', item: 'Rule', titleKey: 'name', label: 'Message Rules', help: 'Checked for every message that is posted.', tab: 'Message Rules', section: 'Message Rules', max: 50, fields: rule },
  joinRules: { type: 'list', item: 'Rule', titleKey: 'name', label: 'New Member Rules', help: 'Checked once, when someone joins.', tab: 'New Member Rules', section: 'New Member Rules', max: 20, fields: joinRule },
} as const satisfies Fields;

export type ModSettings = Values<typeof settings>;
export type Rule = Item<typeof rule>;
export type JoinRule = Item<typeof joinRule>;
