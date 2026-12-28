import type { Fields, Item, Values } from '../../core/module.ts';
import { kindFields, kinds } from '../../core/messages.ts';
import { common } from '../../core/placeholders.ts';

/** What can happen to whoever breaks a rule. */
const punishment = {
  punish: {
    type: 'choice',
    label: 'Punishment',
    section: 'Actions',
    default: 'none',
    options: [
      { value: 'none', label: 'None' },
      { value: 'timeout', label: 'Time Out' },
      { value: 'kick', label: 'Kick' },
      { value: 'ban', label: 'Ban' },
    ],
  },
  minutes: { type: 'number', label: 'Time Out For', unit: 'minutes', default: 10, min: 1, max: 40_320, showIf: { field: 'punish', is: ['timeout'] } },
} as const satisfies Fields;

const tell = {
  tell: { type: 'toggle', header: true, label: 'Private Message', section: 'Private Message', default: false },
  message: {
    type: 'text',
    label: 'Message',
    help: "Sent each time the rule is broken. Many members don't accept private messages.",
    default: 'You broke a rule in {server}: {rule}.',
    maxLength: 1500,
    multiline: true,
    placeholders: {
      Rule: { rule: { label: 'Rule Name', help: 'The name of the rule that was broken.' } },
      User: common('user', 'username'),
      Server: common('server'),
    },
    showIf: 'tell',
  },
} as const satisfies Fields;

const name = { type: 'text', label: 'Name', default: '', maxLength: 60 } as const;

const rule = {
  name,
  kind: {
    type: 'choice',
    label: 'Rule Type',
    default: 'words',
    options: [...kinds, { value: 'spam', label: 'Sending Messages Too Fast' }, { value: 'repeat', label: 'Repeating The Same Message' }],
  },
  ...kindFields,
  count: { type: 'number', half: true, label: 'Messages', default: 5, min: 2, max: 30, showIf: { field: 'kind', is: ['spam', 'repeat'] } },
  seconds: { type: 'number', half: true, label: 'Within', unit: 'seconds', default: 5, min: 1, max: 60, showIf: { field: 'kind', is: ['spam', 'repeat'] } },

  remove: { type: 'toggle', label: 'Delete The Message', section: 'Actions', default: true },
  ...punishment,
  // The section starts with the switch above.
  punish: { ...punishment.punish, section: undefined },
  strikes: {
    type: 'number',
    half: true,
    label: 'Punish After',
    help: 'How many times a member has to break this rule first.',
    unit: 'times',
    default: 1,
    min: 1,
    max: 100,
    showIf: { field: 'punish', is: ['timeout', 'kick', 'ban'] },
  },
  window: { type: 'number', half: true, label: 'Within', unit: 'hours', default: 24, min: 1, max: 8760, showIf: { field: 'punish', is: ['timeout', 'kick', 'ban'] } },
  ...tell,
} as const satisfies Fields;

const joinRule = {
  name,
  kind: {
    type: 'choice',
    label: 'Rule Type',
    default: 'age',
    options: [
      { value: 'age', label: 'New Discord Account' },
      { value: 'picture', label: 'No Profile Picture' },
      { value: 'words', label: 'Name Contains Words' },
    ],
  },
  days: { type: 'number', label: 'Account Younger Than', unit: 'days', default: 7, min: 1, max: 3650, showIf: { field: 'kind', is: ['age'] } },
  words: kindFields.words,
  ...punishment,
  ...tell,
} as const satisfies Fields;

export const settings = {
  rules: { type: 'list', item: 'Rule', titleKey: 'name', label: 'Message Rules', tab: 'Message Rules', section: 'Message Rules', max: 50, fields: rule },
  joinRules: { type: 'list', item: 'Rule', titleKey: 'name', label: 'New Member Rules', tab: 'New Member Rules', section: 'New Member Rules', max: 20, fields: joinRule },
  log: { type: 'channel', optional: true, label: 'Log Channel', help: 'Everything Auto Mod does is posted here.', tab: 'General', section: 'Log' },
  ignoredChannels: { type: 'channels', half: true, label: 'Ignored Channels', help: 'Message rules are off in these channels and their threads.', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Members with any of these roles are left alone. So is anyone who can manage messages.' },
} as const satisfies Fields;

export type ModSettings = Values<typeof settings>;
export type Rule = Item<typeof rule>;
export type JoinRule = Item<typeof joinRule>;
