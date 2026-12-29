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
  name: { type: 'text', half: true, label: 'Channel Name', help: 'The bot makes this channel, where everyone can post.', default: 'do-not-post', maxLength: 100, tab: 'General', section: 'General' },
  category: { type: 'channel', category: true, optional: true, half: true, label: 'Category', help: 'Where the channel goes in your list.' },
  onPost: { type: 'choice', half: true, label: 'When Someone Posts', help: 'What happens to anyone who writes in the channel.', section: 'Punishment', default: 'kick', options: punishments },
  onReact: { type: 'choice', half: true, label: 'When Someone Reacts', help: 'What happens to anyone who clicks a reaction there.', default: 'warn', options: punishments },
  purge: {
    type: 'choice',
    label: 'Delete Their Recent Messages',
    help: 'In every channel, because spam bots post everywhere at once. With a kick, only messages sent since the bot last started can be deleted.',
    default: '3600',
    options: [
      { value: '0', label: "Don't Delete Any" },
      { value: '3600', label: 'Last Hour' },
      { value: '86400', label: 'Last 24 Hours' },
      { value: '604800', label: 'Last 7 Days' },
    ],
    showIf: [{ field: 'onPost', is: ['kick', 'ban'] }, { field: 'onReact', is: ['kick', 'ban'] }],
  },
  ignoredRoles: { type: 'roles', label: 'Ignored Roles', help: 'Members with any of these roles are left alone.', section: 'Ignored' },

  ...messageFields('message', 'Message', {
    type: 'embed',
    title: "Don't Post or React Here",
    text: 'This channel catches spam bots. Anyone who posts here is {posting}, and anyone who reacts is {reacting}.',
    color: '#b3261e',
    placeholders: {
      Punishment: { posting: { label: 'For Posting', help: 'What happens to someone who posts, such as banned.' }, reacting: { label: 'For Reacting', help: 'What happens to someone who reacts, such as warned.' } },
      Server: common('server'),
    },
  }),

  reaction: { type: 'emoji', label: 'Reaction', help: 'The bot adds it to the message, as something for spam bots to click.', default: '🍯', showIf: { field: 'onReact', is: ['warn', 'kick', 'ban'] } },

  dm: { type: 'toggle', header: true, label: 'Private Message', help: 'Tells them why, so someone whose account was stolen knows.', tab: 'Private Message', section: 'Private Message', default: true },
  dmMessage: {
    type: 'text',
    label: 'Message',
    help: "Many members don't accept private messages, and won't get it.",
    default: "You were {action} in {server} because of a post or reaction in #{channel}, a channel that catches spam bots. If that wasn't you, someone else is using your account: change your password and turn on two-factor authentication.",
    maxLength: 1500,
    multiline: true,
    placeholders: {
      Punishment: { action: { label: 'Punishment', help: 'What happened to them, such as banned.' }, channel: { label: 'Channel Name', help: 'The name of the honeypot channel.' } },
      User: common('user', 'username'),
      Server: common('server'),
    },
    showIf: 'dm',
  },
} as const satisfies Fields;

export type HoneypotSettings = Values<typeof settings>;
export type Punishment = 'none' | 'warn' | 'kick' | 'ban';
