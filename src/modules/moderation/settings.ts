import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const escalation = {
  warnings: { type: 'number', label: 'Warnings', default: 3, min: 1, max: 100 },
  punish: {
    type: 'choice',
    label: 'Punishment',
    default: 'timeout',
    options: [
      { value: 'timeout', label: 'Time Out' },
      { value: 'kick', label: 'Kick' },
      { value: 'ban', label: 'Ban' },
    ],
  },
  // Up to the 28 days that Discord allows.
  hours: { type: 'number', label: 'Time Out For', unit: 'hours', default: 24, min: 1, max: 672, showIf: { field: 'punish', is: ['timeout'] } },
  days: { type: 'number', label: 'Ban For', help: '0 for permanent.', unit: 'days', default: 0, min: 0, max: 3650, showIf: { field: 'punish', is: ['ban'] } },
} as const satisfies Fields;

export const settings = {
  requireReason: { type: 'toggle', label: 'Require Reason', tab: 'General', section: 'General', default: false },
  hidden: { type: 'toggle', label: 'Ephemeral Replies', help: 'Replies are only visible to the moderator.', default: true },
  banDeletes: {
    type: 'choice',
    label: 'Delete Messages When Banning',
    help: 'Default for /ban. Moderators can change it for each ban.',
    default: '0',
    options: [
      { value: '0', label: 'None' },
      { value: '3600', label: 'Last Hour' },
      { value: '86400', label: 'Last 24 Hours' },
      { value: '604800', label: 'Last 7 Days' },
    ],
  },

  allowedRoles: {
    type: 'roles',
    half: true,
    label: 'Allowed Roles',
    help: 'Can use every command. Other members need the matching Discord permission, such as Ban Members for /ban.',
    section: 'Permissions',
  },
  protectedRoles: { type: 'roles', half: true, label: 'Protected Roles', help: "Can't be punished with these commands." },

  tell: { type: 'toggle', header: true, label: 'Private Message', help: 'Notifies members of the punishment and the reason.', section: 'Private Message', default: true },
  message: {
    type: 'text',
    label: 'Message',
    help: 'Not delivered to members who block private messages.',
    default: 'You were {action} in {server}.\nReason: {reason}',
    maxLength: 1500,
    multiline: true,
    placeholders: {
      Case: {
        action: { label: 'Action', help: 'Such as warned, timed out, kicked or banned.' },
        reason: { label: 'Reason', help: '' },
        length: { label: 'Length', help: 'Such as 7 days, or permanently.' },
      },
      User: common('user', 'username'),
      Server: common('server'),
    },
    showIf: 'tell',
  },

  appeals: { type: 'toggle', header: true, label: 'Ban Appeals', help: 'Banned users can ask to be unbanned on the website. The message about their ban has the link.', section: 'Ban Appeals', default: false },
  appealChannel: { type: 'channel', optional: true, label: 'Appeal Channel', help: 'New appeals are posted here, with buttons to approve or reject them.', showIf: 'appeals' },
  appealWait: { type: 'number', label: 'Wait After a Rejection', help: 'Before the user can appeal again. 0 for no wait.', unit: 'days', default: 30, min: 0, max: 3650, showIf: 'appeals' },

  warnDays: { type: 'number', label: 'Warnings Expire After', help: '0 for never. They stay in the history.', unit: 'days', default: 0, min: 0, max: 3650, tab: 'Warning Punishments', section: 'General' },
  escalation: {
    type: 'list', item: 'Punishment', titleKey: 'warnings', prefix: 'Warnings: ', label: 'Punishments', section: 'Punishments', max: 20, fields: escalation,
    help: "Given when a member reaches this number of warnings. Warnings by Auto Mod don't count, because its rules have punishments of their own.",
  },
} as const satisfies Fields;
