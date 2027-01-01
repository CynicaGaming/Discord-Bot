import { isLink } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import type { Fields, Item, Values } from '../../core/module.ts';

const link = (label: string) => ({ type: 'text', label, default: '', maxLength: 500, optional: true }) as const;

const embed = {
  title: { type: 'text', emoji: 'any', label: 'Title', default: '', maxLength: 250, optional: true },
  text: { type: 'text', label: 'Text', default: '', maxLength: 4000, multiline: true, optional: true, mentions: true },
  color: { type: 'color', label: 'Color', default: '', embed: true },
  url: { ...link('Title Link'), help: 'Opens when someone clicks the title.' },

  image: { ...link('Image Link'), section: 'Images' },
  thumbnail: { ...link('Thumbnail Link'), help: 'A small image in the corner.' },

  fields: {
    type: 'list', item: 'Field', titleKey: 'name', label: 'Fields', help: 'Short texts with a title of their own.', section: 'Fields', max: 25,
    fields: {
      name: { type: 'text', emoji: 'any', label: 'Title', default: '', maxLength: 250 },
      value: { type: 'text', label: 'Text', default: '', maxLength: 1000, multiline: true, mentions: true },
      inline: { type: 'toggle', label: 'Side by Side', help: 'Up to three in a row.', default: false },
    },
  },

  author: { type: 'text', emoji: 'standard', label: 'Author', help: 'Shown above the title.', default: '', maxLength: 250, optional: true, section: 'Author and Footer' },
  authorIcon: link('Author Icon Link'),
  footer: { type: 'text', emoji: 'standard', label: 'Footer', default: '', maxLength: 2000, optional: true },
  footerIcon: link('Footer Icon Link'),
} as const satisfies Fields;

const post = {
  enabled: { type: 'toggle', entry: true, label: 'Posted', default: true },
  name: { type: 'text', label: 'Name', help: 'Only visible here.', default: '', maxLength: 60, optional: true, section: 'General' },
  channel: { type: 'channel', label: 'Channel' },
  sender: {
    type: 'choice', label: 'Post As', help: 'The name and picture on the message, which stay when someone else edits it.', default: 'bot',
    options: [{ value: 'bot', label: 'Bot' }, { value: 'member', label: 'Administrator Who Posts It' }],
  },
  notify: {
    type: 'choice', label: 'Notify', help: 'When the message is first posted. Changes notify nobody.', default: 'nobody',
    options: [{ value: 'nobody', label: 'Nobody' }, { value: 'roles', label: 'Roles' }, { value: 'here', label: 'Online Members' }, { value: 'everyone', label: 'Everyone' }],
  },
  roles: { type: 'roles', label: 'Roles', showIf: { field: 'notify', is: ['roles'] } },
  text: { type: 'text', label: 'Message', help: 'Shown above the embeds.', default: '', maxLength: 1500, multiline: true, optional: true, mentions: true, section: 'Message' },
  embeds: { type: 'list', item: 'Embed', titleKey: 'title', label: 'Embeds', section: 'Embeds', max: 10, fields: embed },
  links: {
    type: 'list', item: 'Button', titleKey: 'label', label: 'Link Buttons', section: 'Link Buttons', max: 25,
    fields: { label: { type: 'text', emoji: 'standard', label: 'Text', default: '', maxLength: 80 }, url: { type: 'text', label: 'Link', default: '', maxLength: 500 } },
  },
} as const satisfies Fields;

export const settings = {
  posts: { type: 'list', item: 'Message', titleKey: 'name', label: 'Messages', help: 'Removing a message or switching it off also deletes it in Discord.', section: 'Messages', max: 50, fields: post },
} as const satisfies Fields;
export type Post = Item<typeof post>;

const PICTURES = { url: 'Title Link', image: 'Image Link', thumbnail: 'Thumbnail Link', authorIcon: 'Author Icon Link', footerIcon: 'Footer Icon Link' } as const;

export function check({ posts }: Values<typeof settings>) {
  posts.forEach((p, index) => {
    const wrong = (problem: string) => new FormError(`Message ${index + 1}: ${problem}`);
    p.embeds.forEach((e, i) => {
      for (const [key, label] of Object.entries(PICTURES)) if (e[key as keyof typeof PICTURES] && !isLink(e[key as keyof typeof PICTURES])) throw wrong(`Embed ${i + 1}: ${label} must start with https://.`);
      if (!e.title && !e.text && !e.image && !e.thumbnail && !e.fields.length && !e.author && !e.footer) throw wrong(`Embed ${i + 1} is empty.`);
      if (e.url && !e.title) throw wrong(`Embed ${i + 1}: Title Link needs a title.`);
      if (e.authorIcon && !e.author) throw wrong(`Embed ${i + 1}: Author Icon Link needs an author.`);
      if (e.footerIcon && !e.footer) throw wrong(`Embed ${i + 1}: Footer Icon Link needs a footer.`);
    });
    p.links.forEach((l, i) => {
      if (!isLink(l.url)) throw wrong(`Button ${i + 1}: Link must start with https://.`);
    });
    if (!p.text && !p.embeds.length) throw wrong('Enter a message, or add an embed.');
    const size = p.embeds.reduce((sum, e) => sum + [e.title, e.text, e.author, e.footer, ...e.fields.flatMap((f) => [f.name, f.value])].join('').length, 0);
    if (size > 6000) throw wrong(`The embeds have ${size.toLocaleString('en-US')} characters, and Discord allows 6,000 in one message.`);
  });
}
