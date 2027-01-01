import { isLink } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import type { Fields, Item, Values } from '../../core/module.ts';
import type { Settings } from '../../core/store.ts';

const picture = (label: string) => ({ type: 'text', label, help: 'A link to the image.', default: '', maxLength: 500, optional: true, extra: true }) as const;

const embed = {
  title: { type: 'text', emoji: 'any', label: 'Title', default: '', maxLength: 250, optional: true },
  text: { type: 'text', label: 'Text', default: '', maxLength: 4000, multiline: true, optional: true, mentions: true },
  color: { type: 'color', label: 'Color', default: '', embed: true },
  url: { type: 'text', label: 'Title Link', default: '', maxLength: 500, optional: true, extra: true, showIf: 'title' },
  image: picture('Image'),
  thumbnail: picture('Thumbnail'),
  author: { type: 'text', emoji: 'standard', label: 'Author', default: '', maxLength: 250, optional: true, extra: true },
  authorIcon: { ...picture('Author Icon'), showIf: 'author' },
  footer: { type: 'text', emoji: 'standard', label: 'Footer', default: '', maxLength: 2000, optional: true, extra: true },
  footerIcon: { ...picture('Footer Icon'), showIf: 'footer' },
  fields: {
    type: 'list', open: true, extra: true, item: 'Field', titleKey: 'name', label: 'Fields', max: 25,
    fields: {
      name: { type: 'text', emoji: 'any', label: 'Title', default: '', maxLength: 250 },
      value: { type: 'text', lines: true, emoji: 'any', label: 'Text', default: '', maxLength: 1000 },
      inline: { type: 'toggle', label: 'Side by Side', default: false },
    },
  },
} as const satisfies Fields;

const button = {
  label: { type: 'text', emoji: 'standard', label: 'Text', default: '', maxLength: 80 },
  emoji: { type: 'emoji', label: 'Emoji', default: '', extra: true },
  kind: {
    type: 'choice', label: 'When Clicked', help: 'Discord only allows colors on buttons that reply.', default: 'link',
    options: [{ value: 'link', label: 'Open a Link' }, { value: 'reply', label: 'Reply Privately' }],
  },
  url: { type: 'text', label: 'Link', default: '', maxLength: 500, showIf: { field: 'kind', is: ['link'] } },
  reply: { type: 'text', label: 'Reply', help: 'Only visible to the member who clicked.', default: '', maxLength: 2000, multiline: true, mentions: true, showIf: { field: 'kind', is: ['reply'] } },
  color: {
    type: 'choice', label: 'Button Color', default: '1', showIf: { field: 'kind', is: ['reply'] },
    options: [{ value: '1', label: 'Blue' }, { value: '2', label: 'Gray' }, { value: '3', label: 'Green' }, { value: '4', label: 'Red' }],
  },
} as const satisfies Fields;

const post = {
  enabled: { type: 'toggle', entry: true, label: 'Posted', default: true },
  name: { type: 'text', half: true, label: 'Name', help: 'Only visible here.', default: '', maxLength: 60, optional: true },
  channel: { type: 'channel', half: true, label: 'Channel' },
  text: { type: 'text', label: 'Text Above', default: '', maxLength: 1500, multiline: true, optional: true, mentions: true, extra: true },
  embeds: { type: 'list', open: true, first: true, item: 'Embed', titleKey: 'title', label: 'Embeds', max: 10, fields: embed },
  links: { type: 'list', open: true, item: 'Button', titleKey: 'label', label: 'Buttons', max: 25, fields: button },
  asMember: { type: 'toggle', label: 'Post as Yourself', help: "Uses your name and picture instead of the bot's.", default: false, section: 'Posting' },
  notify: {
    type: 'choice', label: 'Notify', help: 'When the message is first posted.', default: 'nobody',
    options: [{ value: 'nobody', label: 'Nobody' }, { value: 'roles', label: 'Roles' }, { value: 'here', label: 'Online Members' }, { value: 'everyone', label: 'Everyone' }],
  },
  roles: { type: 'roles', label: 'Roles', showIf: { field: 'notify', is: ['roles'] } },
} as const satisfies Fields;

export const settings = {
  posts: { type: 'list', item: 'Message', titleKey: 'name', label: 'Messages', help: 'Removing a message or switching it off also deletes it in Discord.', section: 'Messages', max: 50, fields: post },
} as const satisfies Fields;
export type Post = Item<typeof post>;

/** Who posts it was a choice of two at first. */
export const upgrade = ({ posts, ...rest }: Settings): Settings => ({
  ...rest, ...(Array.isArray(posts) && { posts: (posts as Settings[]).map(({ sender, ...p }) => ({ ...p, ...(sender === 'member' && { asMember: true }) })) }),
});

/** One that was added but not filled in is left out. */
export const isEmpty = (e: Post['embeds'][number]) => !e.title && !e.text && !e.image && !e.thumbnail && !e.fields.length && !e.author && !e.footer;

/** Whether it should be in Discord. */
export const isPosted = (p: Post) => p.enabled && (!!p.text || !p.embeds.every(isEmpty));

const PICTURES = { url: 'Title Link', image: 'Image', thumbnail: 'Thumbnail', authorIcon: 'Author Icon', footerIcon: 'Footer Icon' } as const;

export function check({ posts }: Values<typeof settings>) {
  posts.forEach((p, index) => {
    const wrong = (problem: string) => new FormError(`Message ${index + 1}: ${problem}`);
    p.embeds.forEach((e, i) => {
      for (const [key, label] of Object.entries(PICTURES)) if (e[key as keyof typeof PICTURES] && !isLink(e[key as keyof typeof PICTURES])) throw wrong(`Embed ${i + 1}: ${label} must start with https://.`);
    });
    p.links.forEach((l, i) => {
      if (l.kind === 'link' && !isLink(l.url)) throw wrong(`Button ${i + 1}: Link must start with https://.`);
    });
    const size = p.embeds.reduce((sum, e) => sum + [e.title, e.text, e.author, e.footer, ...e.fields.flatMap((f) => [f.name, f.value])].join('').length, 0);
    if (size > 6000) throw wrong(`The embeds have ${size.toLocaleString('en-US')} characters, and Discord allows 6,000 in one message.`);
  });
}
