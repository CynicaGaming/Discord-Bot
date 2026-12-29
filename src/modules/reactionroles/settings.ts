import type { Guild } from 'discord.js';
import { emojiKey, emojiOf } from '../../core/emoji.ts';
import { FormError } from '../../core/form.ts';
import { ruleSwitch } from '../../core/messages.ts';
import type { Fields, Item, Values } from '../../core/module.ts';
import type { Settings } from '../../core/store.ts';

const option = {
  // On a message it's a reaction. On a button or in a menu, Discord calls it an emoji.
  emoji: { type: 'emoji', label: 'Reaction', help: 'What members click to get the role.', default: '', relabel: { parent: 'style', is: ['buttons', 'menu'], label: 'Emoji' } },
  roles: { type: 'roles', give: true, label: 'Roles', help: 'What they get. You can pick several.' },
  label: { type: 'text', label: 'Display Name', help: "What members see. Leave empty to use the role's name.", default: '', maxLength: 80, optional: true },
  description: {
    type: 'text',
    label: 'Description',
    help: 'What the role is for. Shown next to it in the message with List Roles, and in the menu.',
    default: '',
    maxLength: 100,
    optional: true,
    showIf: [{ parent: 'list', is: [true] }, { parent: 'style', is: ['menu'] }],
  },
  color: {
    type: 'choice',
    label: 'Button Color',
    help: 'How the button looks in Discord.',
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
    help: 'A new message by the bot, or one that is already there.',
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
  channel: { type: 'channel', label: 'Channel', help: 'Where the message is posted.', showIf: NEW },
  title: { type: 'text', label: 'Title', help: 'The bold line at the top.', default: 'Pick Your Roles', maxLength: 200, optional: true, showIf: { field: 'source', is: ['embed'] } },
  message: { type: 'text', label: 'Message', help: 'What members read above the choices.', default: 'Choose the roles you want.', maxLength: 1500, multiline: true, optional: true, showIf: NEW },
  embedColor: { type: 'color', label: 'Color', help: 'The line along the left side of the message.', default: '', embed: true, showIf: { field: 'source', is: ['embed'] } },
  list: { type: 'toggle', label: 'List Roles', help: 'Adds a line for each choice under your message, with its role and description.', default: true, showIf: NEW },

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
  options: { type: 'list', item: 'Role', titleKey: 'roles', label: 'Choices', help: 'What members can pick, in this order.', max: 25, fields: option },
  multiple: { type: 'toggle', label: 'Allow Multiple Roles', help: 'When this is off, picking another choice takes away the one before it.', default: true },
  removable: { type: 'toggle', label: 'Members Can Remove Them', help: 'Turn this off for something like accepting your rules, where a role should stay.', default: true },
  reset: {
    type: 'toggle',
    label: 'Reset Reactions',
    help: "Takes back each member's reaction right after they click, so only the bot's stays. Clicking again removes the role.",
    default: false,
    // Someone else's message always gets reactions, whatever was picked above.
    showIf: [{ field: 'style', is: ['reactions'] }, { field: 'source', is: ['existing'] }],
  },
} as const satisfies Fields;

export const settings = {
  allowedRoles: { type: 'roles', half: true, label: 'Allowed Roles', help: 'Only members with one of these can pick roles. Leave empty for everyone.', tab: 'General', section: 'Permissions' },
  ignoredRoles: { type: 'roles', half: true, label: 'Ignored Roles', help: "Members with any of these can't pick roles, even if they also have an allowed role." },
  posts: { type: 'list', item: 'Message', titleKey: 'name', label: 'Messages', help: 'Each one is a message where members pick roles.', tab: 'Messages', section: 'Messages', max: 50, fields: post },
} as const satisfies Fields;

export type RoleSettings = Values<typeof settings>;
export type Post = Item<typeof post>;
export type Option = Post['options'][number];

/** Allow Multiple Roles used to be the opposite: Only One at a Time. */
export const upgrade = (saved: Settings): Settings => ({
  ...saved,
  posts: ((saved.posts ?? []) as Settings[]).map(({ one, ...post }) => (one === undefined ? post : { multiple: !one, ...post })),
});

/** What the message says, with the list of roles under it. */
export function textOf(guild: Guild, post: Post) {
  const lines = post.options.map((o) => {
    const emoji = o.emoji && emojiOf(guild, o.emoji);
    // Naming a role this way pings nobody: the bot pings only when asked to.
    const roles = o.roles.map((id) => `<@&${id}>`).join(' ');
    return [emoji, o.label && `**${o.label}**`, roles, o.description && `- ${o.description}`].filter(Boolean).join(' ');
  });
  return [post.message, post.list && lines.join('\n')].filter(Boolean).join('\n\n');
}

/** Someone else's message can only hold reactions. */
export const styleOf = (post: Post) => (post.source === 'existing' ? 'reactions' : post.style);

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
    const [length, most] = [textOf(guild, post).length, post.source === 'plain' ? 2000 : 4096];
    if (post.source !== 'existing' && length > most) throw fail(`With its list of roles, this is ${length} characters long. Discord allows ${most}, so shorten the message or the descriptions.`);
    const isReactions = styleOf(post) === 'reactions';
    if (isReactions && post.options.length > 20) throw fail('Discord allows 20 different reactions. Use buttons or a menu for more.');
    const used = new Set<string>();
    post.options.forEach(({ emoji, roles }, i) => {
      if (!roles.length) throw fail(`Role ${i + 1}: Pick a role.`);
      if (!isReactions) return;
      if (!emoji) throw fail(`Role ${i + 1}: Pick a reaction.`);
      if (used.has(emojiKey(emoji))) throw fail(`Role ${i + 1}: That reaction is already used for another role.`);
      used.add(emojiKey(emoji));
    });
  });
}
