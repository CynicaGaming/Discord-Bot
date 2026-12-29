import { messageFields } from '../../core/embed.ts';
import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const Server = common('server', 'count');

export const settings = {
  logOnly: { type: 'toggle', label: 'Log Only', help: 'Reports raids and administrator actions without acting on them.', tab: 'General', section: 'General', default: true },
  notify: { type: 'toggle', label: 'Notify Administrators', help: 'Mentions the Administrator Roles in the Log Channel.', default: true },
  trustedMembers: { type: 'members', half: true, label: 'Trusted Members', help: 'Exempt from Administrator Protection. Add bots that manage channels or bans.', section: 'Trusted' },
  trustedRoles: { type: 'roles', half: true, label: 'Trusted Roles', help: 'Exempt from Administrator Protection, even if an account is hacked.' },

  raid: { type: 'toggle', header: true, label: 'Raid Protection', tab: 'Raid Protection', section: 'Raid Protection', default: true },
  joins: { type: 'number', half: true, label: 'Joins', default: 10, min: 3, max: 200, showIf: 'raid' },
  joinSeconds: { type: 'number', half: true, label: 'Within', unit: 'seconds', default: 30, min: 5, max: 600, showIf: 'raid' },
  pause: { type: 'toggle', label: 'Pause Invites', default: true, showIf: 'raid' },
  punish: {
    type: 'choice',
    label: 'Punishment',
    help: 'Applies to everyone who joins during the raid.',
    default: 'timeout',
    options: [
      { value: 'none', label: 'None' },
      { value: 'timeout', label: 'Time Out' },
      { value: 'kick', label: 'Kick' },
      { value: 'ban', label: 'Ban' },
    ],
    showIf: 'raid',
  },
  minutes: { type: 'number', label: 'Time Out For', unit: 'minutes', default: 60, min: 1, max: 40_320, showIf: { field: 'punish', is: ['timeout'] } },
  calm: { type: 'number', label: 'End Lockdown After', help: 'Time without new joins.', unit: 'minutes', default: 10, min: 1, max: 720, showIf: 'raid' },

  guard: { type: 'toggle', header: true, label: 'Administrator Protection', help: 'Removes the roles of anyone who exceeds a limit. Bots are kicked.', tab: 'Administrator Protection', section: 'Administrator Protection', default: true },
  deletions: { type: 'number', half: true, label: 'Channels and Roles Deleted', default: 3, min: 1, max: 100, showIf: 'guard' },
  creations: { type: 'number', half: true, label: 'Channels and Roles Created', default: 10, min: 1, max: 100, showIf: 'guard' },
  removals: { type: 'number', half: true, label: 'Members Kicked or Banned', default: 5, min: 1, max: 100, showIf: 'guard' },
  grants: { type: 'number', half: true, label: 'Moderator Powers Granted', default: 3, min: 1, max: 100, showIf: 'guard' },
  staffSeconds: { type: 'number', half: true, label: 'Within', unit: 'seconds', default: 60, min: 5, max: 3600, showIf: 'guard' },
  bots: { type: 'toggle', label: 'Remove Unapproved Bots', help: 'Kicks bots that are not added by the server owner or someone trusted.', default: false, showIf: 'guard' },

  verify: { type: 'toggle', header: true, label: 'Verification', tab: 'Verification', section: 'Verification', default: false },
  channel: { type: 'channel', label: 'Verification Channel', showIf: 'verify' },
  verifiedRoles: { type: 'roles', give: true, label: 'Verified Roles', help: 'Given to verified members. Hide other channels from @everyone and show them to these roles.', showIf: 'verify' },
  picture: { type: 'toggle', label: 'Picture Code', help: 'Members type a code shown in a picture.', default: false, showIf: 'verify' },

  ...messageFields('panel', 'Verification Message', { title: 'Verification', text: 'Select **Verify** to access {server}.', type: 'embed', placeholders: { Server } }),
} as const satisfies Fields;
