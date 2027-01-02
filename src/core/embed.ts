// A message that an admin writes, plain or in an embed: its settings, and what is posted.
import { EmbedBuilder, type MessageCreateOptions } from 'discord.js';
import { fill, isLink } from './fill.ts';
import type { Fields } from './module.ts';
import type { Placeholders } from './placeholders.ts';
import type { AnyModule } from './module.ts';
import type { Store } from './store.ts';

type Named<P extends string, F> = { [K in keyof F & string as `${P}${Capitalize<K>}`]: F[K] };

/** Part of the dashboard's settings. */
export const embedSettings = {
  embedColor: { type: 'color', label: 'Default Embed Color', help: 'Used by every embed without its own color.', section: 'Embeds', default: '#f2b84b' },
} as const satisfies Fields;
const keeper = { id: 'dashboard', settings: embedSettings } as unknown as AnyModule;

/** The default, as the website writes it. */
export const defaultColor = (store: Store, guildId: string) => store.get(guildId, keeper).settings.embedColor as string;
/** For an embed: the color that was picked for it, or else the server's default. */
export const colorOf = (store: Store, guildId: string, own = '') => Number.parseInt((own || defaultColor(store, guildId)).slice(1), 16);

/** What the bot says by itself, in the server's color. A mention in it notifies nobody: that also needs one in `content`. from: the server, so that whoever gets a private message knows where it is from. */
export function notice(store: Store, guildId: string, text: string, { title, from }: { title?: string; from?: { name: string } } = {}) {
  const embed = new EmbedBuilder().setColor(colorOf(store, guildId)).setDescription(text);
  if (title) embed.setTitle(title);
  if (from) embed.setFooter({ text: `Sent from ${from.name}` });
  return { content: '', embeds: [embed] };
}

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
export function messageFields<const P extends string>(prefix: P, tab: string, { text, title = '', color = '', type = 'plain', image = '', thumbnail = '', footer = '', placeholders, plain = placeholders, pictures }: Look) {
  const showIf = { field: `${prefix}Type`, is: ['embed'] };
  const fields = {
    type: {
      type: 'choice',
      label: 'Message Type',
      default: type,
      options: [
        { value: 'plain', label: 'Plain Message' },
        { value: 'embed', label: 'Embed' },
      ],
      tab,
      section: tab,
    },
    title: { type: 'text', label: 'Title', emoji: 'any', default: title, maxLength: 200, optional: true, placeholders: plain, showIf },
    text: { type: 'text', label: 'Message', default: text, maxLength: 1500, multiline: true, placeholders },
    color: { type: 'color', label: 'Color', default: color, embed: true, showIf },
    image: { type: 'text', label: 'Image Link', default: image, maxLength: 500, optional: true, placeholders: pictures, showIf },
    thumbnail: { type: 'text', label: 'Thumbnail Link', default: thumbnail, maxLength: 500, optional: true, placeholders: pictures, showIf },
    footer: { type: 'text', label: 'Footer', emoji: 'standard', default: footer, maxLength: 500, optional: true, placeholders: plain, showIf },
  } as const satisfies Fields;
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => [prefix + key[0].toUpperCase() + key.slice(1), field])) as Named<P, typeof fields>;
}

/** The message as those settings describe it. names: what each {name} is replaced with. */
export function buildMessage({ store, settings }: { store: Store; settings: Record<string, any> }, guildId: string, prefix: string, names: Record<string, string>): Pick<MessageCreateOptions, 'content' | 'embeds' | 'files' | 'allowedMentions'> {
  const own = (key: string) => settings[prefix + key] as string;
  const text = fill(own('Text'), names);
  if (own('Type') !== 'embed') return { content: text };
  // Titles and footers can't hold a mention, only the name.
  const plain = 'user' in names ? { ...names, user: names.username } : names;
  const link = (key: string) => {
    const url = fill(own(key), names);
    return isLink(url) ? url : null;
  };
  // Discord refuses empty texts, which is what a placeholder without a value leaves behind.
  const line = (key: string, max?: number) => fill(own(key) ?? '', plain, max).trim();
  const [title, footer] = [line('Title', 256), line('Footer')];
  const embed = new EmbedBuilder().setDescription(text.trim() ? text : null).setColor(colorOf(store, guildId, own('Color'))).setImage(link('Image')).setThumbnail(link('Thumbnail'));
  if (title) embed.setTitle(title);
  if (footer) embed.setFooter({ text: footer });
  return { embeds: [embed] };
}

/** The buttons or menus under a message, for the website to draw. */
export function describeButtons(message: Pick<MessageCreateOptions, 'components'>) {
  const emoji = (c: any) => (c.emoji?.id ? `<:${c.emoji.name}:${c.emoji.id}>` : (c.emoji?.name ?? null));
  return (message.components ?? []).flatMap((row) => {
    const { components = [] } = ('toJSON' in row ? row.toJSON() : row) as { components?: any[] };
    return components.map((c) => ({
      label: c.label ?? c.placeholder,
      emoji: emoji(c),
      style: c.style ?? 0,
      options: c.options?.map((o: any) => ({ label: o.label, emoji: emoji(o) ?? undefined, description: o.description })),
    }));
  });
}
