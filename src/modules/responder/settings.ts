import { ruleSwitch } from '../../core/messages.ts';
import type { Fields, Item, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const response = {
  enabled: { ...ruleSwitch, label: 'Response On' },
  words: { type: 'text', lines: true, label: 'Words, One per Line', help: 'Matches whole words and phrases, ignoring case. Add * for partial matches: help* also matches helping.', default: '', maxLength: 2000 },
  match: {
    type: 'choice', label: 'Where', default: 'anywhere',
    options: [{ value: 'anywhere', label: 'Anywhere' }, { value: 'start', label: 'At the Start' }, { value: 'all', label: 'Entire Message' }],
  },

  text: { type: 'text', label: 'Message', default: '', maxLength: 1500, multiline: true, mentions: true, optional: true, placeholders: { User: common('user', 'username'), Server: common('server', 'count') }, section: 'Response' },
  embed: { type: 'toggle', label: 'Send as Embed', default: false },
  quote: { type: 'toggle', label: 'Reply to the Message', default: true },
  emoji: { type: 'emoji', label: 'Reaction', help: 'Added to the message. Works with or without a response.', default: '' },

  channels: { type: 'channels', narrows: true, label: 'Channels', help: 'All channels if empty. Includes threads.', section: 'Limits' },
  cooldown: { type: 'number', label: 'Cooldown', help: 'For each channel.', unit: 'seconds', default: 10, min: 0, max: 86_400 },
} as const satisfies Fields;

export const settings = {
  ignoredChannels: { type: 'channels', half: true, label: 'Ignored Channels', help: 'Includes threads.', tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles' },
  responses: { type: 'list', item: 'Response', titleKey: 'words', label: 'Responses', help: 'The first one that matches is used.', tab: 'Responses', section: 'Responses', max: 100, fields: response },
} as const satisfies Fields;
export type ResponderSettings = Values<typeof settings>;
export type Response = Item<typeof response>;
