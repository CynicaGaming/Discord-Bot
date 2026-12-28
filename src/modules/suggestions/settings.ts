import { messageFields } from '../../core/embed.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

export const settings = {
  channel: { type: 'channel', label: 'Suggestion Channel', help: 'The suggestion box and every suggestion are posted here. Members only need to see it, not to write in it.', tab: 'General', section: 'General' },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can make suggestions. Leave empty for everyone. Anyone who sees a suggestion can vote.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these can't make suggestions or vote." },
  staff: { type: 'roles', label: 'Staff Roles', help: 'They can approve, deny and delete suggestions. Administrators always can.' },

  threads: { type: 'toggle', label: 'Discussion Threads', help: 'Opens a thread under each suggestion, so members can talk about it.', section: 'Suggestions', default: true },
  anonymous: { type: 'toggle', label: 'Hide Who Suggested It', help: 'Staff can still see who it was, with the Manage button and in the logs.', default: false },
  tell: { type: 'toggle', label: 'Private Message On A Decision', help: 'Tells the member when their suggestion is approved, denied or completed.', default: true },
  wait: { type: 'number', label: 'Wait Between Suggestions', unit: 'minutes', default: 5, min: 0, max: 10_080 },

  ...messageFields('box', 'Message', {
    type: 'embed',
    title: 'Suggestion Box',
    text: 'Have an idea for {server}? Share it with the button below, and vote on what others came up with.',
    placeholders: { Server: common('server', 'count') },
  }),
} as const satisfies Fields;

export type SuggestionSettings = Values<typeof settings>;
