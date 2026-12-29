import { messageFields } from '../../core/embed.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const punishments = [
  { value: 'none', label: 'Nothing' },
  { value: 'warn', label: 'Warning' },
  { value: 'kick', label: 'Kick' },
  { value: 'ban', label: 'Ban' },
];

export const settings = {
  name: { type: 'text', emoji: 'standard', half: true, label: 'Channel Name', help: 'Created by the bot and open to everyone.', default: 'do-not-post', maxLength: 100, tab: 'General', section: 'General' },
  category: { type: 'channel', category: true, optional: true, half: true, label: 'Category' },
  onPost: { type: 'choice', half: true, label: 'When Someone Posts', section: 'Punishment', default: 'kick', options: punishments },
  onReact: { type: 'choice', half: true, label: 'When Someone Reacts', default: 'warn', options: punishments },
  purge: {
    type: 'choice',
    label: 'Delete Their Recent Messages',
    help: 'Applies to every channel. With a kick, only messages sent since the bot last started can be deleted.',
    default: '3600',
    options: [
      { value: '0', label: 'None' },
      { value: '3600', label: 'Last Hour' },
      { value: '86400', label: 'Last 24 Hours' },
      { value: '604800', label: 'Last 7 Days' },
    ],
    showIf: [{ field: 'onPost', is: ['kick', 'ban'] }, { field: 'onReact', is: ['kick', 'ban'] }],
  },
  ignoredRoles: { type: 'roles', label: 'Ignored Roles', help: 'Never punished.', section: 'Ignored' },

  ...messageFields('message', 'Message', {
    type: 'embed',
    title: "Don't Post or React Here",
    text: 'This channel catches spam bots. Anyone who posts here is {posting}, and anyone who reacts is {reacting}.',
    color: '#b3261e',
    placeholders: {
      Punishment: { posting: { label: 'For Posting', help: 'Such as banned.' }, reacting: { label: 'For Reacting', help: 'Such as warned.' } },
      Server: common('server'),
    },
  }),

  reaction: { type: 'emoji', label: 'Reaction', help: 'Added to the message as bait for spam bots.', default: '🍯', showIf: { field: 'onReact', is: ['warn', 'kick', 'ban'] } },

  dm: { type: 'toggle', header: true, label: 'Private Message', help: 'Explains the punishment, in case the account was compromised.', tab: 'Private Message', section: 'Private Message', default: true },
  dmMessage: {
    type: 'text',
    label: 'Message',
    help: 'Not delivered to members who block private messages.',
    default: "You were {action} in {server} because of a post or reaction in #{channel}, a channel that catches spam bots. If that wasn't you, someone else is using your account: change your password and turn on two-factor authentication.",
    maxLength: 1500,
    multiline: true,
    placeholders: {
      Punishment: { action: { label: 'Punishment', help: 'Such as banned.' }, channel: { label: 'Channel Name', help: '' } },
      User: common('user', 'username'),
      Server: common('server'),
    },
    showIf: 'dm',
  },
} as const satisfies Fields;

export type HoneypotSettings = Values<typeof settings>;
export type Punishment = 'none' | 'warn' | 'kick' | 'ban';
