import { GatewayIntentBits, type PermissionsString } from 'discord.js';
import { hasAccess } from '../../core/dashboard.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { isStaff } from '../../core/staff.ts';
import { DAY, HOUR } from '../../core/time.ts';
import { forget, lookAfter } from './actions.ts';
import { autocomplete, data, press, run } from './command.ts';
import { tables, type Event } from './data.ts';
import { answer } from './page.ts';
import { announcement, calling, lineupOf, reminder } from './post.ts';
import { settings, type EventSettings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'] as const;
const FOR_NATIVE: PermissionsString[] = ['CreateEvents', 'ManageEvents'];

/** Servers whose events are being looked after right now. */
const busy = new Set<string>();

const module = defineModule({
  id: 'events',
  name: 'Events',
  description: 'Plan events that members sign up for, with reminders, waitlists and repeating dates.',
  look: {
    hue: 23,
    icon: ['M8 2v4', 'M16 2v4', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M3 10h18', 'm9 16 2 2 4-4'],
    sample: { embed: { title: 'Game Night', description: 'Bring your friends!', color: 0xf2b84b, fields: [{ name: 'Time', value: 'Friday at 8:00 PM' }, { name: 'Going (2/10)', value: '<@0> <@1>' }] }, buttons: [{ label: 'Going', style: 3 }, { label: 'Maybe', style: 2 }, { label: "Can't Go", style: 2 }] },
  },
  intents: [GatewayIntentBits.GuildMembers],
  permissions: [...NEEDED, 'MentionEveryone', ...FOR_NATIVE],
  tables,
  settings,
  noTest: true,
  commands: [{ data, run: (interaction, desk) => run(interaction, { ...desk, guild: interaction.guild }), autocomplete }],
  async component(interaction, desk, action, id) {
    if (interaction.inCachedGuild()) await press(desk, interaction, action, id);
  },
  events: { guildMemberRemove: async (desk, member) => forget({ ...desk, guild: member.guild }, member.id) },
  async saved({ settings, enabled }, guild) {
    if (!enabled) return;
    const needsMore = settings.notify.some((id) => !guild.roles.cache.get(id)?.mentionable);
    return lacking(guild, [...NEEDED, ...(needsMore ? (['MentionEveryone'] as const) : []), ...(settings.native ? FOR_NATIVE : [])]);
  },
  async tick(client, store) {
    for (const guild of client.guilds.cache.values()) {
      const { enabled, settings } = store.get(guild.id, module) as unknown as { enabled: boolean; settings: EventSettings };
      if (!enabled || !guild.available || busy.has(guild.id)) continue;
      busy.add(guild.id);
      // Not awaited: one server's reminders must not hold up the others.
      void lookAfter({ settings, store, guild }).finally(() => busy.delete(guild.id));
    }
  },
  page: {
    name: 'Events',
    mayOpen: ({ store }, member) => isStaff(store, member) || hasAccess(store, member),
    answer,
  },

  async messages({ settings, store }, member) {
    const desk = { settings, store, guild: member.guild };
    const starts_at = Math.ceil(Date.now() / HOUR) * HOUR + DAY;
    const e: Event = {
      guild_id: member.guild.id, number: 0, name: 'Game Night', description: 'Bring your friends!', location: 'General Voice', image: '', positions: [], starts_at, length: 2, unit: 'hours', ends_at: starts_at + 2 * HOUR,
      repeats: 'weekly', month_day: 1, limited: 10, host_id: member.id, channel_id: '', message_id: null, native_id: null, reminded: 0, status: 'open',
    };
    return [
      { label: 'Announcement', channel: settings.channel ?? '', message: announcement(desk, e, lineupOf(e, [{ user_id: member.id, answer: 'yes', position: '' }])) },
      ...(settings.remind ? [{ label: 'Reminder', channel: settings.channel ?? '', message: calling([member.id], reminder(desk, e))[0] }] : []),
    ];
  },
});

export default module;
