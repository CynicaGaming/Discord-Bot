import { logField } from '../../core/log.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

export const settings = {
  allowedRoles: {
    type: 'roles',
    half: true,
    label: 'Allowed Roles',
    help: "These members can use every command here. So can anyone whose own role has Discord's permission for it, such as Ban Members for /ban. Nobody can act on a member with the same or a higher role.",
    tab: 'General',
    section: 'Permissions',
  },
  protectedRoles: { type: 'roles', half: true, label: 'Protected Roles', help: "Members with any of these roles can't be punished with these commands." },
  log: logField,

  requireReason: { type: 'toggle', label: 'Require A Reason', tab: 'Commands', section: 'Commands', default: false },
  hidden: { type: 'toggle', label: 'Ephemeral Replies', help: 'Only the moderator sees the reply. Turn this off to let the channel see who was punished and why.', default: true },
  banDeletes: {
    type: 'choice',
    label: 'Delete Messages When Banning',
    help: 'How far back a ban removes what the member wrote, in every channel. Moderators can choose something else each time.',
    default: '0',
    options: [
      { value: '0', label: "Don't Delete Any" },
      { value: '3600', label: 'Last Hour' },
      { value: '86400', label: 'Last 24 Hours' },
      { value: '604800', label: 'Last 7 Days' },
    ],
  },
  recordOthers: {
    type: 'toggle',
    label: 'Record What Is Done Without The Bot',
    help: "Bans, kicks and time outs from Discord's own menus, or by other bots, are added to the member's history too. The bot needs View Audit Log for this.",
    default: true,
  },

  tell: { type: 'toggle', header: true, label: 'Private Message', tab: 'Private Message', section: 'Private Message', default: true },
  message: {
    type: 'text',
    label: 'Message',
    help: "Sent when a member is warned, timed out, kicked or banned. Many members don't accept private messages.",
    default: 'You were {action} in {server}.\nReason: {reason}',
    maxLength: 1500,
    multiline: true,
    placeholders: {
      Case: {
        action: { label: 'Action', help: 'What was done: warned, timed out, kicked or banned.' },
        reason: { label: 'Reason', help: 'The reason the moderator gave.' },
        length: { label: 'Length', help: 'How long it lasts, such as 7 days, or permanently.' },
      },
      User: common('user', 'username'),
      Server: common('server'),
    },
    showIf: 'tell',
  },
} as const satisfies Fields;

export type ModerationSettings = Values<typeof settings>;
