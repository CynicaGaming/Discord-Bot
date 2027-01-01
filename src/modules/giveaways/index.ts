import { hasAccess } from '../../core/dashboard.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { isStaff } from '../../core/staff.ts';
import { DAY } from '../../core/time.ts';
import { endDue } from './actions.ts';
import { autocomplete, data, press, run } from './command.ts';
import { tables } from './data.ts';
import { answer } from './page.ts';
import { announcement, congratulations, privately, requirements } from './post.ts';
import { settings, type GiveawaySettings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'] as const;

const module = defineModule({
  id: 'giveaways',
  name: 'Giveaways',
  description: 'Members join with a button, and winners are picked at random.',
  look: {
    hue: 315,
    icon: ['M12 7v14', 'M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8', 'M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5', 'M3 7h18a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z'],
    sample: { embed: { title: 'Gaming Headset', description: '**Winners:** 1\n**Entries:** 128', color: 0xf2b84b }, buttons: [{ label: 'Join', style: 3 }, { label: 'Pick Winner', style: 2 }] },
  },
  permissions: [...NEEDED, 'MentionEveryone'],
  tables,
  settings,
  noTest: true,
  commands: [{ data, run: (interaction, desk) => run(interaction, { ...desk, guild: interaction.guild }), autocomplete }],
  async component(interaction, desk, action, id) {
    if (interaction.inCachedGuild()) await press(desk, interaction, action, id);
  },
  async saved({ settings, store, enabled }, guild) {
    if (!enabled) return;
    const known = store.facts(guild.members.me!);
    const unmet = requirements(settings).find(({ key }) => !(key in known));
    if (unmet) return `Saved, but nobody can join until ${unmet.module} is installed: a requirement needs it.`;
    const needsMore = settings.notify.some((id) => !guild.roles.cache.get(id)?.mentionable);
    return lacking(guild, [...NEEDED, ...(needsMore ? (['MentionEveryone'] as const) : [])]);
  },
  async tick(client, store) {
    for (const guild of client.guilds.cache.values()) {
      const { enabled, settings } = store.get(guild.id, module) as unknown as { enabled: boolean; settings: GiveawaySettings };
      if (enabled && guild.available) endDue({ settings, store, guild });
    }
  },
  page: {
    name: 'Giveaways',
    mayOpen: ({ store }, member) => isStaff(store, member) || hasAccess(store, member),
    answer,
  },

  async messages({ settings, store }, member) {
    const desk = { settings, store, guild: member.guild };
    const example = { number: 0, prize: 'Gaming Headset', description: 'Thank you for 1,000 members!', image: '', winners: 1, host_id: member.id, status: 'open' as const, ends_at: Date.now() + 3 * DAY };
    return [
      { label: 'Announcement', channel: settings.channel ?? '', message: announcement(desk, example, 128) },
      { label: 'Winners', channel: settings.channel ?? '', message: congratulations(desk, example.prize, 128, [member.id]) },
      ...(settings.tell ? [{ label: 'Private Message', channel: null, message: privately(desk, example.prize, member, '') }] : []),
    ];
  },
});

export default module;
