import { messageFields } from '../../core/embed.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import type { Settings } from '../../core/store.ts';

const told = {
  type: 'text',
  help: 'The reason and a link to the suggestion are added automatically.',
  maxLength: 1000,
  multiline: true,
  placeholders: {
    Suggestion: { title: { label: 'Suggestion', help: '' }, number: { label: 'Suggestion Number', help: 'Such as 12.' } },
    User: common('user', 'username'),
    Server: common('server'),
  },
} as const;

export const settings = {
  channel: { type: 'channel', label: 'Suggestion Channel', help: 'Members only need permission to view it.', tab: 'General', section: 'General' },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: "Who can submit suggestions. Everyone if empty. Voting isn't restricted.", section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Can't submit suggestions or vote." },

  threads: { type: 'toggle', label: 'Discussion Threads', section: 'Suggestions', default: true },
  anonymous: { type: 'toggle', label: 'Anonymous Suggestions', help: "Hides the member's name. Administrators can still see it with Manage and in the logs.", default: false },
  wait: { type: 'number', label: 'Suggestion Cooldown', unit: 'minutes', help: '0 for no cooldown.', default: 5, min: 0, max: 10_080 },
  maxOpen: { type: 'number', label: 'Suggestions per Person', help: 'Open at the same time. 0 for no limit.', default: 0, min: 0, max: 100 },

  ...messageFields('box', 'Message', {
    type: 'embed',
    title: 'Suggestion Box',
    text: 'Have an idea for {server}? Share it with the button below, and vote on what others came up with.',
    placeholders: { Server: common('server', 'count') },
  }),

  tellApproved: { type: 'toggle', header: true, label: 'Private Message on Approval', tab: 'Private Messages', section: 'Private Message on Approval', default: true },
  approvedMessage: { ...told, label: 'Approval Message', default: 'Good news, {user}: your suggestion "{title}" in {server} was approved.', showIf: 'tellApproved' },
  tellDenied: { type: 'toggle', header: true, label: 'Private Message on Rejection', section: 'Private Message on Rejection', default: true },
  deniedMessage: { ...told, label: 'Rejection Message', default: 'Your suggestion "{title}" in {server} was not approved this time.', showIf: 'tellDenied' },
} as const satisfies Fields;

export type SuggestionSettings = Values<typeof settings>;

/** One switch used to be for every decision. */
export const upgrade = ({ tell, ...saved }: Settings): Settings => (tell === false ? { tellApproved: false, tellDenied: false, ...saved } : saved);
