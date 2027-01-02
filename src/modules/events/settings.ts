import { messageFields } from '../../core/embed.ts';
import { lengthOf } from '../../core/messages.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import { DAY } from '../../core/time.ts';

const about = { event: { label: 'Event Name', help: '' }, location: { label: 'Location', help: '' } };
const time = { time: { label: 'Start Time', help: "Shown in each reader's time zone." } };
const Server = common('server');

export const settings = {
  channel: { type: 'channel', optional: true, label: 'Event Channel', help: 'Posts where the command is used if empty.', tab: 'General', section: 'General' },
  notify: { type: 'roles', label: 'Notify These Roles', help: 'When an event is posted.' },
  native: { type: 'toggle', label: "List in Discord's Events", help: 'Also shows events at the top of the server.', default: false },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can sign up. Everyone if empty.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },

  remind: { type: 'toggle', header: true, label: 'Reminder', help: 'Notifies everyone who signed up.', default: true, section: 'Reminder' },
  minutes: { type: 'number', label: 'Before the Start', unit: 'minutes', default: 15, min: 0, max: 10_080, showIf: 'remind' },

  ...messageFields('post', 'Announcement', {
    type: 'embed', title: '{event}', text: '{description}',
    placeholders: { Event: { ...about, description: { label: 'Description', help: '' }, ...time, host: { label: 'Host', help: 'Who created it.' } }, Server },
    // Titles and footers can't hold a mention or a time.
    plain: { Event: about, Server },
  }),
  ...messageFields('reminder', 'Reminder', { text: '**{event}** starts {time}.', placeholders: { Event: { ...about, ...time }, Server }, plain: { Event: about, Server } }),
} as const satisfies Fields;
export type EventSettings = Values<typeof settings>;

export const REPEATS = [{ value: 'never', label: 'Never' }, { value: 'daily', label: 'Every Day' }, { value: 'weekly', label: 'Every Week' }, { value: 'biweekly', label: 'Every Two Weeks' }, { value: 'monthly', label: 'Every Month' }];
/** The shortest time from one to the next. */
export const GAP: Record<string, number> = { daily: DAY, weekly: 7 * DAY, biweekly: 14 * DAY, monthly: 28 * DAY };
export const repeatOf = (value: string) => REPEATS.find((r) => r.value === value)?.label ?? value;

export const MOST_POSITIONS = 10;
/** What an event needs. The website draws its form from this, and the command fills in the same. */
export const eventFields = {
  name: { type: 'text', emoji: 'any', label: 'Name', default: '', maxLength: 100 },
  description: { type: 'text', label: 'Description', default: '', maxLength: 1000, multiline: true, optional: true },
  starts: { type: 'text', clock: true, label: 'Starts', default: '', maxLength: 16, section: 'Time' },
  length: { type: 'number', label: 'Duration', default: 1, min: 1, max: 1000 },
  unit: { type: 'choice', partOf: 'length', label: 'Unit', default: 'hours', options: [{ value: 'minutes', label: 'Minutes' }, { value: 'hours', label: 'Hours' }, { value: 'days', label: 'Days' }] },
  repeats: { type: 'choice', label: 'Repeats', help: 'The next one is posted when the last one is over.', default: 'never', options: REPEATS },
  limit: { type: 'number', label: 'Limit', help: 'More members go on a waitlist. 0 for no limit.', default: 0, min: 0, max: 1000, section: 'Sign-Ups' },
  positions: { type: 'text', lines: true, label: 'Positions, One per Line', help: 'What members sign up as, each with its own limit if you like: Tank: 2', default: '', maxLength: 600, optional: true },
  location: { type: 'text', label: 'Location', default: '', maxLength: 100, optional: true, section: 'Details' },
  image: { type: 'text', label: 'Image Link', default: '', maxLength: 500, optional: true },
  channel: { type: 'channel', optional: true, label: 'Channel' },
} as const satisfies Fields;
export type EventInput = Values<typeof eventFields>;
export const durationOf = ({ length, unit }: Pick<EventInput, 'length' | 'unit'>) => lengthOf(length, unit);
