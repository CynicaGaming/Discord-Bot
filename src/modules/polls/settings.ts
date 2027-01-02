import { messageFields } from '../../core/embed.ts';
import { units } from '../../core/messages.ts';
import type { Fields, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const about = { question: { label: 'Question', help: '' }, votes: { label: 'Number of Votes', help: '' } };
const description = { label: 'Description', help: '' };
const Server = common('server');

/** What every new poll starts with, and what can be changed for each. */
const rules = {
  length: { type: 'number', label: 'Ends After', help: '0 to keep it open until an administrator ends it.', default: 1, min: 0, max: 525_600 },
  unit: { type: 'choice', partOf: 'length', label: 'Unit', default: 'days', options: units.slice(1) },
  multiple: { type: 'toggle', label: 'Multiple Choices', help: 'Members can select more than one choice.', default: false },
  anonymous: { type: 'toggle', label: 'Anonymous Votes', help: 'Nobody can see who voted for what, including administrators.', default: false },
  hidden: { type: 'toggle', label: 'Hide Results Until It Ends', help: 'Administrators can still see them on the website.', default: false },
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can vote. Everyone if empty.' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },
} as const satisfies Fields;

export const settings = {
  channel: { type: 'channel', optional: true, label: 'Poll Channel', help: 'Posts where the command is used if empty.', tab: 'General', section: 'General' },
  notify: { type: 'roles', label: 'Notify These Roles', help: 'When a poll starts.' },
  announce: { type: 'toggle', label: 'Announce Results', help: 'Replies to the poll when it ends.', default: true },

  ...rules,
  length: { ...rules.length, section: 'Defaults for New Polls' },

  ...messageFields('post', 'Announcement', {
    type: 'embed',
    title: '{question}',
    text: '{description}\n\n**Ends:** {ends}\n**Votes:** {votes}',
    placeholders: { Poll: { ...about, description, ends: { label: 'End Time', help: '' }, host: { label: 'Host', help: 'Who started it.' } }, Server },
    // Titles and footers can't hold a mention or a time.
    plain: { Poll: { ...about, description }, Server },
  }),
  ...messageFields('result', 'Results', {
    text: '**{question}** has ended.\n{result}',
    placeholders: { Poll: { ...about, result: { label: 'Result', help: 'Such as the choice with the most votes.' } }, Server },
  }),
} as const satisfies Fields;
export type PollSettings = Values<typeof settings>;

export const LIMIT = { fewest: 2, most: 20, letters: 100 };
/** What a new poll needs. The website draws its form from this, and the command fills in the same. */
export const newFields = {
  question: { type: 'text', emoji: 'any', label: 'Question', default: '', maxLength: 200 },
  description: { type: 'text', label: 'Description', default: '', maxLength: 1000, multiline: true, optional: true },
  choices: { type: 'text', lines: true, emoji: 'any', label: 'Choices, One per Line', help: `Up to ${LIMIT.most}. Each can start with an emoji.`, default: '', maxLength: LIMIT.most * (LIMIT.letters + 1) },
  ...rules,
  channel: { type: 'channel', optional: true, label: 'Channel' },
} as const satisfies Fields;
export type NewPoll = Values<typeof newFields>;

/** The defaults, for a new poll. */
export const rulesOf = (settings: PollSettings) => Object.fromEntries(Object.keys(rules).map((key) => [key, settings[key as keyof typeof rules]])) as Pick<PollSettings, keyof typeof rules>;
