import type { Fields, Values } from '../../core/module.ts';

export const settings = {
  stay: { type: 'number', label: 'Minimum Stay', help: 'How long members must stay before they count. 0 to count them immediately.', tab: 'General', section: 'Counting', unit: 'hours', default: 24, min: 0, max: 8760 },
  age: { type: 'number', label: 'Minimum Account Age', help: 'Members with a newer account never count. 0 for no minimum.', unit: 'days', default: 7, min: 0, max: 365 },
  ignoredRoles: { type: 'roles', label: 'Ignored Roles', help: 'Left off the leaderboard and earn no rewards.' },

  rewards: {
    type: 'list', item: 'Reward', titleKey: 'count', prefix: 'Invites: ', label: 'Role Rewards', tab: 'Rewards', section: 'Role Rewards', max: 50,
    fields: {
      count: { type: 'number', label: 'Invites', default: 5, min: 1, max: 100_000 },
      roles: { type: 'roles', give: true, label: 'Roles' },
    },
  },
  replace: { type: 'toggle', label: 'Only Keep Highest Reward', help: 'Removes the roles of lower rewards.', default: false },
  lose: { type: 'toggle', label: 'Remove Lost Rewards', help: 'Removes a reward when invited members leave and the count drops below it.', default: true },
} as const satisfies Fields;

export type InviteSettings = Values<typeof settings>;
