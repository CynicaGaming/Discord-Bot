import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

export const settings = {
  channel: { type: 'channel', optional: true, label: 'Party Channel', help: 'Posts where /lfg is used if empty.', tab: 'General', section: 'General' },
  hours: { type: 'number', label: 'Close After', help: "Deletes parties that haven't filled up.", unit: 'hours', default: 24, min: 1, max: 720 },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can start and join parties. Everyone if empty.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },

  readyMessage: {
    type: 'text',
    label: 'Party Ready',
    default: '{members}\nYour party **{party}** is ready!',
    maxLength: 1000,
    multiline: true,
    placeholders: {
      Party: {
        members: { label: 'Party Members', help: 'Notifies the party. Nobody is notified without it.' },
        party: { label: 'Party Name', help: '' },
        size: { label: 'Party Size', help: '' },
      },
      Server: common('server'),
    },
    tab: 'Messages',
    section: 'Messages',
  },
} as const satisfies Fields;
