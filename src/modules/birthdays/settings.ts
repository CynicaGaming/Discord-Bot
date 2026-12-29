import { messageFields } from '../../core/embed.ts';
import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const Server = common('server');
const date = { label: 'Birthday', help: 'Such as January 5.' };
const hours = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}` }));

export const settings = {
  channel: { type: 'channel', label: 'Birthday Channel', tab: 'General', section: 'General' },
  hour: { type: 'choice', label: 'Post Time', help: "Uses the server's Time Zone in Settings.", default: '9', options: hours },
  roles: { type: 'roles', give: true, label: 'Birthday Roles', help: 'Given for 24 hours.' },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can add a birthday. Everyone if empty.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },

  ...messageFields('message', 'Message', {
    text: 'Happy birthday, {user}!',
    thumbnail: '{avatar}',
    placeholders: { User: { user: { label: 'Mention', help: 'Notifies the member.' }, ...common('username'), date }, Server },
    plain: { User: { ...common('username'), date }, Server },
    pictures: { User: common('avatar') },
  }),
} as const satisfies Fields;
