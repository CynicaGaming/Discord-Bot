import type { Fields } from '../../core/module.ts';

/** What a counter can show, and what its channel is called when it has no name of its own. */
export const COUNTS = {
  members: { label: 'Members', name: 'Members' },
  people: { label: 'Members Without Bots', name: 'Members' },
  bots: { label: 'Bots', name: 'Bots' },
  online: { label: 'Online Members', name: 'Online' },
  voice: { label: 'Members in Voice Channels', name: 'In Voice' },
  role: { label: 'Members With a Role', name: '' },
  boosts: { label: 'Boosts', name: 'Boosts' },
  channels: { label: 'Channels', name: 'Channels' },
  roles: { label: 'Roles', name: 'Roles' },
  messages: { label: 'Messages Today', name: 'Messages Today' },
  joined: { label: 'New Members Today', name: 'New Today' },
};
export type Count = keyof typeof COUNTS;

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can view statistics in Discord. Everyone if empty.', tab: 'General', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },
  ignoredChannels: { type: 'channels', voice: true, label: 'Ignored Channels', help: "Activity in these channels isn't counted.", section: 'Statistics' },
  keepDays: { type: 'number', label: 'Keep Statistics For', help: 'Older days are permanently deleted.', unit: 'days', default: 365, min: 7, max: 1825 },

  activity: {
    type: 'list',
    item: 'Activity Role',
    titleKey: 'name',
    label: 'Activity Roles',
    help: 'Updated every hour. Members who no longer qualify lose the role again.',
    tab: 'Activity Roles',
    section: 'Activity Roles',
    max: 20,
    fields: {
      name: { type: 'text', label: 'Name', default: '', maxLength: 50 },
      kind: { type: 'choice', label: 'For', default: 'active', options: [{ value: 'active', label: 'Active Members' }, { value: 'inactive', label: 'Inactive Members' }] },
      roles: { type: 'roles', give: true, label: 'Roles' },
      messages: { type: 'number', half: true, label: 'Messages', help: '0 to not count messages.', default: 50, min: 0, max: 100_000 },
      voice: { type: 'number', half: true, label: 'Time in Voice', help: '0 to not count voice.', unit: 'hours', default: 0, min: 0, max: 2000 },
      days: { type: 'number', label: 'In the Last', help: 'Active members reach at least one of these numbers in this time. Inactive members reach neither, and have been in the server that long.', unit: 'days', default: 30, min: 1, max: 365 },
    },
  },
  activityIgnored: { type: 'roles', label: 'Ignored Roles', help: 'Never get an activity role.' },

  category: { type: 'channel', category: true, optional: true, label: 'Category', help: 'Counters appear above all categories if empty.', tab: 'Counters', section: 'Counters' },
  counters: {
    type: 'list',
    item: 'Counter',
    titleKey: 'count',
    label: 'Counters',
    help: 'Locked voice channels with a live number in their name, updated every six minutes.',
    max: 25,
    fields: {
      count: { type: 'choice', label: 'Counts', default: 'members', options: Object.entries(COUNTS).map(([value, { label }]) => ({ value, label })) },
      roles: { type: 'roles', label: 'Roles', help: 'Members with any of these roles.', showIf: { field: 'count', is: ['role'] } },
      name: {
        type: 'text', emoji: 'standard',
        label: 'Channel Name',
        help: 'Named after what it counts if empty.',
        default: '',
        maxLength: 90,
        optional: true,
        placeholders: { Counter: { count: { label: 'Number', help: 'Such as 1,204.' } } },
      },
    },
  },
} as const satisfies Fields;
