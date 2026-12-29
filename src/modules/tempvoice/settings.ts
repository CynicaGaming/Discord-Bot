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
    type: 'text',
    label: 'Creator Channel Name',
    help: 'The bot makes this channel, and members start from it.',
    default: '➕ Create Channel',
    maxLength: 100,
  },
  kind: {
    type: 'choice',
    label: 'Channel Type',
    help: 'Voice: whoever joins it gets a voice channel with the same permissions and bitrate. Text: whoever presses its button gets a text channel with the permissions of its category.',
    default: 'voice',
    options: [
      { value: 'voice', label: 'Voice' },
      { value: 'text', label: 'Text' },
    ],
  },
  prompt: { type: 'text', multiline: true, label: 'Message', help: 'What members read above the button.', default: 'Press the button to get a text channel of your own.', maxLength: 1500, showIf: { field: 'kind', is: ['text'] } },
  category: { type: 'channel', category: true, optional: true, label: 'Category', help: "Where it goes. New channels appear next to it." },
  channelName: {
    type: 'text',
    label: 'Channel Name',
    help: 'What each new channel is called.',
    section: 'New Channels',
    default: "{username}'s Channel",
    maxLength: 100,
    placeholders: { User: common('username'), Channel: { number: { label: 'Channel Number', help: 'The lowest number that is free, such as 2.' } } },
  },
  limit: { type: 'number', half: true, label: 'Member Limit', help: '0 means no limit.', default: 0, min: 0, max: 99, showIf: { field: 'kind', is: ['voice'] } },
  idle: { type: 'number', half: true, label: 'Delete After', help: 'How long nobody has written anything.', unit: 'hours', default: 24, min: 1, max: 720, showIf: { field: 'kind', is: ['text'] } },
  access: { type: 'choice', half: true, label: 'Who Can Join', help: 'How a channel starts out. Its owner may change it, if allowed.', default: 'open', options: ACCESS.map(({ value, label }) => ({ value, label })) },
} as const satisfies Fields;

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can make a channel. Leave empty for everyone.', tab: 'General', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these can't make a channel, even if they also have an allowed role." },
  rename: { type: 'toggle', label: 'Rename Their Channel', help: 'They can give it a name of their own.', section: 'Owner Permissions', default: true },
  resize: { type: 'toggle', label: 'Change Member Limit', help: 'They can set how many people fit in. For voice channels.', default: true },
  kick: { type: 'toggle', label: 'Kick People From Their Channel', help: 'They can send someone out of it. For voice channels.', default: true },
  guard: { type: 'toggle', label: 'Decide Who Can Join', help: 'They can lock or hide their channel, invite people and block people.', default: true },
  creators: { type: 'list', item: 'Creator Channel', titleKey: 'name', label: 'Creator Channels', help: 'Members make their own channel from one of these.', tab: 'Creator Channels', section: 'Creator Channels', max: 20, fields: creator },
} as const satisfies Fields;

export type VoiceSettings = Values<typeof settings>;
export type Creator = Item<typeof creator>;
