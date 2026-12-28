import { logField } from '../../core/log.ts';
import type { Fields, Values } from '../../core/module.ts';

/** One kind of event, to log or not. */
const event = (label: string, help?: string, isOn = true) => ({ type: 'toggle', label, help, default: isOn }) as const;
/** Every tab can post somewhere else. */
const ownChannel = { ...logField, help: 'Only for the events on this page. Leave empty to use the log channel in General.' } as const;

export const settings = {
  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: 'Messages and voice activity in these channels and their threads are left out.', tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'What these members write, change about themselves and do in voice channels is left out. What they do to the server or to others is always logged.' },
  ignoreBots: { type: 'toggle', label: 'Ignore Bots', help: 'Leaves out what bots write and do in voice channels. What they do to the server or to members is always logged.', default: true },
  log: { ...logField, help: 'Every event is posted here, unless its page has a channel of its own. The Logs page has it either way.' },

  deleted: { ...event('Deleted Messages', 'With what they said, for messages sent since the bot last started. Discord never sends the text of a deleted message.'), tab: 'Messages', section: 'Messages' },
  edited: event('Edited Messages', 'With the text before and after.'),
  bulk: event('Messages Deleted In Bulk', 'Such as by another bot, or when a ban removes what someone wrote.'),
  pins: event('Pinned Messages', undefined, false),
  ghosts: event('Flag Ghost Pings', 'A deleted message that mentioned someone counts as a warning, so it stands out.'),
  messagesLog: ownChannel,

  joins: { ...event('Joined'), tab: 'Members', section: 'Members' },
  leaves: event('Left', 'With how long they were here and the roles they had, if the bot knows.'),
  nicknames: event('Nicknames Changed'),
  memberRoles: event('Roles Given Or Taken', 'A role with moderator powers counts as a warning.'),
  boosts: event('Boosts'),
  invited: event('Show Which Invite Was Used', 'Adds the invite and who made it to every join. The bot needs Manage Server for this.', false),
  flagNew: { type: 'toggle', header: true, label: 'Flag New Accounts', section: 'Flag New Accounts', default: true },
  newDays: { type: 'number', label: 'Account Younger Than', help: 'Joining with an account this new counts as a warning.', unit: 'days', default: 7, min: 1, max: 365, showIf: 'flagNew' },
  membersLog: { ...ownChannel },

  bans: { ...event('Bans And Unbans', 'By anyone, with or without a bot.'), tab: 'Moderation', section: 'Moderation' },
  kicks: event('Kicks'),
  timeouts: event('Time Outs'),
  voiceModeration: event('Muted, Deafened Or Moved In Voice'),
  blocked: event("Blocked By Discord's AutoMod", "For the rules in your server's own Safety Setup."),
  moderationLog: ownChannel,

  channels: { ...event('Channels'), tab: 'Server', section: 'Server' },
  permissions: event('Channel Permissions'),
  roles: event('Roles', 'A role that gains moderator powers counts as a warning.'),
  server: event('Server Settings', 'Also the rules screen, onboarding and AutoMod rules.'),
  apps: event('Bots And Webhooks', 'New ones count as a warning.'),
  emoji: event('Emoji, Stickers And Sounds'),
  invites: event('Invites', undefined, false),
  threads: event('Threads', undefined, false),
  events: event('Scheduled Events', undefined, false),
  serverLog: ownChannel,

  voice: { ...event('Joined, Left Or Switched Channels', undefined, false), tab: 'Voice', section: 'Voice' },
  voiceLog: ownChannel,
} as const satisfies Fields;

export type ActivitySettings = Values<typeof settings>;
export type Tab = 'messages' | 'members' | 'moderation' | 'server' | 'voice';
export type EventKey = { [K in keyof ActivitySettings]: ActivitySettings[K] extends boolean ? K : never }[keyof ActivitySettings];
