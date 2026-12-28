import type { Fields, Values } from '../../core/module.ts';
import type { Settings } from '../../core/store.ts';

/** One thing that can happen, to log or not. It has the name of its entry in the log. */
const event = (label: string, help?: string, isOn = true) => ({ type: 'toggle', half: true, label, help, default: isOn }) as const;

export const settings = {
  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: "Messages and voice activity here aren't logged. Changes to the channels themselves still are.", tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Their messages, voice activity and own nickname changes aren't logged. Anything they do to the server or to other members still is." },
  ignoreBots: { type: 'toggle', label: 'Ignore Bots', help: "Their messages and voice activity aren't logged. Anything they do to the server or to members still is.", default: true },

  deleted: { ...event('Message Deleted', 'The text is only included if the message was sent after the bot last started.'), tab: 'Messages', section: 'Messages' },
  edited: event('Message Edited'),
  bulk: event('Messages Deleted In Bulk', 'Many messages removed at once, such as by a purge command or a ban.'),
  ghosts: event('Flag Ghost Pings', 'A ghost ping is a message that mentions someone and is then deleted. This makes it stand out in the log.'),
  pinned: event('Message Pinned', undefined, false),
  unpinned: event('Message Unpinned', undefined, false),

  joins: { ...event('User Joined'), tab: 'Members', section: 'Members' },
  leaves: event('User Left'),
  boostStarted: event('User Started Boosting'),
  boostStopped: event('User Stopped Boosting'),
  nicknames: event('Nickname Modified'),
  invited: event('Show Which Invite Was Used', undefined, false),
  flagNew: { type: 'toggle', header: true, label: 'Flag New Accounts', section: 'Flag New Accounts', default: true },
  newDays: { type: 'number', label: 'Account Younger Than', unit: 'days', default: 7, min: 1, max: 365, showIf: 'flagNew' },

  roleAdded: { ...event('Role Added'), tab: 'Moderation', section: 'Moderation' },
  roleRemoved: event('Role Removed'),
  banned: event('User Banned'),
  unbanned: event('User Unbanned'),
  kicks: event('User Kicked'),
  timeouts: event('User Timed Out'),
  blocked: event('Flagged By AutoMod', "This is Discord's built-in AutoMod, not this bot's Auto Mod module."),

  server: { ...event('Server Settings Modified', "Includes onboarding and the rules of Discord's built-in AutoMod."), tab: 'Server', section: 'Server' },
  channelAdded: { ...event('Channel Added'), section: 'Channels' },
  channelDeleted: event('Channel Deleted'),
  channelModified: event('Channel Modified'),
  permissions: event('Channel Permissions Modified'),
  roleCreated: { ...event('Role Created'), section: 'Roles' },
  roleDeleted: event('Role Deleted'),
  roleModified: event('Role Modified'),
  botAdded: { ...event('Bot Added'), section: 'Bots And Integrations' },
  commandPermissions: event('Command Permissions Modified', "When someone changes who can use a bot's slash commands."),
  integrationAdded: event('Integration Added', 'Such as a Twitch or YouTube account linked to the server.'),
  integrationDeleted: event('Integration Deleted'),
  webhookAdded: { ...event('Webhook Added'), section: 'Webhooks' },
  webhookDeleted: event('Webhook Deleted'),
  webhookModified: event('Webhook Modified'),
  emojiAdded: { ...event('Emoji Added'), section: 'Emoji, Stickers And Sounds' },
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
  moved: { ...event('User Moved'), section: 'By Moderators' },
  disconnected: event('User Disconnected'),
  muted: event('User Muted'),
  deafened: event('User Deafened'),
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
