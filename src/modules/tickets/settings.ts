import { isDeepStrictEqual } from 'node:util';
import type { Fields, Item, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import { staffOf } from '../../core/staff.ts';
import type { Settings, Store } from '../../core/store.ts';

const ticket = {
  type: { label: 'Ticket Type', help: 'The type of ticket the member opened.' },
  number: { label: 'Ticket Number', help: "The ticket's number, such as 0042." },
};
const inTicket = { Ticket: ticket, User: common('user', 'username'), Server: common('server') };

const question = {
  label: { type: 'text', label: 'Question', help: 'What members are asked.', default: '', maxLength: 45 },
  kind: {
    type: 'choice',
    label: 'Answer Type',
    help: 'How they can answer.',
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
    help: 'Members pick one of these.',
    default: '',
    maxLength: 2000,
    multiline: true,
    showIf: { field: 'kind', is: ['choice'] },
  },
  hint: { type: 'text', label: 'Hint', help: 'Shown in the empty answer box, as an example.', default: '', maxLength: 100, optional: true },
  required: { type: 'toggle', label: 'Required', help: 'Off, members can leave it empty.', default: true },
  conditional: { type: 'toggle', label: 'Only Ask After A Certain Answer', help: 'Skips this question unless an earlier one got the answer you set.', default: false },
  ifQuestion: { type: 'number', label: 'Question Number', help: 'Which earlier question to look at, counted from the top.', default: 1, min: 1, max: 25, showIf: 'conditional' },
  ifAnswer: { type: 'text', label: 'Answer', help: "Has to match exactly. Capital letters don't matter.", default: '', maxLength: 100, showIf: 'conditional' },
} as const satisfies Fields;

// Set once for the whole server, staff in the dashboard's settings. A ticket type can switch to its own version of either group.
const staff = {
  staff: { type: 'roles', label: 'Staff Roles', help: 'They can see and answer these tickets.' },
  ping: { type: 'toggle', label: 'Reminder Of New Tickets', help: 'Tags them in each new ticket.', default: true },
} as const satisfies Fields;

const channel = {
  category: { type: 'channel', category: true, optional: true, label: 'Category', help: 'Where new ticket channels go.', section: 'New Tickets' },
  channelName: {
    type: 'text',
    label: 'Channel Name',
    help: 'What each new ticket channel is called.',
    default: '{type}-{number}',
    maxLength: 60,
    placeholders: { Ticket: ticket, User: common('username') },
  },
  opening: {
    type: 'text',
    label: 'Opening Message',
    help: 'The first message in every new ticket.',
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
  name: { type: 'text', label: 'Name', help: 'What members see when they pick it.', default: '', maxLength: 50 },
  buttonColor: {
    type: 'choice',
    label: 'Button Color',
    help: 'How the button looks in Discord.',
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
    type: 'text',
    label: 'Description',
    help: 'Shown under the name in the menu.',
    default: '',
    maxLength: 100,
    optional: true,
    showIf: { parent: 'style', is: ['menu'] },
  },

  questions: { type: 'list', item: 'Question', titleKey: 'label', label: 'Questions', help: 'Asked before the ticket opens.', section: 'Questions', max: 25, fields: question },

  application: { type: 'toggle', header: true, label: 'Approve Or Reject', help: 'For requests that staff say yes or no to, such as applications.', section: 'Approve Or Reject', default: false },
  approvedRoles: { type: 'roles', give: true, label: 'Roles Given On Approval', help: 'Members get these as soon as they are approved.', showIf: 'application' },
  tellApproved: { type: 'toggle', label: 'Send Approval Message', help: 'Sent to the member privately.', default: true, showIf: 'application' },
  approvedMessage: {
    type: 'text',
    label: 'Approval Message',
    help: 'What it says when they are approved.',
    default: 'Good news, {user}: your {type} request in {server} was approved.',
    maxLength: 1000,
    multiline: true,
    placeholders: inTicket,
    showIf: 'tellApproved',
  },
  tellDenied: { type: 'toggle', label: 'Send Rejection Message', help: 'Sent to the member privately.', default: true, showIf: 'application' },
  deniedMessage: {
    type: 'text',
    label: 'Rejection Message',
    help: 'What it says when they are rejected.',
    default: 'Your {type} request in {server} was not approved this time.',
    maxLength: 1000,
    multiline: true,
    placeholders: inTicket,
    showIf: 'tellDenied',
  },

  ownStaff: { type: 'toggle', header: true, label: 'Different Staff', help: 'Other people handle this type than your usual staff.', section: 'Different Staff', default: false },
  ...only('ownStaff', staff),
  // Without it, the usual staff could read these tickets' transcripts in the shared channel.
  ownTranscripts: { type: 'channel', optional: true, label: 'Transcript Channel', help: 'Only for this type. Leave empty for the usual channel, where your other staff can read along.', showIf: 'ownStaff' },

  ownChannel: { type: 'toggle', header: true, label: 'Different Channel And Message', help: 'This type gets its own category, channel name and opening message.', section: 'Different Channel And Message', default: false },
  ...only('ownChannel', channel),
} as const satisfies Fields;

const panel = {
  channel: { type: 'channel', label: 'Channel', help: 'Where the panel is posted.' },
  title: { type: 'text', label: 'Title', help: 'The bold line at the top.', default: 'Need Help?', maxLength: 200 },
  message: {
    type: 'text',
    label: 'Message',
    help: 'What members read above the ticket types.',
    default: 'Pick a topic below to open a private ticket with our staff.',
    maxLength: 3000,
    multiline: true,
  },
  color: { type: 'color', label: 'Color', help: 'The line along the left side of the panel.', default: '#f2b84b' },
  style: {
    type: 'choice',
    label: 'Ticket Types Shown As',
    help: 'A menu is tidier once there are many.',
    default: 'buttons',
    options: [
      { value: 'buttons', label: 'Buttons' },
      { value: 'menu', label: 'Menu' },
    ],
  },
  // 25 is what one Discord message can hold.
  types: { type: 'list', item: 'Ticket Type', titleKey: 'name', label: 'Ticket Types', help: 'What members can open a ticket about.', max: 25, fields: type },
} as const satisfies Fields;

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can open tickets. Leave empty for everyone.', tab: 'General', section: 'Permissions' },
  blockedRoles: { type: 'roles', half: true, label: 'Blocked Roles', help: "Members with any of these can't open tickets, even if they also have an allowed role." },
  blockedMembers: { type: 'members', label: 'Blocked Members', help: "These people can't open tickets." },

  ...channel,

  maxOpen: { type: 'number', label: 'Open Tickets Per Person', help: '0 means no limit.', default: 1, min: 0, max: 20 },

  spam: { type: 'toggle', header: true, label: 'Spam Protection', help: 'Keeps people from opening tickets just to annoy.', section: 'Spam Protection', default: false },
  cooldown: { type: 'number', label: 'Wait Between Tickets', help: 'Counted from the last ticket they opened. 0 means no wait.', unit: 'minutes', default: 10, min: 0, max: 43200, showIf: 'spam' },
  accountAge: { type: 'number', label: 'Minimum Account Age', help: 'How old their Discord account has to be. 0 means any age.', unit: 'days', default: 0, min: 0, max: 3650, showIf: 'spam' },
  memberAge: { type: 'number', label: 'Minimum Time In Server', help: 'How long they have to be in the server. 0 means no wait.', unit: 'days', default: 0, min: 0, max: 3650, showIf: 'spam' },

  ping: { ...staff.ping, help: 'Pick your Staff Roles in Dashboard Settings.', section: 'Staff Reminders' },
  reminders: { type: 'toggle', label: 'Reminder Of Unanswered Tickets', help: 'Tags staff again when a member is still waiting for an answer.', default: false },
  replyTarget: { type: 'number', label: 'Remind When Unanswered For', help: 'How long a member may wait before staff are reminded.', unit: 'minutes', default: 30, min: 1, max: 10080, showIf: 'reminders' },
  escalate: { type: 'roles', label: 'Also Notify These Roles', help: 'For example a team lead. They only hear about late answers.', showIf: 'reminders' },

  transcripts: { type: 'toggle', header: true, label: 'Transcripts', help: 'Keeps a copy of the conversation when a ticket closes.', section: 'Transcripts', default: true },
  transcriptChannel: { type: 'channel', optional: true, label: 'Transcript Channel', help: 'Where copies are posted. Anyone who sees this channel can read them.', showIf: 'transcripts' },
  sendTranscript: { type: 'toggle', label: 'Send Transcript To Member', help: 'They get the same copy in a private message.', default: true, showIf: 'transcripts' },
  images: { type: 'toggle', label: 'Include Images', help: 'Makes the copies larger, but complete.', default: true, showIf: 'transcripts' },

  panels: { type: 'list', item: 'Panel', titleKey: 'title', label: 'Panels', help: 'A message where members open tickets.', tab: 'Panels', section: 'Panels', max: 100, fields: panel },

  memberCloses: { type: 'toggle', tab: 'Closing', label: 'Member Can Close Their Ticket', help: 'Off, only staff can close it.', section: 'Closing', default: true },
  rating: { type: 'toggle', label: 'Ask For Rating', help: 'After closing, the member can give up to five stars.', default: true },
  deleteAfter: { type: 'number', label: 'Delete Channel After', help: 'Counted from when the ticket closes. 0 means right away.', unit: 'hours', default: 24, min: 0, max: 720 },

  replies: {
    type: 'list',
    item: 'Saved Reply',
    titleKey: 'name',
    label: 'Saved Replies',
    help: 'Answers staff can send again and again, without typing them.',
    tab: 'Saved Replies',
    section: 'Saved Replies',
    max: 100,
    fields: {
      name: { type: 'text', label: 'Name', help: 'What staff pick it by.', default: '', maxLength: 80 },
      message: { type: 'text', label: 'Message', help: 'What is sent in the ticket.', default: '', maxLength: 1900, multiline: true, placeholders: inTicket },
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
