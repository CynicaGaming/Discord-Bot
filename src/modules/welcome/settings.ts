import { messageFields } from '../../core/embed.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import type { Settings } from '../../core/store.ts';
import { CARD } from './card.ts';

/** Each has a switch in General, and a tab with its message. The keys of those settings start with it. */
export const EVENTS = { join: 'Join', leave: 'Leave', kick: 'Kick', ban: 'Ban' } as const;
export type Event = keyof typeof EVENTS;

const Server = common('server', 'count');
const joined = { User: { user: { label: 'Mention', help: 'Tags the new member, which notifies them.' }, ...common('username') }, Server };
// Someone who is gone can't be mentioned: many would see a number instead of the name. Titles and pictures can't hold a mention either.
const plain = { User: common('username'), Server };
const punished = {
  User: common('username'),
  Action: { reason: { label: 'Reason', help: 'Why it was done, if the moderator gave a reason.' }, moderator: { label: 'Moderator', help: 'Who did it.' } },
  Server,
};

const pictures = { User: common('avatar') };
const thumbnail = '{avatar}';

export const settings = {
  channel: { type: 'channel', label: 'Announcement Channel', help: 'Where all of these messages are posted.', tab: 'General', section: 'General' },
  join: { type: 'toggle', label: 'Join Message', help: 'When someone comes into the server.', section: 'Messages', default: true },
  leave: { type: 'toggle', label: 'Leave Message', help: 'When someone leaves on their own.', default: false },
  kick: { type: 'toggle', label: 'Kick Message', help: 'When a moderator kicks someone.', default: false },
  ban: { type: 'toggle', label: 'Ban Message', help: 'When a moderator bans someone.', default: false },

  ...messageFields('join', EVENTS.join, { text: 'Welcome to {server}, {user}!', color: '#8fdcb0', thumbnail, placeholders: joined, plain, pictures }),
  card: { type: 'toggle', header: true, label: 'Add an Image Card', help: 'A picture with their name and profile picture, under the message.', section: 'Image Card', default: false },
  cardTitle: { type: 'text', label: 'Title', help: 'The large line on the card.', default: 'Welcome, {username}!', maxLength: 100, placeholders: plain, showIf: 'card' },
  cardSubtitle: { type: 'text', label: 'Subtitle', help: 'The small line under it.', default: 'Member {count} of {server}', maxLength: 100, placeholders: plain, optional: true, showIf: 'card' },
  cardImage: { type: 'image', label: 'Background Image', help: 'Shown behind the text.', ...CARD, showIf: 'card' },
  cardColor: { type: 'color', label: 'Background Color', help: 'Shown where there is no image.', default: '#1f3a47', showIf: 'card' },
  cardTextColor: { type: 'color', label: 'Text Color', help: 'Pick one that stands out from the background.', default: '#ffffff', showIf: 'card' },
  dm: { type: 'toggle', header: true, label: 'Send a Private Message', help: 'Greets new members in private as well.', section: 'Private Message', default: false },
  dmMessage: { type: 'text', label: 'Message', help: "Many members don't accept private messages, and won't get it.", default: 'Thanks for joining {server}!', maxLength: 1500, multiline: true, placeholders: joined, showIf: 'dm' },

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
