import type { Fields, Values } from '../../core/module.ts';
import type { Settings } from '../../core/store.ts';

/** One thing that can happen, to log or not. It has the name of its entry in the log. */
const event = (label: string, help: string, isOn = true) => ({ type: 'toggle', half: true, label, help, default: isOn }) as const;

export const settings = {
  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: "Messages and voice activity here aren't logged. Changes to the channels themselves still are.", tab: 'General', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Their messages, voice activity and own nickname changes aren't logged. Anything they do to the server or to other members still is." },
  ignoreBots: { type: 'toggle', label: 'Ignore Bots', help: "Their messages and voice activity aren't logged. Anything they do to the server or to members still is.", default: true },

  deleted: { ...event('Message Deleted', 'The text is only included if the message was sent after the bot last started.'), tab: 'Messages', section: 'Messages' },
  edited: event('Message Edited', 'Shows the text before and after.'),
  bulk: event('Messages Deleted In Bulk', 'Many messages removed at once, such as by a purge command or a ban.'),
  ghosts: event('Flag Ghost Pings', 'A ghost ping is a message that mentions someone and is then deleted. This makes it stand out in the log.'),
  pinned: event('Message Pinned', 'Someone pins a message in a channel.', false),
  unpinned: event('Message Unpinned', 'Someone takes a pinned message off.', false),

  joins: { ...event('User Joined', 'Someone new comes into the server.'), tab: 'Members', section: 'Members' },
  leaves: event('User Left', 'Someone leaves the server.'),
  boostStarted: event('User Started Boosting', 'Someone gives the server a boost.'),
  boostStopped: event('User Stopped Boosting', "Someone's boost ends or is taken back."),
  nicknames: event('Nickname Modified', 'Someone gets, changes or loses a nickname.'),
  invited: event('Show Which Invite Was Used', 'Adds the invite, and who made it, to User Joined.', false),
  flagNew: { type: 'toggle', header: true, label: 'Flag New Accounts', help: 'Marks members in the log whose Discord account was made only recently.', section: 'Flag New Accounts', default: true },
  newDays: { type: 'number', label: 'Account Younger Than', help: 'How old an account has to be to count as normal.', unit: 'days', default: 7, min: 1, max: 365, showIf: 'flagNew' },

  roleAdded: { ...event('Role Added', 'A member is given a role.'), tab: 'Moderation', section: 'Moderation' },
  roleRemoved: event('Role Removed', 'A role is taken from a member.'),
  banned: event('User Banned', 'Someone is banned, by a person or a bot.'),
  unbanned: event('User Unbanned', 'A ban is lifted.'),
  kicks: event('User Kicked', 'Includes members removed for being inactive.'),
  timeouts: event('User Timed Out', 'Includes a time out that is ended early.'),
  blocked: event('Flagged By AutoMod', "This is Discord's built-in AutoMod, not this bot's Auto Mod module."),

  server: { ...event('Server Settings Modified', "Includes onboarding and the rules of Discord's built-in AutoMod."), tab: 'Server', section: 'Server' },
  channelAdded: { ...event('Channel Added', 'A new channel or category is made.'), section: 'Channels' },
  channelDeleted: event('Channel Deleted', 'A channel or category is removed.'),
  channelModified: event('Channel Modified', 'Such as its name, topic or slowmode.'),
  permissions: event('Channel Permissions Modified', 'Who can see or use a channel is changed.'),
  roleCreated: { ...event('Role Created', 'A new role is made.'), section: 'Roles' },
  roleDeleted: event('Role Deleted', 'A role is removed from the server.'),
  roleModified: event('Role Modified', 'Such as its name, color or permissions.'),
  botAdded: { ...event('Bot Added', 'Someone brings a new bot into the server.'), section: 'Bots And Integrations' },
  commandPermissions: event('Command Permissions Modified', "When someone changes who can use a bot's slash commands."),
  integrationAdded: event('Integration Added', 'Such as a Twitch or YouTube account linked to the server.'),
  integrationDeleted: event('Integration Deleted', 'Such an account or app is disconnected.'),
  webhookAdded: { ...event('Webhook Added', 'Webhooks let other services post in a channel.'), section: 'Webhooks' },
  webhookDeleted: event('Webhook Deleted', 'A webhook is removed, so it can no longer post.'),
  webhookModified: event('Webhook Modified', 'Such as its name or channel.'),
  emojiAdded: { ...event('Emoji Added', 'Also stickers and soundboard sounds.'), section: 'Emoji, Stickers And Sounds' },
  emojiDeleted: event('Emoji Deleted', 'Also stickers and soundboard sounds.'),
  emojiModified: event('Emoji Modified', 'Also stickers and soundboard sounds.'),
  inviteAdded: { ...event('Invite Added', 'Someone makes a new invite link.', false), section: 'Invites' },
  inviteDeleted: event('Invite Deleted', 'An invite link is taken back.', false),
  threadAdded: { ...event('Thread Added', 'A new thread or forum post is opened.', false), section: 'Threads' },
  threadDeleted: event('Thread Deleted', 'A thread or forum post is removed.', false),
  threadModified: event('Thread Modified', 'Such as its name, or being closed or locked.', false),
  eventAdded: { ...event('Event Added', 'A new event is planned in the server.', false), section: 'Scheduled Events' },
  eventDeleted: event('Event Deleted', 'A planned event is removed.', false),
  eventModified: event('Event Modified', 'Such as its time, place or description.', false),

  voiceJoined: { ...event('User Joined Voice', 'Someone comes into a voice channel.', false), tab: 'Voice', section: 'Voice' },
  voiceLeft: event('User Left Voice', 'Someone leaves a voice channel.', false),
  voiceSwitched: event('User Switched Channels', 'Someone goes from one voice channel to another.', false),
  moved: { ...event('User Moved', 'A moderator puts someone in another voice channel.'), section: 'By Moderators' },
  disconnected: event('User Disconnected', 'A moderator removes someone from voice.'),
  muted: event('User Muted', 'A moderator mutes or unmutes someone for the server.'),
  deafened: event('User Deafened', 'A moderator deafens or undeafens someone for the server.'),
  stageStarted: { ...event('Stage Started', 'Someone goes live in a stage channel.'), section: 'Stages' },
  stageEnded: event('Stage Ended', 'A live stage is over.'),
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
