import type { Fields, Item, Values } from '../../core/module.ts';

const who = ['user', 'username', 'server'];
const inTicket = [...who, 'number', 'type'];

const clock = Array.from({ length: 49 }, (_, i) => {
  const value = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
  return { value, label: value };
});

const question = {
  label: { type: 'text', label: 'Question', default: '', maxLength: 45 },
  kind: {
    type: 'choice',
    label: 'Answer Type',
    default: 'short',
    options: [
      { value: 'short', label: 'Short Text' },
      { value: 'long', label: 'Long Text' },
      { value: 'choice', label: 'Pick From A List' },
      { value: 'files', label: 'Files' },
    ],
  },
  options: {
    type: 'text',
    label: 'Choices, One Per Line',
    default: '',
    maxLength: 2000,
    multiline: true,
    showIf: { field: 'kind', is: ['choice'] },
  },
  hint: { type: 'text', label: 'Hint', default: '', maxLength: 100, optional: true },
  required: { type: 'toggle', label: 'Required', default: true },
  conditional: { type: 'toggle', label: 'Only Ask After A Certain Answer', default: false },
  ifQuestion: { type: 'number', label: 'Question Number', default: 1, min: 1, max: 25, showIf: 'conditional' },
  ifAnswer: { type: 'text', label: 'Answer', default: '', maxLength: 100, showIf: 'conditional' },
} as const satisfies Fields;

const type = {
  name: { type: 'text', label: 'Name', default: '', maxLength: 50 },
  emoji: { type: 'emoji', label: 'Emoji' },
  buttonColor: {
    type: 'choice',
    label: 'Button Color',
    default: '1',
    options: [
      { value: '1', label: 'Blue' },
      { value: '2', label: 'Gray' },
      { value: '3', label: 'Green' },
      { value: '4', label: 'Red' },
    ],
  },
  description: { type: 'text', label: 'Description In Menus', default: '', maxLength: 100, optional: true },

  staff: { type: 'roles', label: 'Staff Roles', section: 'Staff' },
  ping: { type: 'toggle', label: 'Notify Staff Of New Tickets', default: true },
  claimMode: {
    type: 'choice',
    label: 'Once Claimed, Other Staff',
    default: 'write',
    options: [
      { value: 'write', label: 'Can Still Reply' },
      { value: 'read', label: 'Can Only Read' },
      { value: 'hide', label: "Can't See The Ticket" },
    ],
  },

  category: { type: 'channel', category: true, optional: true, label: 'Category For New Tickets', section: 'Channel' },
  channelName: {
    type: 'text',
    label: 'Channel Name',
    default: '{type}-{number}',
    maxLength: 60,
    placeholders: ['type', 'number', 'username'],
  },
  opening: {
    type: 'text',
    label: 'Opening Message',
    default: 'Thanks for reaching out, {user}. Someone will be with you soon.',
    maxLength: 1500,
    multiline: true,
    placeholders: inTicket,
  },

  questions: { type: 'list', item: 'Question', titleKey: 'label', label: 'Questions', section: 'Form', max: 25, fields: question },

  application: { type: 'toggle', label: 'Approve Or Deny Instead Of Just Closing', section: 'Applications', default: false },
  approvedRoles: { type: 'roles', give: true, label: 'Roles Given On Approval', showIf: 'application' },
  approvedMessage: {
    type: 'text',
    label: 'Approval Message',
    default: 'Good news, {user}: your {type} request in {server} was approved.',
    maxLength: 1000,
    multiline: true,
    placeholders: inTicket,
    showIf: 'application',
  },
  deniedMessage: {
    type: 'text',
    label: 'Denial Message',
    default: 'Your {type} request in {server} was not approved this time.',
    maxLength: 1000,
    multiline: true,
    placeholders: inTicket,
    showIf: 'application',
  },

  maxOpen: { type: 'number', label: 'Open Tickets Per Person', section: 'Limits', default: 1, min: 1, max: 20 },
  cooldown: { type: 'number', label: 'Wait Between Tickets', unit: 'minutes', default: 0, min: 0, max: 43200 },
  accountAge: { type: 'number', label: 'Minimum Account Age', unit: 'days', default: 0, min: 0, max: 3650 },
  memberAge: { type: 'number', label: 'Minimum Time In Server', unit: 'days', default: 0, min: 0, max: 3650 },
  allowed: { type: 'roles', label: 'Only These Roles Can Open' },
  hoursMode: {
    type: 'choice',
    label: 'Outside Support Hours',
    default: 'open',
    options: [
      { value: 'open', label: 'Open As Usual' },
      { value: 'notice', label: 'Open With A Notice' },
      { value: 'closed', label: "Can't Open" },
    ],
  },

  replyTarget: {
    type: 'number',
    label: 'Remind Staff If Unanswered For',
    section: 'Automation',
    unit: 'minutes',
    default: 0,
    min: 0,
    max: 10080,
  },
  escalate: { type: 'roles', label: 'Also Notify These Roles' },
  closeAfter: { type: 'number', label: 'Close If The Member Is Silent For', unit: 'hours', default: 0, min: 0, max: 720 },
  closeWarning: { type: 'number', label: 'Warn Them Before Closing By', unit: 'hours', default: 12, min: 0, max: 168 },

  memberCloses: { type: 'toggle', label: 'Member Can Close Their Ticket', section: 'Closing', default: true },
  deleteAfter: { type: 'number', label: 'Delete Channel After', unit: 'hours', default: 24, min: 0, max: 720 },
  sendTranscript: { type: 'toggle', label: 'Send The Member A Transcript', default: true },
  rating: { type: 'toggle', label: 'Ask The Member For A Rating', default: true },
} as const satisfies Fields;

