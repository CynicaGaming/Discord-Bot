import { messageFields } from '../../core/embed.ts';
import { units } from '../../core/messages.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const about = {
  prize: { label: 'Prize', help: '' },
  description: { label: 'Description', help: '' },
  winnercount: { label: 'Number of Winners', help: '' },
};
const entries = { label: 'Number of Entries', help: '' };
const Server = common('server');
/** Titles and footers can't hold a mention or a time. */
const plain = { Giveaway: { ...about, entries }, Server };
const pictures = { Giveaway: { image: { label: 'Image Link', help: '' } } };
const won = { winners: { label: 'Winners', help: 'Notifies the winners.' }, prize: about.prize, entries };

export const settings = {
  channel: { type: 'channel', optional: true, label: 'Giveaway Channel', help: 'Posts where the command is used if empty.', tab: 'General', section: 'General' },
  notify: { type: 'roles', label: 'Notify These Roles', help: 'When a giveaway starts.' },
  autoPick: { type: 'toggle', label: 'Pick Winners Automatically', help: 'When a giveaway ends. Otherwise an administrator picks them.', default: false },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can join giveaways. Everyone if empty.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },
  age: { type: 'number', label: 'Minimum Account Age', help: '0 for no minimum.', unit: 'days', default: 7, min: 0, max: 365 },
  stay: { type: 'number', label: 'Minimum Time in Server', help: '0 for no minimum.', unit: 'days', default: 0, min: 0, max: 365 },

  level: { type: 'number', label: 'Minimum Level', help: 'Requires Levels. 0 for no minimum.', default: 0, min: 0, max: 1000, section: 'Requirements' },
  messages: { type: 'number', label: 'Minimum Messages', help: 'In the last 30 days. Requires Server Stats. 0 for no minimum.', default: 0, min: 0, max: 100_000 },
  voice: { type: 'number', label: 'Minimum Time in Voice', help: 'In the last 30 days. Requires Server Stats. 0 for no minimum.', unit: 'hours', default: 0, min: 0, max: 720 },

  ...messageFields('post', 'Announcement', {
    type: 'embed',
    title: '{prize}',
    text: '{description}\n\n**Winners:** {winnercount}\n**Ends:** {ends}\n**Entries:** {entries}',
    image: '{image}',
    placeholders: { Giveaway: { ...about, entries, ends: { label: 'End Time', help: '' }, host: { label: 'Host', help: 'Who started it.' } }, Server },
    plain,
    pictures,
  }),

  ...messageFields('won', 'Winners', { text: 'Congratulations {winners}! You won **{prize}**.', placeholders: { Giveaway: won, Server }, plain: { Giveaway: { prize: won.prize, entries }, Server } }),
  tell: { type: 'toggle', header: true, label: 'Private Message', section: 'Private Message', default: true },
  tellMessage: {
    type: 'text', label: 'Message', help: 'A link to the giveaway is added automatically. Not delivered to members who block private messages.', default: 'Congratulations {user}! You won **{prize}** in {server}.',
    maxLength: 1000, multiline: true, placeholders: { Giveaway: { prize: won.prize }, User: common('user', 'username'), Server }, showIf: 'tell',
  },

  bonus: {
    type: 'list', item: 'Bonus', titleKey: 'roles', label: 'Bonus Entries', help: 'More entries mean a higher chance to win. Members with several of these get all of them.', tab: 'Bonus Entries', section: 'Bonus Entries', max: 25,
    fields: {
      roles: { type: 'roles', label: 'Roles', help: 'Members with any of these roles.' },
      extra: { type: 'number', label: 'Extra Entries', default: 1, min: 1, max: 50 },
    },
  },
} as const satisfies Fields;
export type GiveawaySettings = Values<typeof settings>;

/** What a new giveaway needs. The website draws its form from this, and the command fills in the same. */
export const newFields = {
  prize: { type: 'text', emoji: 'any', label: 'Prize', default: '', maxLength: 200 },
  description: { type: 'text', label: 'Description', default: '', maxLength: 1000, multiline: true, optional: true },
  image: { type: 'text', label: 'Image Link', default: '', maxLength: 500, optional: true },
  winners: { type: 'number', label: 'Number of Winners', default: 1, min: 1, max: 20 },
  length: { type: 'number', label: 'Ends After', help: '0 to keep it open until a winner is picked.', default: 1, min: 0, max: 525_600 },
  unit: { type: 'choice', partOf: 'length', label: 'Unit', default: 'days', options: units.slice(1) },
  channel: { type: 'channel', optional: true, label: 'Channel' },
} as const satisfies Fields;
export type NewGiveaway = Values<typeof newFields>;
