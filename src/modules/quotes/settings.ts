import { messageFields } from '../../core/embed.ts';
import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import type { Settings } from '../../core/store.ts';

const quote = { label: 'Quote', help: '' };
const number = { label: 'Quote Number', help: 'Such as 12.' };
const authorname = { label: 'Name', help: 'Name of the person quoted, without a mention.' };

export const settings = {
  channel: { type: 'channel', optional: true, label: 'Quote Channel', help: 'Posts where the quote is added if empty.', tab: 'General', section: 'General' },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can add quotes. Everyone if empty.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },

  ...messageFields('post', 'Message', {
    type: 'embed',
    text: '"{quote}"\n— {author}, {date}',
    footer: 'Quote {number} | Quoted by: {username}',
    thumbnail: '{avatar}',
    placeholders: {
      Quote: { quote, author: { label: 'Source', help: 'Person quoted. Members are mentioned, but not notified.' }, authorname, date: { label: 'Date', help: "Shown in each reader's language." }, number },
      'Quoted By': common('user', 'username'),
      Server: common('server'),
    },
    plain: { Quote: { quote, authorname, number }, 'Quoted By': common('username'), Server: common('server') },
    pictures: { Quote: { avatar: { label: 'Profile Picture', help: 'Picture of the person quoted. Not available for typed names.' } } },
  }),
} as const satisfies Fields;

/** Quotes had no date at first. Whoever kept the message as it was gets the new one. */
export const upgrade = (saved: Settings): Settings => (saved.postText === '"{quote}"\n— {author}' ? { ...saved, postText: settings.postText.default } : saved);
