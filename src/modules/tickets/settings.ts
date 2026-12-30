import { isDeepStrictEqual } from 'node:util';
import type { Fields, Item, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import { staffOf } from '../../core/staff.ts';
import type { Settings, Store } from '../../core/store.ts';

const ticket = {
  type: { label: 'Ticket Type', help: '' },
  number: { label: 'Ticket Number', help: 'Such as 0042.' },
};
const inTicket = { Ticket: ticket, User: common('user', 'username'), Server: common('server') };

const question = {
  label: { type: 'text', emoji: 'standard', label: 'Question', default: '', maxLength: 45 },
  kind: {
    type: 'choice',
    label: 'Answer Type',
    default: 'short',
    options: [
      { value: 'short', label: 'Short Text' },
      { value: 'long', label: 'Long Text' },
      { value: 'choice', label: 'Pick From a List' },
      { value: 'files', label: 'Files' },
    ],
  },
  options: {
    type: 'text', emoji: 'standard',
    label: 'Choices, One per Line',
    default: '',
    maxLength: 2000,
    multiline: true,
    showIf: { field: 'kind', is: ['choice'] },
  },
  hint: { type: 'text', emoji: 'standard', label: 'Hint', help: 'Example shown in the empty field.', default: '', maxLength: 100, optional: true },
  required: { type: 'toggle', label: 'Required', default: true },
  conditional: { type: 'toggle', label: 'Only Ask After a Certain Answer', default: false },
  ifQuestion: { type: 'number', label: 'Question Number', help: 'Position in the list. Must be an earlier question.', default: 1, min: 1, max: 25, showIf: 'conditional' },
  ifAnswer: { type: 'text', label: 'Answer', help: 'Must match exactly, ignoring case.', default: '', maxLength: 100, showIf: 'conditional' },
} as const satisfies Fields;

// Set once for the whole server, staff in the dashboard's settings. A ticket type can switch to its own version of either group.
const staff = {
  staff: { type: 'roles', label: 'Roles', help: 'Can view and answer these tickets.' },
  ping: { type: 'toggle', label: 'Reminder of New Tickets', help: 'Mentions these roles.', default: true },
} as const satisfies Fields;

const channel = {
  category: { type: 'channel', category: true, optional: true, label: 'Category', section: 'New Tickets' },
  channelName: {
    type: 'text', emoji: 'standard',
    label: 'Channel Name',
    default: '{type}-{number}',
    maxLength: 60,
    placeholders: { Ticket: ticket, User: common('username') },
  },
  opening: {
    type: 'text',
    label: 'Opening Message',
    default: 'Thanks for reaching out, {user}. Someone will be with you soon.',
    maxLength: 1500,
    multiline: true,
    placeholders: inTicket,
  },
} as const satisfies Fields;

/** The same fields inside a ticket type, shown only while it uses its own. */
const only = <F extends Fields>(toggle: string, fields: F) =>
  Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, { ...field, tab: undefined, section: undefined, showIf: toggle }])) as unknown as F;

