import { messageFields } from '../../core/embed.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import type { Settings } from '../../core/store.ts';
import { CARD } from './card.ts';

/** Each has a switch in General, and a tab with its message. The keys of those settings start with it. */
export const EVENTS = { join: 'Join', leave: 'Leave', kick: 'Kick', ban: 'Ban' } as const;
export type Event = keyof typeof EVENTS;

const Server = common('server', 'count');
const joined = {
  User: { user: { label: 'Mention', help: 'Notifies the new member.' }, ...common('username') },
  Server,
  Invite: {
    inviter: { label: 'Inviter', help: "Mentions them without a notification. Requires Invite Tracker." },
    invitername: { label: "Inviter's Name", help: 'Requires Invite Tracker.' },
    invites: { label: "Inviter's Invites", help: 'How many members they invited. Requires Invite Tracker.' },
  },
};
// Someone who is gone can't be mentioned: many would see a number instead of the name. Titles and pictures can't hold a mention either.
const plain = { User: common('username'), Server };
const punished = {
  User: common('username'),
  Action: { reason: { label: 'Reason', help: '"No reason given" if there is none.' }, moderator: { label: 'Moderator', help: '' } },
  Server,
};

const pictures = { User: common('avatar') };
const thumbnail = '{avatar}';

export const settings = {
  channel: { type: 'channel', label: 'Announcement Channel', tab: 'General', section: 'General' },
  join: { type: 'toggle', label: 'Join Message', section: 'Messages', default: true },
  leave: { type: 'toggle', label: 'Leave Message', help: 'Excludes kicks and bans.', default: false },
  kick: { type: 'toggle', label: 'Kick Message', default: false },
  ban: { type: 'toggle', label: 'Ban Message', default: false },

  ...messageFields('join', EVENTS.join, { text: 'Welcome to {server}, {user}!', color: '#8fdcb0', thumbnail, placeholders: joined, plain, pictures }),
  card: { type: 'toggle', header: true, label: 'Add an Image Card', help: "Shows the member's name and profile picture.", section: 'Image Card', default: false },
  cardTitle: { type: 'text', emoji: 'standard', label: 'Title', default: 'Welcome, {username}!', maxLength: 100, placeholders: plain, showIf: 'card' },
  cardSubtitle: { type: 'text', emoji: 'standard', label: 'Subtitle', default: 'Member {count} of {server}', maxLength: 100, placeholders: plain, optional: true, showIf: 'card' },
  cardImage: { type: 'image', label: 'Background Image', ...CARD, showIf: 'card' },
  cardColor: { type: 'color', label: 'Background Color', help: 'Used when there is no image.', default: '#1f3a47', showIf: 'card' },
  cardTextColor: { type: 'color', label: 'Text Color', default: '#ffffff', showIf: 'card' },
  dm: { type: 'toggle', header: true, label: 'Send a Private Message', section: 'Private Message', default: false },
  dmMessage: { type: 'text', label: 'Message', help: 'Not delivered to members who block private messages.', default: 'Thanks for joining {server}!', maxLength: 1500, multiline: true, placeholders: joined, showIf: 'dm' },

  ...messageFields('leave', EVENTS.leave, { text: '{username} has left the server.', color: '#99aab5', thumbnail, placeholders: plain, pictures }),
  ...messageFields('kick', EVENTS.kick, { text: '{username} was kicked from the server.', color: '#f07a6a', thumbnail, placeholders: punished, pictures }),
  ...messageFields('ban', EVENTS.ban, { text: '{username} was banned from the server.', color: '#b3261e', thumbnail, placeholders: punished, pictures }),
} as const satisfies Fields;

export type AnnouncementSettings = Values<typeof settings>;

/** Notifying the new member used to be a switch. With it off, their name stays but not the tag, so nobody is notified who wasn't before. */
export function upgrade({ ping, ...saved }: Settings): Settings {
  const now = fromWelcome(saved);
  return ping === false ? { ...now, joinText: String(now.joinText ?? settings.joinText.default).replaceAll('{user}', '{username}') } : now;
}

/** This used to be Welcome Messages, with a goodbye that could go to a channel of its own. */
function fromWelcome(saved: Settings): Settings {
  if ('join' in saved) return saved;
  const { message, embed, embedTitle, embedColor, goodbye, goodbyeChannel, goodbyeMessage, ...same } = saved;
  return {
    ...same,
    join: true,
    joinType: embed ? 'embed' : 'plain',
    joinTitle: embedTitle,
    joinText: message,
    joinColor: embedColor,
    joinThumbnail: '',
    leave: !!goodbye,
    leaveText: goodbyeMessage,
  };
}
