import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const time = { label: 'Time Away', help: 'Such as 5 Minutes Ago.' };
const Member = { ...common('user', 'username'), time };
const Server = common('server');

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can use /afk. Everyone if empty.', tab: 'General', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },

  message: { type: 'text', label: 'Without a Reason', default: '{user} is AFK ({time})', maxLength: 500, multiline: true, placeholders: { Member, Server }, tab: 'Messages', section: 'Messages' },
  reasonMessage: {
    type: 'text',
    label: 'With a Reason',
    default: '{user} is AFK: {reason} ({time})',
    maxLength: 500,
    multiline: true,
    placeholders: { Member: { ...Member, reason: { label: 'Reason', help: '' } }, Server },
  },
} as const satisfies Fields;
