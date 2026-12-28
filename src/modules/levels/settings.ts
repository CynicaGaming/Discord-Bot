import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import { CARD } from './card.ts';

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
  level: { type: 'number', label: 'Level', default: 5, min: 1, max: 1000 },
  roles: { type: 'roles', give: true, label: 'Roles' },
} as const satisfies Fields;

/** What a rank card looks like. A server has these, and so does every member. */
export const cardFields = {
  cardImage: { type: 'image', label: 'Background Image', ...CARD },
  cardColor: { type: 'color', label: 'Background Color', default: '#1f3a47' },
  cardAccent: { type: 'color', label: 'Accent', default: '#f2b84b' },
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
    help: 'After earning XP for a message, a member earns nothing for more messages until this has passed. It stops people from leveling up by spamming.',
    unit: 'seconds',
    default: 60,
    min: 1,
    max: 86_400,
  },
  curve: {
    type: 'choice',
    label: 'XP Curve',
    help: 'Linear: every level takes the same XP. Exponential: each level takes 10% more than the one before. Changing this moves everyone to the level their XP is worth.',
    default: 'exponential',
    options: [
      { value: 'linear', label: 'Linear' },
      { value: 'exponential', label: 'Exponential' },
    ],
  },
  levelXp: { type: 'number', label: 'XP For Level 1', default: 100, min: 10, max: 100_000, unit: 'XP' },

  voice: { type: 'toggle', header: true, label: 'Voice XP', section: 'Voice XP', default: false },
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
    section: 'Level-Up Message',
    default: 'here',
    options: [
      { value: 'here', label: 'Where They Leveled Up' },
      { value: 'channel', label: 'A Channel' },
      { value: 'dm', label: 'Private Message' },
      { value: 'off', label: "Don't Send One" },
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

  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: 'Nobody earns XP in these channels, or in their threads.', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Members with any of these roles earn no XP.' },

  rewards: { type: 'list', item: 'Reward', titleKey: 'level', prefix: 'Level ', label: 'Role Rewards', tab: 'Rewards', section: 'Role Rewards', max: 50, fields: reward },
  replace: { type: 'toggle', label: 'Only Keep Highest Reward', help: 'Takes away the roles of earlier rewards when a member reaches a later one.', default: false },

  ...cardFields,
  cardImage: { ...cardFields.cardImage, tab: 'Rank Card', section: 'Default Rank Card' },
  custom: {
    type: 'choice',
    label: 'Members Can Change',
    help: 'Members can design a card of their own on this website. It is shown here instead of the default one.',
    section: 'Custom Rank Cards',
    default: 'everything',
    options: [
      { value: 'everything', label: 'Everything' },
      { value: 'colors', label: 'Only The Colors' },
      { value: 'nothing', label: 'Nothing' },
    ],
  },
} as const satisfies Fields;

export type LevelSettings = Values<typeof settings>;
