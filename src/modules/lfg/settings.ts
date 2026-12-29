import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

export const settings = {
  channel: { type: 'channel', optional: true, label: 'Party Channel', help: 'Parties are posted here. Leave empty to post them where /lfg is used.', tab: 'General', section: 'General' },
  hours: { type: 'number', label: 'Close After', help: "A party that hasn't filled up by then is deleted.", unit: 'hours', default: 24, min: 1, max: 720 },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can start and join parties. Leave empty for everyone.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these can't start or join parties, even if they also have an allowed role." },

  readyMessage: {
    type: 'text',
    label: 'Party Ready',
    help: 'Posted when the last place is taken.',
    default: '{members}\nYour party **{party}** is ready!',
    maxLength: 1000,
    multiline: true,
    placeholders: {
      Party: {
        members: { label: 'Party Members', help: 'Mentions everyone in the party. Without it, nobody is notified.' },
        party: { label: 'Party Name', help: 'What was written after /lfg.' },
        size: { label: 'Party Size', help: 'How many are in the party.' },
      },
      Server: common('server'),
    },
    tab: 'Messages',
    section: 'Messages',
  },
} as const satisfies Fields;
