import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import { dayOptions } from '../../core/zone.ts';

const placeholders = {
  User: {
    ...common('user', 'username'),
    level: { label: 'New Level', help: '' },
    xp: { label: 'Total XP', help: '' },
    rank: { label: 'Rank', help: 'Leaderboard position.' },
  },
  Server: common('server'),
};

const reward = {
  level: { type: 'number', label: 'Level', default: 5, min: 1, max: 1000 },
  roles: { type: 'roles', give: true, label: 'Roles' },
} as const satisfies Fields;

const boost = {
  name: { type: 'text', label: 'Name', default: 'Double XP', maxLength: 50 },
  percent: { type: 'number', label: 'Extra XP', help: '100% is double.', unit: '%', default: 100, min: 1, max: 900 },
  days: { type: 'choice', label: 'Days', help: "Uses the server's Time Zone in Settings.", default: 'every', options: dayOptions },
  roles: { type: 'roles', half: true, label: 'Roles', help: 'Everyone if empty.' },
  channels: { type: 'channels', voice: true, narrows: true, half: true, label: 'Channels', help: 'Every channel if empty.' },
} as const satisfies Fields;

export const settings = {
  xp: {
    type: 'number',
    label: 'XP Rate',
    tab: 'General',
    section: 'Earning XP',
    unit: 'XP per message',
    default: 20,
    min: 1,
    max: 1000,
  },
  cooldown: {
    type: 'number',
    label: 'Cooldown',
    help: 'Minimum time between messages that earn XP.',
    unit: 'seconds',
    default: 60,
    min: 1,
    max: 86_400,
  },
  curve: {
    type: 'choice',
    label: 'Curve Type',
    partOf: 'curvePoints',
    default: 'exponential',
    options: [
      { value: 'linear', label: 'Linear' },
      { value: 'exponential', label: 'Exponential' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  levelXp: { type: 'number', label: 'XP for Level 1', partOf: 'curvePoints', default: 100, min: 10, max: 100_000, unit: 'XP' },
  growth: { type: 'number', label: 'Growth', partOf: 'curvePoints', default: 5, min: 1, max: 20, unit: '%' },
  curvePoints: { type: 'curve', label: 'XP Curve', help: 'XP required for each level. Changes also apply to XP already earned.' },

  voice: { type: 'toggle', header: true, label: 'Voice XP', section: 'Voice XP', default: false },
  voiceXp: {
    type: 'number',
    label: 'XP Rate',
    help: 'Excludes members who are alone, deafened or in the AFK channel.',
    unit: 'XP per minute',
    default: 5,
    min: 1,
    max: 1000,
    showIf: 'voice',
  },

  destination: {
    type: 'choice',
    label: 'Message Destination',
    section: 'Level-Up Message',
    default: 'here',
    options: [
      { value: 'here', label: 'Same Channel' },
      { value: 'channel', label: 'Specific Channel' },
      { value: 'dm', label: 'Private Message' },
      { value: 'off', label: 'None' },
    ],
  },
  channel: { type: 'channel', label: 'Channel', showIf: { field: 'destination', is: ['channel'] } },
  message: {
    type: 'text',
    label: 'Message',
    default: 'GG {user}, you reached level {level}!',
    maxLength: 1500,
    multiline: true,
    placeholders,
    showIf: { field: 'destination', is: ['here', 'channel', 'dm'] },
  },

  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: 'No XP is earned here, including threads.', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Earn no XP.' },

  cardImages: {
    type: 'toggle',
    label: 'Show Background Images',
    help: 'Shows the background images members choose for their rank cards.',
    section: 'Rank Cards',
    default: true,
  },

  boosts: { type: 'list', item: 'Boost', titleKey: 'name', label: 'XP Boosts', help: 'Extra XP for messages and voice. If several apply, the highest counts.', tab: 'XP Boosts', section: 'XP Boosts', max: 25, fields: boost },

  rewards: { type: 'list', item: 'Reward', titleKey: 'level', prefix: 'Level ', label: 'Role Rewards', tab: 'Rewards', section: 'Role Rewards', max: 50, fields: reward },
  replace: { type: 'toggle', label: 'Only Keep Highest Reward', help: 'Removes the roles of lower rewards.', default: false },
} as const satisfies Fields;

export type LevelSettings = Values<typeof settings>;
