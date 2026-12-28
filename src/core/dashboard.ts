import { PermissionFlagsBits, type GuildMember } from 'discord.js';
import { FormError } from './form.ts';
import { logField, logSettings } from './log.ts';
import { defineModule, type Values } from './module.ts';
import type { Store } from './store.ts';

const settings = {
  roles: {
    type: 'roles',
    label: 'Roles',
    section: 'Who Has Access',
    help: 'They can change every module, but not this page. Administrators always have access.',
  },
  members: { type: 'members', label: 'Members' },

  ...logSettings,
  log: { ...logField, help: 'Every change to the settings on this website is posted here. The Logs page has it either way.', section: undefined },

  colors: { type: 'toggle', header: true, label: 'Custom Colors', section: 'Custom Colors', default: false },
  // The defaults are the colors in web/style.css.
  accent: { type: 'color', label: 'Accent', default: '#f2b84b', showIf: 'colors' },
  background: { type: 'color', label: 'Background', default: '#14242c', showIf: 'colors' },
} as const;

/** The website's own settings for a server. Not a feature: it's always on, and only administrators see it. */
export const dashboard = defineModule({
  id: 'dashboard',
  name: 'Dashboard',
  description: 'Who can use this website for your server, how long logs are kept, and how it looks.',
  settings,
  check({ colors, accent, background }) {
    // Buttons and outlines in the accent color have to stand out. 3 is the usual minimum for that.
    if (colors && contrast(accent, background) < 3) throw new FormError('The accent and background colors are too similar. Pick ones that differ more.');
  },
});

/** From 1, the same, to 21, black and white. As defined by the web's accessibility guidelines. */
export function contrast(a: string, b: string) {
  const light = (hex: string) =>
    [1, 3, 5]
      .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const read = (store: Store, guildId: string) => store.get(guildId, dashboard).settings as unknown as Values<typeof settings>;

export const isAdmin = (member: GuildMember) => member.permissions.has(PermissionFlagsBits.Administrator);

export function hasAccess(store: Store, member: GuildMember) {
  if (isAdmin(member)) return true;
  const { roles, members } = read(store, member.guild.id);
  return members.includes(member.id) || roles.some((id) => member.roles.cache.has(id));
}

/** Whether anyone but administrators may get in, to skip asking Discord about members when nobody can. */
export function isShared(store: Store, guildId: string) {
  const { roles, members } = read(store, guildId);
  return roles.length + members.length > 0;
}

/** Where changes made on the website are posted. */
export const logChannel = (store: Store, guildId: string) => read(store, guildId).log;

export function theme(store: Store, guildId: string) {
  const { colors, accent, background } = read(store, guildId);
  return colors ? { accent, background } : null;
}
