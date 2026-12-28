import type { Guild } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { ruleSwitch } from '../../core/messages.ts';
import type { Fields, Item, Values } from '../../core/module.ts';

const option = {
  emoji: {
    type: 'text',
    label: 'Emoji',
    help: "Paste an emoji, or type the name of one of this server's own, such as :party:. Reactions need one. Buttons and menus can go without.",
    default: '',
    maxLength: 60,
    optional: true,
  },
  roles: { type: 'roles', give: true, label: 'Roles' },
  label: { type: 'text', label: 'Display Name', help: "What members see. Leave empty to use the role's name.", default: '', maxLength: 80, optional: true },
  color: {
    type: 'choice',
    label: 'Button Color',
    default: '2',
    options: [
      { value: '1', label: 'Blue' },
      { value: '2', label: 'Gray' },
      { value: '3', label: 'Green' },
      { value: '4', label: 'Red' },
    ],
    showIf: { parent: 'style', is: ['buttons'] },
  },
} as const satisfies Fields;

const NEW = { field: 'source', is: ['embed', 'plain'] };

const post = {
  enabled: ruleSwitch,
  name: { type: 'text', label: 'Name', help: 'Only shown here.', default: '', maxLength: 60, optional: true },
  source: {
    type: 'choice',
    label: 'Message Type',
    default: 'embed',
    options: [
      { value: 'embed', label: 'Embed' },
      { value: 'plain', label: 'Plain Message' },
      { value: 'existing', label: 'Existing Message' },
    ],
  },
  link: {
    type: 'text',
    label: 'Message Link',
    help: "In Discord, right-click the message and choose Copy Message Link. It gets reactions, because buttons can't be added to someone else's message.",
    default: '',
    maxLength: 200,
    showIf: { field: 'source', is: ['existing'] },
  },
  channel: { type: 'channel', label: 'Channel', showIf: NEW },
  title: { type: 'text', label: 'Title', default: 'Pick Your Roles', maxLength: 200, optional: true, showIf: { field: 'source', is: ['embed'] } },
  message: { type: 'text', label: 'Message', default: 'Choose the roles you want.', maxLength: 1500, multiline: true, optional: true, showIf: NEW },
  embedColor: { type: 'color', label: 'Color', default: '#f2b84b', showIf: { field: 'source', is: ['embed'] } },
  list: { type: 'toggle', label: 'List The Roles', help: 'Adds a line for each choice under your message, so members know what it gives.', default: true, showIf: NEW },

  style: {
    type: 'choice',
    label: 'Members Pick With',
    help: 'Menu: a button opens a private menu that shows each member the roles they already have.',
    section: 'Roles',
    default: 'reactions',
    options: [
      { value: 'reactions', label: 'Reactions' },
      { value: 'buttons', label: 'Buttons' },
      { value: 'menu', label: 'Menu' },
    ],
    showIf: NEW,
  },
  options: { type: 'list', item: 'Role', titleKey: 'roles', label: 'Choices', max: 25, fields: option },
  one: { type: 'toggle', label: 'Only One At A Time', help: 'Picking another choice takes away the one before it.', default: false },
  removable: { type: 'toggle', label: 'Members Can Remove Them', help: 'Turn this off for something like accepting your rules, where a role should stay.', default: true },

  limited: { type: 'toggle', header: true, label: 'Permissions', section: 'Permissions', default: false },
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can pick. Leave empty for everyone.', showIf: 'limited' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these can't pick, even if they also have an allowed role.", showIf: 'limited' },
} as const satisfies Fields;

export const settings = {
  posts: { type: 'list', item: 'Message', titleKey: 'name', label: 'Messages', section: 'Messages', max: 50, fields: post },
} as const satisfies Fields;

export type RoleSettings = Values<typeof settings>;
export type Post = Item<typeof post>;
export type Option = Post['options'][number];

/** Someone else's message can only hold reactions. */
export const styleOf = (post: Post) => (post.source === 'existing' ? 'reactions' : post.style);

/** What someone typed as Discord wants it, or null if this server can't use it. */
export function emojiOf(guild: Guild, typed: string): string | null {
  const custom = /^<a?:\w+:(\d+)>$/.exec(typed)?.[1];
  const name = /^:(\w+):$/.exec(typed)?.[1];
  if (custom || name) return guild.emojis.cache.find((e) => e.id === custom || e.name === name)?.toString() ?? null;
  // Copied emoji may lack the invisible mark that makes them colorful.
  return [typed, `${typed}\uFE0F`].find((e) => /^\p{RGI_Emoji}$/v.test(e)) ?? null;
}

/** The same for an emoji however it is written, so a reaction can be matched to its choice. */
export const emojiKey = (emoji: string) => /:(\d+)>$/.exec(emoji)?.[1] ?? emoji.replaceAll('\uFE0F', '');

export function parseLink(link: string) {
  const [, guildId, channelId, messageId] = /\/channels\/(\d+)\/(\d+)\/(\d+)\/?$/.exec(link.trim()) ?? [];
  return messageId ? { guildId, channelId, messageId } : null;
}

export function check({ posts }: RoleSettings, _isTaken: unknown, guild: Guild) {
  const links = new Set<string>();
  posts.forEach((post, index) => {
    const fail = (problem: string) => new FormError(`Message ${index + 1}: ${problem}`);
    if (post.source === 'existing') {
      const link = parseLink(post.link);
      if (link?.guildId !== guild.id) throw fail("That isn't a link to a message in this server.");
      if (links.has(link.messageId)) throw fail('Another entry already uses that message.');
      links.add(link.messageId);
    }
    if (!post.options.length) throw fail('Add at least one role.');
    const isReactions = styleOf(post) === 'reactions';
    if (isReactions && post.options.length > 20) throw fail('Discord allows 20 different reactions. Use buttons or a menu for more.');
    const used = new Set<string>();
    post.options.forEach(({ emoji, roles }, i) => {
      if (!roles.length) throw fail(`Role ${i + 1}: Pick a role.`);
      const found = emoji && emojiOf(guild, emoji);
      if (emoji && !found) throw fail(`Role ${i + 1}: ${emoji} isn't an emoji this server can use.`);
      if (!isReactions) return;
      if (!found) throw fail(`Role ${i + 1}: Reactions need an emoji.`);
      if (used.has(emojiKey(found))) throw fail(`Role ${i + 1}: ${emoji} is already used for another role.`);
      used.add(emojiKey(found));
    });
  });
}
