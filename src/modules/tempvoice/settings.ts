import type { Fields, Item, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

/** Who can get into a channel. */
export const ACCESS = [
  { value: 'open', label: 'Everyone', description: 'Anyone can see it and join.' },
  { value: 'locked', label: 'Invited People', description: 'Anyone can see it, but only invited people can join.' },
  { value: 'hidden', label: 'Invited People, Hidden', description: 'Only invited people can see it and join.' },
] as const;
export type Access = (typeof ACCESS)[number]['value'];

const creator = {
  name: {
    type: 'text', emoji: 'standard',
    label: 'Creator Channel Name',
    help: 'Created by the bot.',
    default: '➕ Create Channel',
    maxLength: 100,
  },
  kind: {
    type: 'choice',
    label: 'Channel Type',
    help: "Voice: created by joining, with this channel's permissions and bitrate. Text: created with a button, with the category's permissions.",
    default: 'voice',
    options: [
      { value: 'voice', label: 'Voice' },
      { value: 'text', label: 'Text' },
    ],
  },
  prompt: { type: 'text', multiline: true, label: 'Message', default: 'Press the button to get a text channel of your own.', maxLength: 1500, showIf: { field: 'kind', is: ['text'] } },
  category: { type: 'channel', category: true, optional: true, label: 'Category', help: 'Also used for new channels.' },
  channelName: {
    type: 'text', emoji: 'standard',
    label: 'Channel Name',
    section: 'New Channels',
    default: "{username}'s Channel",
    maxLength: 100,
    placeholders: { User: common('username'), Channel: { number: { label: 'Channel Number', help: 'Lowest available number, such as 2.' } } },
  },
  limit: { type: 'number', half: true, label: 'Member Limit', help: '0 for no limit.', default: 0, min: 0, max: 99, showIf: { field: 'kind', is: ['voice'] } },
  idle: { type: 'number', half: true, label: 'Delete After', help: 'Time without new messages.', unit: 'hours', default: 24, min: 1, max: 720, showIf: { field: 'kind', is: ['text'] } },
  access: { type: 'choice', half: true, label: 'Who Can Join', help: 'Initial setting. Owners can change it if permitted.', default: 'open', options: ACCESS.map(({ value, label }) => ({ value, label })) },
} as const satisfies Fields;

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can create channels. Everyone if empty.', tab: 'General', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },
  rename: { type: 'toggle', label: 'Rename Their Channel', section: 'Owner Permissions', default: true },
  resize: { type: 'toggle', label: 'Change Member Limit', help: 'Voice channels only.', default: true },
  kick: { type: 'toggle', label: 'Kick People From Their Channel', help: 'Voice channels only.', default: true },
  guard: { type: 'toggle', label: 'Decide Who Can Join', help: 'Lock, hide, invite and block.', default: true },
  creators: { type: 'list', item: 'Creator Channel', titleKey: 'name', label: 'Creator Channels', help: 'Channels where members create their own.', tab: 'Creator Channels', section: 'Creator Channels', max: 20, fields: creator },
} as const satisfies Fields;

export type VoiceSettings = Values<typeof settings>;
export type Creator = Item<typeof creator>;
