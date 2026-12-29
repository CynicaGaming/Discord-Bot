import type { Fields } from '../../core/module.ts';

export const settings = {
  channel: { type: 'channel', label: 'Starboard Channel', section: 'General' },
  emoji: { type: 'emoji', label: 'Reaction', half: true, default: '⭐' },
  needed: { type: 'number', label: 'Reactions Required', half: true, default: 3, min: 1, max: 100 },
  own: { type: 'toggle', label: 'Count Own Reactions', help: "Includes members' reactions to their own messages.", default: false },
  hidden: { type: 'toggle', label: 'Include Private Channels', help: "Posts messages from channels that some members of the Starboard Channel can't see.", default: false },

  ignoredChannels: { type: 'channels', voice: true, half: true, label: 'Ignored Channels', help: 'Includes their threads.', section: 'Ignored' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Their messages are never posted.' },
} as const satisfies Fields;
