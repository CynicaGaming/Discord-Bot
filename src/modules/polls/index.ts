import { hasAccess } from '../../core/dashboard.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { isStaff } from '../../core/staff.ts';
import { DAY } from '../../core/time.ts';
import { endDue } from './actions.ts';
import { autocomplete, data, press, run } from './command.ts';
import { tables } from './data.ts';
import { answer } from './page.ts';
import { announcement, results } from './post.ts';
import { settings, type PollSettings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'] as const;

const module = defineModule({
  id: 'polls',
  name: 'Polls',
  description: 'Asks members to vote, with one or several choices, anonymous votes and a time limit.',
  look: {
    hue: 170,
    icon: ['M3 5h12', 'M3 12h18', 'M3 19h7'],
    sample: { embed: { title: 'What should we play on Friday?', description: '**Votes:** 20', color: 0xf2b84b, fields: [{ name: 'Minecraft', value: '▰▰▰▰▰▰▱▱▱▱ 60%' }, { name: 'Overwatch', value: '▰▰▰▰▱▱▱▱▱▱ 40%' }] }, buttons: [{ label: 'View Votes', style: 2 }] },
  },
  permissions: [...NEEDED, 'MentionEveryone'],
  tables,
  settings,
  noTest: true,
  commands: [{ data, run: (interaction, desk) => run(interaction, { ...desk, guild: interaction.guild }), autocomplete }],
  async component(interaction, desk, action, id) {
    if (interaction.inCachedGuild()) await press(desk, interaction, action, id);
  },
  async saved({ settings, enabled }, guild) {
    if (!enabled) return;
    const needsMore = settings.notify.some((id) => !guild.roles.cache.get(id)?.mentionable);
    return lacking(guild, [...NEEDED, ...(needsMore ? (['MentionEveryone'] as const) : [])]);
  },
  async tick(client, store) {
    for (const guild of client.guilds.cache.values()) {
      const { enabled, settings } = store.get(guild.id, module) as unknown as { enabled: boolean; settings: PollSettings };
      if (enabled && guild.available) endDue({ settings, store, guild });
    }
  },
  page: {
    name: 'Polls',
    mayOpen: ({ store }, member) => isStaff(store, member) || hasAccess(store, member),
    answer,
  },

  async messages({ settings, store }, member) {
    const desk = { settings, store, guild: member.guild };
    const { multiple, anonymous, hidden, allowedRoles, ignoredRoles } = settings;
    const example = { number: 0, question: 'What should we play on Friday?', description: '', choices: ['Minecraft', 'Overwatch', 'Celeste'], multiple, anonymous, hidden, allowedRoles, ignoredRoles, host_id: member.id, status: 'open' as const, ends_at: settings.length ? Date.now() + DAY : null };
    const tally = { voters: 20, counts: [11, 6, 3] };
    return [
      { label: 'Announcement', channel: settings.channel ?? '', message: announcement(desk, example, tally) },
      ...(settings.announce ? [{ label: 'Results', channel: settings.channel ?? '', message: results(desk, example, tally) }] : []),
    ];
  },
});

export default module;