const type = {
  name: { type: 'text', emoji: 'standard', label: 'Name', default: '', maxLength: 50 },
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
    showIf: { parent: 'style', is: ['buttons'] },
  },
  description: {
    type: 'text', emoji: 'standard',
    label: 'Description',
    help: 'Only shown in a menu.',
    default: '',
    maxLength: 100,
    optional: true,
    showIf: { parent: 'style', is: ['menu'] },
  },

  questions: { type: 'list', item: 'Question', titleKey: 'label', label: 'Questions', help: 'Asked before the ticket opens.', section: 'Questions', max: 25, fields: question },

  application: { type: 'toggle', header: true, label: 'Approve or Reject', help: 'For requests that need a decision, such as applications.', section: 'Approve or Reject', default: false },
  approvedRoles: { type: 'roles', give: true, label: 'Roles Given on Approval', showIf: 'application' },
  tellApproved: { type: 'toggle', label: 'Send Approval Message', help: 'Sent as a private message.', default: true, showIf: 'application' },
  approvedMessage: {
    type: 'text',
    label: 'Approval Message',
    default: 'Good news, {user}: your {type} request in {server} was approved.',
    maxLength: 1000,
    multiline: true,
    placeholders: inTicket,
    showIf: 'tellApproved',
  },
  tellDenied: { type: 'toggle', label: 'Send Rejection Message', help: 'Sent as a private message.', default: true, showIf: 'application' },
  deniedMessage: {
    type: 'text',
    label: 'Rejection Message',
    default: 'Your {type} request in {server} was not approved this time.',
    maxLength: 1000,
    multiline: true,
    placeholders: inTicket,
    showIf: 'tellDenied',
  },

  ownStaff: { type: 'toggle', header: true, label: 'Custom Roles', help: 'Replaces the Administrator Roles for this type.', section: 'Custom Roles', default: false },
  ...only('ownStaff', staff),
  // Without it, the usual staff could read these tickets' transcripts in the shared channel.
  ownTranscripts: { type: 'channel', optional: true, label: 'Transcript Channel', help: 'Uses the main transcript channel if empty, where other administrators may have access.', showIf: 'ownStaff' },

  ownChannel: { type: 'toggle', header: true, label: 'Custom Message', help: 'Replaces the opening message, category and channel name.', section: 'Custom Message', default: false },
  ...only('ownChannel', channel),
} as const satisfies Fields;

const panel = {
  channel: { type: 'channel', label: 'Channel' },
  title: { type: 'text', emoji: 'any', label: 'Title', default: 'Need Help?', maxLength: 200 },
  message: {
    type: 'text',
    label: 'Message',
    default: 'Pick a topic below to open a private ticket with our administrators.',
    maxLength: 3000,
    multiline: true,
  },
  color: { type: 'color', label: 'Color', default: '', embed: true },
  style: {
    type: 'choice',
    label: 'Ticket Types Shown As',
    default: 'buttons',
    options: [
      { value: 'buttons', label: 'Buttons' },
      { value: 'menu', label: 'Menu' },
    ],
  },
  // 25 is what one Discord message can hold.
  types: { type: 'list', item: 'Ticket Type', titleKey: 'name', label: 'Ticket Types', max: 25, fields: type },
} as const satisfies Fields;

const times = Array.from({ length: 48 }, (_, i) => ({ value: String(i * 30), label: `${(i >> 1) % 12 || 12}:${i % 2 ? '30' : '00'} ${i < 24 ? 'AM' : 'PM'}` }));

