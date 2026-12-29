import { EmbedBuilder, PermissionFlagsBits, type GuildMember } from 'discord.js';
import { embedSettings } from './embed.ts';
import { FormError } from './form.ts';
import { logSettings } from './log.ts';
import { defineModule, type Values } from './module.ts';
import { staffSettings } from './staff.ts';
import type { Store } from './store.ts';
import { zoneSettings } from './zone.ts';

const settings = {
  ...zoneSettings,

  roles: {
    type: 'roles',
    label: 'Roles',
    section: 'Who Has Access',
    help: "They can change every module, but not this page. Anyone with Discord's Administrator permission always has access.",
  },
  members: { type: 'members', label: 'Members', help: 'People who get the same access, without a role.' },

  ...staffSettings,
  ...logSettings,
  ...embedSettings,

  colors: { type: 'toggle', header: true, label: 'Custom Colors', help: 'How this website looks for everyone who manages this server.', section: 'Custom Colors', default: false },
  // The defaults are the colors in web/style.css.
  accent: { type: 'color', label: 'Accent', help: 'For buttons, switches and highlights.', default: '#f2b84b', showIf: 'colors' },
  background: { type: 'color', label: 'Background', help: 'Everything else is mixed from this.', default: '#1b1d24', showIf: 'colors' },
} as const;

/** The website's own settings for a server. Not a feature: it's always on, and only administrators see it. */
export const dashboard = defineModule({
  id: 'dashboard',
  name: 'Dashboard',
  description: 'Who can use this website for your server, who your administrators are, your time zone, where logs go, and how embeds and this website look.',
  look: { icon: ['M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0'] },
  settings,
  check({ colors, accent, background }) {
    // Buttons and outlines in the accent color have to stand out. 3 is the usual minimum for that.
    if (colors && contrast(accent, background) < 3) throw new FormError('The accent and background colors are too similar. Pick ones that differ more.');
  },
  noTest: true,
  async messages({ settings }) {
    const embed = new EmbedBuilder().setTitle('Title').setDescription('An embed without a color of its own.').setColor(Number.parseInt(settings.embedColor.slice(1), 16));
    return [{ label: 'Default Embed Color', channel: '', message: { embeds: [embed] } }];
  },
  async saved({ settings }, guild) {
    const channel = guild.channels.cache.get(settings.log ?? '');
    if (channel?.permissionsFor(guild.roles.everyone)?.has('ViewChannel')) return `Saved, but everyone can see #${channel.name}. The log has deleted messages and punishments in it, so a channel for administrators is safer.`;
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

export function theme(store: Store, guildId: string) {
  const { colors, accent, background } = read(store, guildId);
  return colors ? { accent, background } : null;
}
