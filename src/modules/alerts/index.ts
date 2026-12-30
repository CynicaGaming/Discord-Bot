import { FormError } from '../../core/form.ts';
import { defineModule, type AnyModule } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { tables } from './data.ts';
import { buildExample } from './message.ts';
import { settings, type Alert } from './settings.ts';
import { alertsFor, isReady, SITES, watch } from './watch.ts';

const module: AnyModule = defineModule({
  id: 'alerts',
  name: 'Social Alerts',
  description: 'Posts when a creator goes live on Twitch, Kick or YouTube, uploads a video, or posts on Bluesky or in an RSS feed.',
  look: {
    hue: 285,
    icon: ['M16.247 7.761a6 6 0 0 1 0 8.478', 'M19.075 4.933a10 10 0 0 1 0 14.134', 'M4.925 19.067a10 10 0 0 1 0-14.134', 'M7.753 16.239a6 6 0 0 1 0-8.478', 'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
    sample: {
      embed: { title: 'Friday Night With Friends', description: '**Luna** is now live on Twitch in Minecraft.', color: 0x9146ff },
      buttons: [{ label: 'Watch', style: 5 }],
    },
  },
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'],
  tables,
  settings,

  check(settings) {
    for (const site of SITES) {
      (settings[site.id] as Alert[]).forEach(({ account }, i) => {
        if (account && !site.read(account)) throw new FormError(`${site.name} Alert ${i + 1}: "${account}" ${site.invalid ?? `isn't a valid ${site.name} channel. Enter its name or link.`}`);
      });
    }
  },

  async saved({ settings, enabled }, guild) {
    if (!enabled) return;
    const problems: string[] = [];
    for (const site of SITES) {
      const accounts = [...new Set(alertsFor(settings, site).map(({ account }) => site.read(account)!))];
      if (!accounts.length) continue;
      if (!isReady(site)) {
        problems.push(`${site.name} alerts are unavailable until the bot's owner adds ${site.keys.join(' and ')}. See the setup guide.`);
        continue;
      }
      try {
        const found = await site.find(accounts);
        const missing = accounts.filter((account) => !found.has(account));
        if (missing.length) problems.push(`${site.name} couldn't find ${missing.join(', ')}. ${site.unfound ?? 'Check the spelling.'}`);
      } catch (error) {
        fail('alerts', `Couldn't look up accounts on ${site.name}`, error);
        problems.push(`${site.name} isn't responding, so the channels weren't verified.`);
      }
    }
    // Discord lets anyone mention a role that is set up for it.
    const needsMore = ({ notify, roles }: Alert) => (notify === 'roles' ? roles.some((id) => !guild.roles.cache.get(id)?.mentionable) : notify !== 'nobody');
    if (SITES.some((site) => alertsFor(settings, site).some(needsMore)) && !guild.members.me?.permissions.has('MentionEveryone')) {
      problems.push("The bot needs the Mention Everyone permission to notify everyone selected under Notify.");
    }
    if (problems.length) return `Saved. ${problems.join(' ')}`;
  },

  async messages({ settings, store }, member, focus = 0, tab) {
    const open = SITES.find(({ name }) => name === tab);
    const used = SITES.filter(({ id }) => settings[id].length);
    return Promise.all((open ? [open] : used.length ? used : [SITES[0]]).map(async (site) => {
      const alerts = settings[site.id] as Alert[];
      // Without any, the message can still be seen.
      const alert = alerts[focus] ?? alerts[0] ?? ({ account: '', notify: 'nobody', roles: [], videos: true } as unknown as Alert);
      const picture = member.user.displayAvatarURL({ size: 256, extension: 'png' });
      return { label: `${site.name} Alert`, channel: alert.channel ?? '', message: await buildExample({ settings, store }, site, alert, member.guild, picture) };
    }));
  },

  async tick(client, store) {
    for (const look of watch(client, store, module)) look.catch((error) => fail('alerts', "Couldn't check for posts", error));
  },
});

export default module;