const hours = {
  days: {
    type: 'choice',
    label: 'Days',
    default: 'weekdays',
    options: [
      { value: 'every', label: 'Every Day' },
      { value: 'weekdays', label: 'Monday to Friday' },
      { value: 'weekends', label: 'Saturday and Sunday' },
      ...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((label, i) => ({ value: String((i + 1) % 7), label })),
    ],
  },
  opens: { type: 'choice', half: true, label: 'From', default: '540', options: times },
  closes: { type: 'choice', half: true, label: 'To', default: '1020', options: times },
} as const satisfies Fields;

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can open tickets. Everyone if empty.', tab: 'General', section: 'Permissions' },
  blockedRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },

  ...channel,

  maxOpen: { type: 'number', label: 'Open Tickets per Person', help: '0 for no limit.', default: 1, min: 0, max: 20 },

  spam: { type: 'toggle', header: true, label: 'Spam Protection', section: 'Spam Protection', default: false },
  cooldown: { type: 'number', label: 'Wait Between Tickets', help: '0 for no wait.', unit: 'minutes', default: 10, min: 0, max: 43200, showIf: 'spam' },
  accountAge: { type: 'number', label: 'Minimum Account Age', help: '0 for no minimum.', unit: 'days', default: 0, min: 0, max: 3650, showIf: 'spam' },
  memberAge: { type: 'number', label: 'Minimum Time in Server', help: '0 for no minimum.', unit: 'days', default: 0, min: 0, max: 3650, showIf: 'spam' },

  ping: { ...staff.ping, help: 'Mentions the Administrator Roles chosen in Settings.', section: 'Administrator Reminders' },
  reminders: { type: 'toggle', label: 'Reminder of Unanswered Tickets', help: 'Mentions administrators when a member is still waiting for a reply.', default: false },
  replyTarget: { type: 'number', label: 'Remind When Unanswered For', unit: 'minutes', default: 30, min: 1, max: 10080, showIf: 'reminders' },
  escalate: { type: 'roles', label: 'Also Notify These Roles', help: 'Only for unanswered tickets.', showIf: 'reminders' },

  memberCloses: { type: 'toggle', label: 'Member Can Close Their Ticket', help: 'When off, only administrators can close tickets.', section: 'Closing', default: true },
  rating: { type: 'toggle', label: 'Ask for Rating', help: 'Up to five stars, after closing.', default: true },
  deleteAfter: { type: 'number', label: 'Delete Channel After', help: 'Time after closing. 0 to delete immediately.', unit: 'hours', default: 24, min: 0, max: 720 },

  closeOnLeave: { type: 'toggle', label: 'Close When Member Leaves', default: false },
  closeInactive: { type: 'toggle', label: 'Close Inactive Tickets', help: "When the member doesn't reply to an administrator. They are warned first.", default: false },
  warnAfter: { type: 'number', half: true, label: 'Warn After', unit: 'hours', default: 48, min: 1, max: 8760, showIf: 'closeInactive' },
  closeAfter: { type: 'number', half: true, label: 'Close After Warning', unit: 'hours', default: 24, min: 1, max: 720, showIf: 'closeInactive' },
  warning: {
    type: 'text',
    label: 'Warning Message',
    default: '{user}, this ticket closes {closing} unless you reply.',
    maxLength: 1500,
    multiline: true,
    placeholders: { Ticket: { ...ticket, closing: { label: 'Closing Time', help: 'Such as "in 24 hours".' } }, User: inTicket.User, Server: inTicket.Server },
    showIf: 'closeInactive',
  },

  transcripts: { type: 'toggle', header: true, label: 'Transcripts', help: 'Saves the conversation when a ticket closes.', section: 'Transcripts', default: true },
  transcriptChannel: { type: 'channel', optional: true, label: 'Transcript Channel', help: 'Anyone with access to this channel can read them.', showIf: 'transcripts' },
  sendTranscript: { type: 'toggle', label: 'Send Transcript to Member', help: 'Sent as a private message.', default: true, showIf: 'transcripts' },
  images: { type: 'toggle', label: 'Include Images', help: 'Increases the file size.', default: true, showIf: 'transcripts' },

  content: { type: 'toggle', header: true, label: 'Ticket History', help: 'Saves form answers and conversations for the Tickets page and exports.', section: 'Ticket History', default: true },
  contentDays: { type: 'number', label: 'Keep For', help: 'After closing. Details such as type, times and rating are always kept.', unit: 'days', default: 365, min: 1, max: 3650, showIf: 'content' },
  contentFiles: { type: 'toggle', label: 'Save Files', help: 'Images, videos and other files of any size, on the computer that runs the bot. Not part of its backups.', default: true, showIf: 'content' },

  hoursOn: { type: 'toggle', header: true, label: 'Support Hours', help: "Uses the server's Time Zone in Settings. Reminders of unanswered tickets wait until administrators are back.", tab: 'Support Hours', section: 'Support Hours', default: false },
  hours: { type: 'list', item: 'Hours', titleKey: 'days', label: 'Hours', help: 'Ending earlier than they start, they run past midnight. The same time twice is all day.', max: 14, fields: hours, showIf: 'hoursOn' },
  awayTickets: {
    type: 'choice',
    label: 'Outside These Hours',
    default: 'open',
    options: [
      { value: 'open', label: 'Allow New Tickets' },
      { value: 'closed', label: "Don't Allow New Tickets" },
    ],
    showIf: 'hoursOn',
  },
  awayMessage: {
    type: 'text',
    label: 'Message Outside These Hours',
    help: 'Sent in the new ticket, or instead of opening one.',
    default: 'Our administrators are away right now. They will be back {opens}.',
    maxLength: 1500,
    multiline: true,
    placeholders: { Hours: { opens: { label: 'Next Opening Time', help: 'Such as "in 9 hours".' } }, User: inTicket.User, Server: inTicket.Server },
    showIf: 'hoursOn',
  },

  panels: { type: 'list', item: 'Panel', titleKey: 'title', label: 'Panels', help: 'Messages where members open tickets.', tab: 'Panels', section: 'Panels', max: 100, fields: panel },

  replies: {
    type: 'list',
    item: 'Saved Reply',
    titleKey: 'name',
    label: 'Saved Replies',
    help: 'Sent with /ticket reply, or inserted on the Tickets page.',
    tab: 'Saved Replies',
    section: 'Saved Replies',
    max: 100,
    fields: {
      name: { type: 'text', label: 'Name', default: '', maxLength: 80 },
      message: { type: 'text', label: 'Message', default: '', maxLength: 1900, multiline: true, placeholders: inTicket },
    },
  },
} as const satisfies Fields;

