import { messageFields } from '../../core/embed.ts';
import type { Fields } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import type { Settings } from '../../core/store.ts';

const quote = { label: 'Quote', help: 'What was said.' };
const number = { label: 'Quote Number', help: 'The number to find it by, such as 12.' };
const authorname = { label: 'Name', help: 'The name of whoever said it, without a link.' };

export const settings = {
  channel: { type: 'channel', optional: true, label: 'Quote Channel', help: 'New quotes are posted here. Leave empty to post them where they are added.', tab: 'General', section: 'General' },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can add quotes. Leave empty for everyone.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these can't add quotes, even if they also have an allowed role." },

  ...messageFields('post', 'Message', {
    type: 'embed',
    text: '"{quote}"\n— {author}, {date}',
    footer: 'Quote {number} | Quoted by: {username}',
    thumbnail: '{avatar}',
    placeholders: {
      Quote: { quote, author: { label: 'Said By', help: 'Whoever said it. Members are linked to their profile, and not notified.' }, authorname, date: { label: 'Date', help: "When it was said, in each reader's own language." }, number },
      'Quoted By': common('user', 'username'),
      Server: common('server'),
    },
    plain: { Quote: { quote, authorname, number }, 'Quoted By': common('username'), Server: common('server') },
    pictures: { Quote: { avatar: { label: 'Profile Picture', help: 'The picture of whoever said it. Typed names have none.' } } },
  }),
} as const satisfies Fields;

/** Quotes had no date at first. Whoever kept the message as it was gets the new one. */
export const upgrade = (saved: Settings): Settings => (saved.postText === '"{quote}"\n— {author}' ? { ...saved, postText: settings.postText.default } : saved);
