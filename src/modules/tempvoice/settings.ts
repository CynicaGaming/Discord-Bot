import { logField } from '../../core/log.ts';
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
    help: 'The bot makes this voice channel. Whoever joins it gets a new channel of their own, with the same permissions and bitrate as this one has in Discord.',
    default: '➕ Create Channel',
    maxLength: 100,
  },
  category: { type: 'channel', category: true, optional: true, label: 'Category', help: "Where it goes. New channels appear next to it." },
  channelName: {
    type: 'text',
    label: 'Channel Name',
    section: 'New Channels',
    default: "{username}'s Channel",
    maxLength: 100,
    placeholders: { User: common('username'), Channel: { number: { label: 'Channel Number', help: 'The lowest number that is free, such as 2.' } } },
  },
  limit: { type: 'number', half: true, label: 'Member Limit', help: '0 means no limit.', default: 0, min: 0, max: 99 },
  access: { type: 'choice', half: true, label: 'Who Can Join', default: 'open', options: ACCESS.map(({ value, label }) => ({ value, label })) },
} as const satisfies Fields;

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can make a channel. Leave empty for everyone.', tab: 'General', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these can't make a channel, even if they also have an allowed role." },
  staff: { type: 'roles', label: 'Staff Roles', help: "They can see, join and manage every temporary channel, and its owner can't remove them." },
  rename: { type: 'toggle', label: 'Rename Their Channel', section: 'What Channel Owners Can Do', default: true },
  resize: { type: 'toggle', label: 'Change The Member Limit', default: true },
  guard: { type: 'toggle', label: 'Decide Who Can Join', help: 'They can lock or hide their channel, invite people and remove people.', default: true },
  remember: { type: 'toggle', label: 'Remember Their Choices', help: "A member's next channel starts with the name, limit and people they chose last time.", section: 'Channels', default: true },
  words: {
    type: 'text',
    label: 'Blocked Words In Names, One Per Line',
    help: 'Matches whole words and phrases, in any capitalization. Add * at the start or end to match part of a word: scam* also finds scammer.',
    default: '',
    maxLength: 4000,
    multiline: true,
    optional: true,
  },
  log: logField,
  creators: { type: 'list', item: 'Creator Channel', titleKey: 'name', label: 'Creator Channels', tab: 'Creator Channels', section: 'Creator Channels', max: 20, fields: creator },
} as const satisfies Fields;

export type VoiceSettings = Values<typeof settings>;
export type Creator = Item<typeof creator>;