/** With the server's staff, who are set for all modules at once. */
export type TicketSettings = Values<typeof settings> & { staff: string[] };
export const withStaff = (own: Values<typeof settings>, store: Store, guildId: string): TicketSettings => ({ ...own, staff: staffOf(store, guildId) });
export type Panel = Item<typeof panel>;
export type TicketType = Item<typeof type>;
export type Question = Item<typeof question>;

const groups = { ownStaff: staff, ownChannel: channel };

/** A type as it works in practice: the server's settings wherever it doesn't use its own. */
export function resolve(s: TicketSettings, type: TicketType): TicketType {
  const resolved = { ...type } as Record<string, unknown>;
  for (const [toggle, fields] of Object.entries(groups)) {
    if (!type[toggle as keyof typeof groups]) for (const key of Object.keys(fields)) resolved[key] = s[key as keyof TicketSettings];
  }
  return resolved as TicketType;
}

export const allTypes = (s: TicketSettings) => s.panels.flatMap((p) => p.types.map((type) => resolve(s, type)));
export const typeById = (s: TicketSettings, id: string) => allTypes(s).find((t) => t.id === id);

const pick = (from: Settings, keys: string[]) => Object.fromEntries(keys.filter((key) => key in from).map((key) => [key, from[key]]));

/** Brings settings saved by the first versions into today's shape. Anything saved since then is left alone. */
export function upgrade(saved: Settings): Settings {
  const panels = (from: Settings) => (from.panels as Settings[] | undefined) ?? [];
  const types = panels(saved).flatMap((p) => p.types as Settings[]);
  if ('transcripts' in saved || !(types.length || 'log' in saved)) return saved;
  const upgraded = structuredClone(saved);

  // At first every type had all settings to itself. The first type's become the server's, and types that differ keep theirs.
  if (types.length && !('maxOpen' in saved)) {
    const rules = ['maxOpen', 'cooldown', 'accountAge', 'memberAge', 'replyTarget', 'escalate', 'memberCloses', 'deleteAfter', 'sendTranscript', 'rating'];
    Object.assign(upgraded, pick(types[0], rules));
    for (const [toggle, fields] of Object.entries(groups)) {
      const shared = pick(types[0], Object.keys(fields));
      Object.assign(upgraded, shared);
      // The server's staff aren't part of these settings anymore, so each type keeps its own.
      for (const type of panels(upgraded).flatMap((p) => p.types as Settings[])) type[toggle] = toggle === 'ownStaff' || !isDeepStrictEqual(pick(type, Object.keys(fields)), shared);
    }
  }
  // Then 0 meant off, where a section has a switch today.
  Object.assign(upgraded, {
    spam: ['cooldown', 'accountAge', 'memberAge'].some((key) => upgraded[key]),
    reminders: !!upgraded.replyTarget,
    transcripts: !!upgraded.log || upgraded.sendTranscript !== false,
    transcriptChannel: upgraded.log ?? null,
  });
  if (!upgraded.replyTarget) delete upgraded.replyTarget;
  return upgraded;
}

/** Stands in for a type that was deleted while its tickets are still open. Only administrators are its staff. */
export const typeFields = type;
