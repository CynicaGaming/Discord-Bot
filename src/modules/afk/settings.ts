import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const time = { label: 'Time Away', help: 'How long they have been away, such as 5 Minutes Ago.' };
const Member = { ...common('user', 'username'), time };
const Server = common('server');

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can use /afk. Leave empty for everyone.', tab: 'General', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these can't use /afk, even if they also have an allowed role." },

  message: { type: 'text', label: 'Without a Reason', default: '{user} is AFK ({time})', maxLength: 500, multiline: true, placeholders: { Member, Server }, tab: 'Messages', section: 'Messages' },
  reasonMessage: {
    type: 'text',
    label: 'With a Reason',
    default: '{user} is AFK: {reason} ({time})',
    maxLength: 500,
    multiline: true,
    placeholders: { Member: { ...Member, reason: { label: 'Reason', help: 'What they wrote after /afk.' } }, Server },
  },
} as const satisfies Fields;
