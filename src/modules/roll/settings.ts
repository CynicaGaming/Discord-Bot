import type { Fields } from '../../core/module.ts';

export const settings = {
  sides: { type: 'number', label: 'Default Sides', help: 'For /roll without anything else.', default: 6, min: 2, max: 1000, section: 'General' },
  color: { type: 'color', label: 'Dice Color', default: '', embed: true },
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can use /roll. Everyone if empty.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },
} as const satisfies Fields;
