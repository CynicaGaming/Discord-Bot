// A message that an admin writes, plain or in an embed: its settings, and what is posted.
import { EmbedBuilder, type MessageCreateOptions } from 'discord.js';
import { fill, isLink } from './fill.ts';
import type { Fields } from './module.ts';
import type { Placeholders } from './placeholders.ts';

type Named<P extends string, F> = { [K in keyof F & string as `${P}${Capitalize<K>}`]: F[K] };

interface Look {
  text: string;
  title?: string;
  color?: string;
  type?: 'plain' | 'embed';
  image?: string;
  thumbnail?: string;
  footer?: string;
  placeholders?: Placeholders;
  /** For titles and footers, which can't hold a mention. */
  plain?: Placeholders;
  /** For links to pictures. */
  pictures?: Placeholders;
}

/** The settings of one message, in a tab of their own. Their keys start with `prefix`. */
export function messageFields<const P extends string>(prefix: P, tab: string, { text, title = '', color = '#f2b84b', type = 'plain', image = '', thumbnail = '', footer = '', placeholders, plain = placeholders, pictures }: Look) {
  const showIf = { field: `${prefix}Type`, is: ['embed'] };
  const fields = {
    type: {
      type: 'choice',
      label: 'Message Type',
      help: 'An embed is a box with a colored edge, a title and pictures.',
      default: type,
      options: [
        { value: 'plain', label: 'Plain Message' },
        { value: 'embed', label: 'Embed' },
      ],
      tab,
      section: tab,
    },
    title: { type: 'text', label: 'Title', help: 'The bold line at the top.', default: title, maxLength: 200, optional: true, placeholders: plain, showIf },
    text: { type: 'text', label: 'Message', help: 'What the message says.', default: text, maxLength: 1500, multiline: true, placeholders },
    color: { type: 'color', label: 'Color', help: 'The line along its left side.', default: color, showIf },
    image: { type: 'text', label: 'Image Link', help: 'A large picture at the bottom.', default: image, maxLength: 500, optional: true, placeholders: pictures, showIf },
    thumbnail: { type: 'text', label: 'Small Image Link', help: 'A small picture in the corner.', default: thumbnail, maxLength: 500, optional: true, placeholders: pictures, showIf },
    footer: { type: 'text', label: 'Footer', help: 'Small text at the very bottom.', default: footer, maxLength: 500, optional: true, placeholders: plain, showIf },
  } as const satisfies Fields;
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => [prefix + key[0].toUpperCase() + key.slice(1), field])) as Named<P, typeof fields>;
}

/** The message as those settings describe it. names: what each {name} is replaced with. */
export function buildMessage(settings: Record<string, any>, prefix: string, names: Record<string, string>): Pick<MessageCreateOptions, 'content' | 'embeds' | 'files' | 'allowedMentions'> {
  const own = (key: string) => settings[prefix + key] as string;
  const text = fill(own('Text'), names);
  if (own('Type') !== 'embed') return { content: text };
  // Titles and footers can't hold a mention, only the name.
  const plain = 'user' in names ? { ...names, user: names.username } : names;
  const link = (key: string) => {
    const url = fill(own(key), names);
    return isLink(url) ? url : null;
  };
  const embed = new EmbedBuilder().setDescription(text).setColor(Number.parseInt(own('Color').slice(1), 16)).setImage(link('Image')).setThumbnail(link('Thumbnail'));
  if (own('Title')) embed.setTitle(fill(own('Title'), plain, 256));
  if (own('Footer')) embed.setFooter({ text: fill(own('Footer'), plain) });
  return { embeds: [embed] };
}
