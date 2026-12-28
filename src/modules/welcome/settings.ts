import type { Fields, Values } from '../../core/module.ts';
import { common, type Placeholders } from '../../core/placeholders.ts';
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

type Named<E extends string, F> = { [K in keyof F & string as `${E}${Capitalize<K>}`]: F[K] };

/** The fields of one message, plain or in an embed. */
function message<const E extends Event, P extends Placeholders, Q extends Placeholders>(event: E, text: string, color: string, placeholders: P, asNames: Q) {
  const showIf = { field: `${event}Type`, is: ['embed'] };
  const fields = {
    type: {
      type: 'choice',
      label: 'Message Type',
      default: 'plain',
      options: [
        { value: 'plain', label: 'Plain Message' },
        { value: 'embed', label: 'Embed' },
      ],
      tab: EVENTS[event],
      section: EVENTS[event],
    },
    title: { type: 'text', label: 'Title', default: '', maxLength: 200, optional: true, placeholders: asNames, showIf },
    text: { type: 'text', label: 'Message', default: text, maxLength: 1500, multiline: true, placeholders },
    color: { type: 'color', label: 'Color', default: color, showIf },
    image: { type: 'text', label: 'Image Link', default: '', maxLength: 500, optional: true, placeholders: { User: common('avatar') }, showIf },
    thumbnail: { type: 'text', label: 'Small Image Link', default: '{avatar}', maxLength: 500, optional: true, placeholders: { User: common('avatar') }, showIf },
    footer: { type: 'text', label: 'Footer', default: '', maxLength: 500, optional: true, placeholders: asNames, showIf },
  } as const satisfies Fields;
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => [event + key[0].toUpperCase() + key.slice(1), field])) as Named<E, typeof fields>;
}

export const settings = {
  channel: { type: 'channel', label: 'Announcement Channel', tab: 'General', section: 'General' },
  join: { type: 'toggle', label: 'Join Message', section: 'Messages', default: true },
  leave: { type: 'toggle', label: 'Leave Message', default: false },
  kick: { type: 'toggle', label: 'Kick Message', default: false },
  ban: { type: 'toggle', label: 'Ban Message', default: false },

  ...message('join', 'Welcome to {server}, {user}!', '#8fdcb0', joined, plain),
  card: { type: 'toggle', header: true, label: 'Add An Image Card', section: 'Image Card', default: false },
  cardTitle: { type: 'text', label: 'Title', default: 'Welcome, {username}!', maxLength: 100, placeholders: plain, showIf: 'card' },
  cardSubtitle: { type: 'text', label: 'Subtitle', default: 'Member {count} of {server}', maxLength: 100, placeholders: plain, optional: true, showIf: 'card' },
  cardImage: { type: 'image', label: 'Background Image', ...CARD, showIf: 'card' },
  cardColor: { type: 'color', label: 'Background Color', default: '#1f3a47', showIf: 'card' },
  cardTextColor: { type: 'color', label: 'Text Color', default: '#ffffff', showIf: 'card' },
  dm: { type: 'toggle', header: true, label: 'Send A Private Message', section: 'Private Message', default: false },
  dmMessage: { type: 'text', label: 'Message', default: 'Thanks for joining {server}!', maxLength: 1500, multiline: true, placeholders: joined, showIf: 'dm' },

  ...message('leave', '{username} has left the server.', '#99aab5', plain, plain),
  ...message('kick', '{username} was kicked from the server.', '#f07a6a', punished, punished),
  ...message('ban', '{username} was banned from the server.', '#b3261e', punished, punished),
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
