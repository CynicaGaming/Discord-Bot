import type { Fields, Values } from '../../core/module.ts';
import type { Settings } from '../../core/store.ts';

/** One thing that can happen, to log or not. It has the name of its entry in the log. */
const event = (label: string, help?: string, isOn = true) => ({ type: 'toggle', half: true, label, help, default: isOn }) as const;

export const settings = {
  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: 'Messages and voice activity in these channels and their threads are left out.', tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'What these members write, change about themselves and do in voice channels is left out. What they do to the server or to others is always logged.' },
  ignoreBots: { type: 'toggle', label: 'Ignore Bots', help: 'Leaves out what bots write and do in voice channels. What they do to the server or to members is always logged.', default: true },

  deleted: { ...event('Message Deleted', 'With what it said, if it was sent since the bot last started. Discord never sends the text of a deleted message.'), tab: 'Messages', section: 'Messages' },
  edited: event('Message Edited', 'With the text before and after.'),
  bulk: event('Messages Deleted In Bulk', 'Such as by another bot, or when a ban removes what someone wrote.'),
  ghosts: event('Flag Ghost Pings', 'A deleted message that mentioned someone counts as a warning, so it stands out.'),
  pinned: event('Message Pinned', undefined, false),
  unpinned: event('Message Unpinned', undefined, false),

  joins: { ...event('User Joined'), tab: 'Members', section: 'Members' },
  leaves: event('User Left', 'With how long they were here and the roles they had, if the bot knows.'),
  boostStarted: event('User Started Boosting'),
  boostStopped: event('User Stopped Boosting'),
  nicknames: event('Nickname Modified'),
  invited: event('Show Which Invite Was Used', 'Adds the invite and who made it to every join. The bot needs Manage Server for this.', false),
  flagNew: { type: 'toggle', header: true, label: 'Flag New Accounts', section: 'Flag New Accounts', default: true },
  newDays: { type: 'number', label: 'Account Younger Than', help: 'Joining with an account this new counts as a warning.', unit: 'days', default: 7, min: 1, max: 365, showIf: 'flagNew' },

  roleAdded: { ...event('Role Added', 'To a member. A role with moderator powers counts as a warning.'), tab: 'Moderation', section: 'Moderation' },
  roleRemoved: event('Role Removed', 'From a member.'),
  banned: event('User Banned'),
  unbanned: event('User Unbanned'),
  kicks: event('User Kicked', 'Also when inactive members are pruned.'),
  timeouts: event('User Timed Out', 'Also when a time out is ended early.'),
  blocked: event('Flagged By AutoMod', "For Discord's own AutoMod, with the rules in your server's Safety Setup. This bot's Auto Mod has entries of its own."),

  server: { ...event('Server Settings Modified', 'Also the rules screen, onboarding and AutoMod rules.'), tab: 'Server', section: 'Server' },
  channelAdded: { ...event('Channel Added'), section: 'Channels' },
  channelDeleted: event('Channel Deleted'),
  channelModified: event('Channel Modified', 'Such as its name, topic or slowmode.'),
  permissions: event('Channel Permissions Modified'),
  roleCreated: { ...event('Role Created'), section: 'Roles' },
  roleDeleted: event('Role Deleted'),
  roleModified: event('Role Modified', 'A role that gains moderator powers counts as a warning.'),
  botAdded: { ...event('Bot Added', 'Counts as a warning.'), section: 'Bots And Integrations' },
  commandPermissions: event('Command Permissions Modified', "Who can use a bot's commands, and where."),
  integrationAdded: event('Integration Added', 'Counts as a warning.'),
  integrationDeleted: event('Integration Deleted'),
  webhookAdded: { ...event('Webhook Added', 'Counts as a warning. Anyone with its link can post in the channel.'), section: 'Webhooks' },
  webhookDeleted: event('Webhook Deleted'),
  webhookModified: event('Webhook Modified'),
  emojiAdded: { ...event('Emoji Added', 'These three are for stickers and sounds too.'), section: 'Emoji, Stickers And Sounds' },
  emojiDeleted: event('Emoji Deleted'),
  emojiModified: event('Emoji Modified'),
  inviteAdded: { ...event('Invite Added', undefined, false), section: 'Invites' },
  inviteDeleted: event('Invite Deleted', undefined, false),
  threadAdded: { ...event('Thread Added', undefined, false), section: 'Threads' },
  threadDeleted: event('Thread Deleted', undefined, false),
  threadModified: event('Thread Modified', undefined, false),
  eventAdded: { ...event('Event Added', undefined, false), section: 'Scheduled Events' },
  eventDeleted: event('Event Deleted', undefined, false),
  eventModified: event('Event Modified', undefined, false),

  voiceJoined: { ...event('User Joined Voice', undefined, false), tab: 'Voice', section: 'Voice' },
  voiceLeft: event('User Left Voice', undefined, false),
  voiceSwitched: event('User Switched Channels', undefined, false),
  moved: { ...event('User Moved', 'To another voice channel, by a moderator.'), section: 'By Moderators' },
  disconnected: event('User Disconnected', 'From voice, by a moderator.'),
  muted: event('User Muted', 'In voice, by a moderator. Also when they are unmuted. Muting yourself is never logged.'),
  deafened: event('User Deafened', 'In voice, by a moderator. Also when they are undeafened.'),
  stageStarted: { ...event('Stage Started'), section: 'Stages' },
  stageEnded: event('Stage Ended'),
} as const satisfies Fields;

export type ActivitySettings = Values<typeof settings>;
export type EventKey = { [K in keyof ActivitySettings]: ActivitySettings[K] extends boolean ? K : never }[keyof ActivitySettings];

/** Switches that were for several things at once, and those that took their place. */
const SPLIT: Record<string, EventKey[]> = {
  pins: ['pinned', 'unpinned'],
  boosts: ['boostStarted', 'boostStopped'],
  memberRoles: ['roleAdded', 'roleRemoved'],
  bans: ['banned', 'unbanned'],
  channels: ['channelAdded', 'channelDeleted', 'channelModified', 'stageStarted', 'stageEnded'],
  roles: ['roleCreated', 'roleDeleted', 'roleModified'],
  apps: ['botAdded', 'commandPermissions', 'integrationAdded', 'integrationDeleted', 'webhookAdded', 'webhookDeleted', 'webhookModified'],
  emoji: ['emojiAdded', 'emojiDeleted', 'emojiModified'],
  invites: ['inviteAdded', 'inviteDeleted'],
  threads: ['threadAdded', 'threadDeleted', 'threadModified'],
  events: ['eventAdded', 'eventDeleted', 'eventModified'],
  voice: ['voiceJoined', 'voiceLeft', 'voiceSwitched'],
  voiceModeration: ['moved', 'disconnected', 'muted', 'deafened'],
};

/** Keeps what a server chose before. */
export const upgrade = (saved: Settings): Settings => ({
  ...Object.fromEntries(Object.entries(SPLIT).flatMap(([old, keys]) => (old in saved ? keys.map((key) => [key, saved[old]]) : []))),
  ...saved,
});
