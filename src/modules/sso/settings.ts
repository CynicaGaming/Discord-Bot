import { isHome } from '../../core/address.ts';
import { FormError } from '../../core/form.ts';
import type { Fields, Item, Values } from '../../core/module.ts';

const app = {
  enabled: { type: 'toggle', entry: true, label: 'App On', default: true },
  name: { type: 'text', label: 'Name', help: 'Members see it when they log in.', default: '', maxLength: 50 },
  redirects: { type: 'text', label: 'Redirect URLs', help: 'Where the app expects people back, also called callback URL. One on each line, exactly as the app shows it.', default: '', maxLength: 2000, lines: true },

  logout: { type: 'text', optional: true, label: 'Logout URL', help: 'Lets the bot log members out of the app when they lose access. Also called back-channel logout URL. Not every app has one.', default: '', maxLength: 500 },

  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Who can log in. Every member if empty.', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: 'Overrides Allowed Roles.' },

  groups: {
    type: 'list',
    item: 'Group',
    titleKey: 'name',
    label: 'Groups',
    help: 'Sent to the app as "groups", for apps that give rights by group. Role names are never sent.',
    section: 'Groups',
    max: 50,
    fields: {
      name: { type: 'text', label: 'Group', help: 'As the app calls it.', default: '', maxLength: 100 },
      roles: { type: 'roles', label: 'Roles', help: 'Members with any of these roles are in the group.' },
    },
  },
  accounts: {
    type: 'list',
    item: 'Account',
    titleKey: 'username',
    label: 'Existing Accounts',
    help: 'Add every account that the app already has, above all administrators. Without this, a member whose Discord username is the same could get into it.',
    section: 'Existing Accounts',
    max: 200,
    fields: {
      member: { type: 'members', label: 'Member' },
      username: { type: 'text', half: true, label: 'Username in the App', default: '', maxLength: 100 },
      email: { type: 'text', half: true, optional: true, label: 'Email in the App', help: 'For apps that find accounts by email.', default: '', maxLength: 200 },
    },
  },
} as const satisfies Fields;

export const settings = {
  apps: { type: 'list', item: 'App', titleKey: 'name', label: 'Apps', section: 'Apps', max: 50, fields: app },
} as const satisfies Fields;

export type SsoSettings = Values<typeof settings>;
export type App = Item<typeof app>;

/** Names that apps often give to their first administrator. Only an entry under Existing Accounts can hand them out. */
export const RESERVED = ['admin', 'administrator', 'root', 'superuser', 'sysadmin', 'system', 'owner', 'guest', 'support'];

export const redirectsOf = ({ redirects }: Pick<App, 'redirects'>) => redirects.split('\n').map((line) => line.trim()).filter(Boolean);

/** Encrypted web addresses, or any at home, and those of apps on a phone, such as app.photos:///callback. Never javascript: and the like. */
export function isRedirect(text: string) {
  const url = URL.parse(text);
  return !!url && !text.includes('#') && !url.username && !url.password && (url.protocol === 'https:' || (url.protocol === 'http:' && isHome(url.hostname)) || /^[a-z][a-z\d+-]*(\.[a-z\d+-]+)+:$/.test(url.protocol));
}

export function check({ apps }: SsoSettings) {
  apps.forEach((one, i) => {
    const invalid = (text: string) => new FormError(`${one.name || `App ${i + 1}`}: ${text}`);
    const wrong = redirectsOf(one).find((line) => !isRedirect(line));
    if (wrong) throw invalid(`"${wrong}" isn't a valid redirect URL. It must be a complete address, such as https://photos.example.com/callback. Only addresses in your home network can start with http://.`);
    if (one.logout && (URL.parse(one.logout)?.protocol !== 'https:' || !isRedirect(one.logout))) throw invalid('The Logout URL must start with https://.');
    const [names, emails, people] = [new Set<string>(), new Set<string>(), new Set<string>()];
    for (const { member, username, email } of one.accounts) {
      if (member.length !== 1) throw invalid(`Select one member for the account ${username}.`);
      if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) throw invalid(`"${email}" isn't a valid email address.`);
      // Otherwise two people would share an account.
      if (people.has(member[0]) || names.has(username.toLowerCase()) || (email && emails.has(email.toLowerCase()))) throw invalid(`${username} is linked twice. An account belongs to one member, and a member has one account.`);
      people.add(member[0]);
      names.add(username.toLowerCase());
      if (email) emails.add(email.toLowerCase());
    }
    if (one.groups.some(({ roles }) => !roles.length)) throw invalid('Select at least one role for every group.');
  });
}
