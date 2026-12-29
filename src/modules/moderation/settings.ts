import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

export const settings = {
  allowedRoles: {
    type: 'roles',
    half: true,
    label: 'Allowed Roles',
    help: 'Can use every command. Other members need the matching Discord permission, such as Ban Members for /ban.',
    tab: 'General',
    section: 'Permissions',
  },
  protectedRoles: { type: 'roles', half: true, label: 'Protected Roles', help: "Can't be punished with these commands." },

  requireReason: { type: 'toggle', label: 'Require Reason', tab: 'Commands', section: 'Commands', default: false },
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

  tell: { type: 'toggle', header: true, label: 'Private Message', help: 'Notifies members of the punishment and the reason.', tab: 'Private Message', section: 'Private Message', default: true },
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
} as const satisfies Fields;

export type ModerationSettings = Values<typeof settings>;