const panel = {
  channel: { type: 'channel', label: 'Channel' },
  title: { type: 'text', label: 'Title', default: 'Need Help?', maxLength: 200 },
  message: {
    type: 'text',
    label: 'Message',
    default: 'Pick a topic below to open a private ticket with our staff.',
    maxLength: 3000,
    multiline: true,
  },
  color: { type: 'color', label: 'Color', default: '#f2b84b' },
  style: {
    type: 'choice',
    label: 'Ticket Types Shown As',
    default: 'buttons',
    options: [
      { value: 'buttons', label: 'Buttons' },
      { value: 'menu', label: 'A Menu' },
    ],
  },
  // 25 is what one Discord message can hold.
  types: { type: 'list', item: 'Ticket Type', titleKey: 'name', label: 'Ticket Types', max: 25, fields: type },
} as const satisfies Fields;

const hours = {
  days: {
    type: 'choice',
    label: 'Days',
    default: '12345',
    // Digits are weekdays, with Sunday as 0.
    options: [
      { value: '12345', label: 'Monday To Friday' },
      { value: '0123456', label: 'Every Day' },
      { value: '06', label: 'Saturday And Sunday' },
      ...['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, i) => ({ value: `${i}`, label })),
    ],
  },
  from: { type: 'choice', label: 'From', default: '09:00', options: clock.slice(0, -1) },
  to: { type: 'choice', label: 'Until', default: '17:00', options: clock.slice(1) },
} as const satisfies Fields;

export const settings = {
  panels: { type: 'list', item: 'Panel', titleKey: 'title', label: 'Panels', section: 'Panels', max: 100, fields: panel },

  log: { type: 'channel', optional: true, label: 'Log And Transcript Channel', section: 'Log' },

  timezone: {
    type: 'choice',
    label: 'Time Zone',
    section: 'Support Hours',
    default: 'UTC',
    options: [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])].map((value) => ({ value, label: value.replaceAll('_', ' ') })),
  },
  hours: { type: 'list', item: 'Open Hours', titleKey: 'days', label: 'Open Hours', max: 20, fields: hours },
  closedNotice: {
    type: 'text',
    label: 'Notice Outside These Hours',
    default: 'Our staff is away right now and will answer when support opens again.',
    maxLength: 500,
    multiline: true,
  },

  replies: {
    type: 'list',
    item: 'Saved Reply',
    titleKey: 'name',
    label: 'Saved Replies',
    section: 'Saved Replies',
    max: 100,
    fields: {
      name: { type: 'text', label: 'Name', default: '', maxLength: 80 },
      message: { type: 'text', label: 'Message', default: '', maxLength: 1900, multiline: true, placeholders: inTicket },
    },
  },
} as const satisfies Fields;

export type TicketSettings = Values<typeof settings>;
export type Panel = Item<typeof panel>;
export type TicketType = Item<typeof type>;
export type Question = Item<typeof question>;

export const allTypes = (s: TicketSettings): TicketType[] => s.panels.flatMap((p) => p.types);
export const typeById = (s: TicketSettings, id: string) => allTypes(s).find((t) => t.id === id);
/** Stands in for a type that was deleted while its tickets are still open. Only administrators are its staff. */
export const typeFields = type;

/** Whether support is open. Without any hours set, it always is. */
export function isOpen(s: Pick<TicketSettings, 'hours' | 'timezone'>, now = new Date()) {
  if (!s.hours.length) return true;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: s.timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const time = `${parts.hour}:${parts.minute}`;
  return s.hours.some(({ days, from, to }) => {
    if (from < to) return days.includes(`${day}`) && time >= from && time < to;
    // Past midnight, such as 20:00 to 02:00: the early part belongs to the day before.
    return (days.includes(`${day}`) && time >= from) || (days.includes(`${(day + 6) % 7}`) && time < to);
  });
}
