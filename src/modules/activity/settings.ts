import type { Fields, Values } from '../../core/module.ts';
import type { Settings } from '../../core/store.ts';

/** One thing that can happen, to log or not. It has the name of its entry in the log. */
const event = (label: string, help: string, isOn = true) => ({ type: 'toggle', half: true, label, help, default: isOn }) as const;

export const settings = {
  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: 'Excludes messages and voice activity, but not changes to the channels.', tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Excludes their messages, voice activity and own nickname changes, but not changes to the server or other members.' },
  ignoreBots: { type: 'toggle', label: 'Ignore Bots', help: 'Excludes their messages and voice activity, but not changes to the server or members.', default: true },

  deleted: { ...event('Message Deleted', 'Text is only available for messages sent since the bot last started.'), tab: 'Messages', section: 'Messages' },
  edited: event('Message Edited', 'Includes the text before and after.'),
  bulk: event('Messages Deleted in Bulk', 'Such as by a purge or a ban.'),
  ghosts: event('Flag Ghost Pings', 'Highlights deleted messages that mentioned someone.'),
  pinned: event('Message Pinned', '', false),
  unpinned: event('Message Unpinned', '', false),

  joins: { ...event('User Joined', ''), tab: 'Members', section: 'Members' },
  leaves: event('User Left', ''),
  boostStarted: event('User Started Boosting', ''),
  boostStopped: event('User Stopped Boosting', ''),
  nicknames: event('Nickname Modified', ''),
  invited: event('Show Which Invite Was Used', 'Adds the invite and its creator to User Joined.', false),
  flagNew: { type: 'toggle', header: true, label: 'Flag New Accounts', help: 'Highlights recently created Discord accounts.', section: 'Flag New Accounts', default: true },
  newDays: { type: 'number', label: 'Account Younger Than', unit: 'days', default: 7, min: 1, max: 365, showIf: 'flagNew' },

  roleAdded: { ...event('Role Added', ''), tab: 'Moderation', section: 'Moderation' },
  roleRemoved: event('Role Removed', ''),
  banned: event('User Banned', ''),
  unbanned: event('User Unbanned', ''),
  kicks: event('User Kicked', 'Includes members pruned for inactivity.'),
  timeouts: event('User Timed Out', 'Includes removed timeouts.'),
  blocked: event('Flagged by AutoMod', "Discord's built-in AutoMod, not the Auto Mod module."),

  server: { ...event('Server Settings Modified', "Includes onboarding and Discord's AutoMod rules."), tab: 'Server', section: 'Server' },
  channelAdded: { ...event('Channel Added', 'Includes categories.'), section: 'Channels' },
  channelDeleted: event('Channel Deleted', 'Includes categories.'),
  channelModified: event('Channel Modified', 'Such as name, topic or slowmode.'),
  permissions: event('Channel Permissions Modified', ''),
  roleCreated: { ...event('Role Created', ''), section: 'Roles' },
  roleDeleted: event('Role Deleted', ''),
  roleModified: event('Role Modified', 'Such as name, color or permissions.'),
  botAdded: { ...event('Bot Added', ''), section: 'Bots and Integrations' },
  commandPermissions: event('Command Permissions Modified', "Who can use a bot's slash commands."),
  integrationAdded: event('Integration Added', 'Such as a linked Twitch or YouTube account.'),
  integrationDeleted: event('Integration Deleted', ''),
  webhookAdded: { ...event('Webhook Added', 'Lets an external service post in a channel.'), section: 'Webhooks' },
  webhookDeleted: event('Webhook Deleted', ''),
  webhookModified: event('Webhook Modified', 'Such as name or channel.'),
  emojiAdded: { ...event('Emoji Added', 'Includes stickers and sounds.'), section: 'Emoji, Stickers and Sounds' },
  emojiDeleted: event('Emoji Deleted', 'Includes stickers and sounds.'),
  emojiModified: event('Emoji Modified', 'Includes stickers and sounds.'),
  inviteAdded: { ...event('Invite Added', '', false), section: 'Invites' },
  inviteDeleted: event('Invite Deleted', '', false),
  threadAdded: { ...event('Thread Added', 'Includes forum posts.', false), section: 'Threads' },
  threadDeleted: event('Thread Deleted', 'Includes forum posts.', false),
  threadModified: event('Thread Modified', 'Such as renaming, closing or locking.', false),
  eventAdded: { ...event('Event Added', '', false), section: 'Scheduled Events' },
  eventDeleted: event('Event Deleted', '', false),
  eventModified: event('Event Modified', 'Such as time, location or description.', false),

  voiceJoined: { ...event('User Joined Voice', '', false), tab: 'Voice', section: 'Voice' },
  voiceLeft: event('User Left Voice', '', false),
  moved: { ...event('User Moved', ''), section: 'By Moderators' },
  disconnected: event('User Disconnected', ''),
  muted: event('User Muted', 'Includes unmuting.'),
  deafened: event('User Deafened', 'Includes undeafening.'),
  stageStarted: { ...event('Stage Started', ''), section: 'Stages' },
  stageEnded: event('Stage Ended', ''),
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
  voice: ['voiceJoined', 'voiceLeft'],
  voiceModeration: ['moved', 'disconnected', 'muted', 'deafened'],
};

/** Keeps what a server chose before. */
export const upgrade = (saved: Settings): Settings => ({
  ...Object.fromEntries(Object.entries(SPLIT).flatMap(([old, keys]) => (old in saved ? keys.map((key) => [key, saved[old]]) : []))),
  ...saved,
});
