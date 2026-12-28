import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const placeholders = {
  User: {
    ...common('user', 'username'),
    level: { label: 'New Level', help: 'The level the member just reached.' },
    xp: { label: 'Total XP', help: 'All the XP the member has earned.' },
    rank: { label: 'Rank', help: "The member's place on the leaderboard." },
  },
  Server: common('server'),
};

const reward = {
  level: { type: 'number', label: 'Level', help: 'What a member has to reach.', default: 5, min: 1, max: 1000 },
  roles: { type: 'roles', give: true, label: 'Roles', help: 'What they get for it.' },
} as const satisfies Fields;

export const settings = {
  xp: {
    type: 'number',
    label: 'XP Rate',
    help: 'What one message is worth.',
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
    help: 'After earning XP for a message, a member earns nothing for more messages until this has passed. It stops people from leveling up by spamming.',
    unit: 'seconds',
    default: 60,
    min: 1,
    max: 86_400,
  },
  curve: {
    type: 'choice',
    label: 'Kind Of Curve',
    partOf: 'curvePoints',
    default: 'exponential',
    options: [
      { value: 'linear', label: 'Linear' },
      { value: 'exponential', label: 'Exponential' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  levelXp: { type: 'number', label: 'XP For Level 1', partOf: 'curvePoints', default: 100, min: 10, max: 100_000, unit: 'XP' },
  curvePoints: { type: 'curve', label: 'XP Curve', help: 'How much XP each level takes. Changing this moves everyone to the level their XP is worth.' },

  voice: { type: 'toggle', header: true, label: 'Voice XP', help: 'Members also earn XP by talking in voice channels.', section: 'Voice XP', default: false },
  voiceXp: {
    type: 'number',
    label: 'XP Rate',
    help: "Only counts with someone else in the channel. Deafened members and the server's AFK channel don't count.",
    unit: 'XP per minute',
    default: 5,
    min: 1,
    max: 1000,
    showIf: 'voice',
  },

  destination: {
    type: 'choice',
    label: 'Message Destination',
    help: 'Where the bot congratulates a member.',
    section: 'Level-Up Message',
    default: 'here',
    options: [
      { value: 'here', label: 'Where They Leveled Up' },
      { value: 'channel', label: 'A Channel' },
      { value: 'dm', label: 'Private Message' },
      { value: 'off', label: "Don't Send One" },
    ],
  },
  channel: { type: 'channel', label: 'Channel', help: 'Every level-up is announced here.', showIf: { field: 'destination', is: ['channel'] } },
  message: {
    type: 'text',
    label: 'Message',
    help: 'What it says when someone reaches a new level.',
    default: 'GG {user}, you reached level {level}!',
    maxLength: 1500,
    multiline: true,
    placeholders,
    showIf: { field: 'destination', is: ['here', 'channel', 'dm'] },
  },

  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: 'Nobody earns XP in these channels, or in their threads.', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Members with any of these roles earn no XP.' },

  cardImages: {
    type: 'toggle',
    label: 'Show Background Images',
    help: 'Members design their rank card in their profile on this website. While this is off, this server shows its colors, but not the picture behind it.',
    section: 'Rank Cards',
    default: true,
  },

  rewards: { type: 'list', item: 'Reward', titleKey: 'level', prefix: 'Level ', label: 'Role Rewards', help: 'Roles that members get by reaching a level.', tab: 'Rewards', section: 'Role Rewards', max: 50, fields: reward },
  replace: { type: 'toggle', label: 'Only Keep Highest Reward', help: 'Takes away the roles of earlier rewards when a member reaches a later one.', default: false },
} as const satisfies Fields;

export type LevelSettings = Values<typeof settings>;
