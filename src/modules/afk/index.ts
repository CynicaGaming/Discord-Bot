import { GatewayIntentBits, SlashCommandBuilder, type GuildMember } from 'discord.js';
import { fill } from '../../core/fill.ts';
import { denied, FormError } from '../../core/form.ts';
import { erase, lacking } from '../../core/messages.ts';
import { defineModule, type Context } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { isAllowed } from '../../core/roles.ts';
import { away, tables, type Away } from './data.ts';
import { settings } from './settings.ts';

type Desk = Context<typeof settings>;

const NEEDED = ['ViewChannel', 'SendMessages', 'ReadMessageHistory'] as const;
/** How long the welcome back stays. */
const SHOWN = 10_000;
const BACK = (id: string) => `Welcome back, <@${id}>. You are no longer AFK.`;

const UNITS = [['Day', 86_400_000], ['Hour', 3_600_000], ['Minute', 60_000]] as const;
/** Such as 5 Minutes Ago. */
export function ago(ms: number) {
  const [unit, length] = UNITS.find(([, length]) => ms >= length) ?? [];
  if (!unit) return 'Just Now';
  const n = Math.floor(ms / length!);
  return `${n} ${unit}${n === 1 ? '' : 's'} Ago`;
}

const notice = ({ settings }: Desk, member: GuildMember, { reason, since }: Away, now: number) =>
  fill(reason ? settings.reasonMessage : settings.message, { user: `<@${member.id}>`, username: member.displayName, server: member.guild.name, reason, time: ago(now - since) });

export default defineModule({
  id: 'afk',
  name: 'AFK Status',
  description: 'Notifies members when someone they mention is away.',
  look: {
    hue: 335,
    icon: ['M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401'],
    sample: { content: '<@0> is AFK: Walking the dog (5 Minutes Ago)' },
  },
  intents: [GatewayIntentBits.GuildMessages],
  permissions: [...NEEDED],
  tables,
  settings,
  noTest: true,

  commands: [
    {
      data: new SlashCommandBuilder()
        .setName('afk')
        .setDescription('Set or clear your AFK status')
        .addStringOption((o) => o.setName('reason').setDescription('Shown when you are mentioned').setMaxLength(200))
        .toJSON(),
      async run(interaction, { settings, store }) {
        const { member, guildId, channelId, createdTimestamp: now } = interaction;
        const reason = interaction.options.getString('reason')?.trim() ?? '';
        // By itself, a second /afk ends it. Also for someone who may no longer start one.
        if (!reason && away(store).end(guildId, member.id, now)) return void (await interaction.reply({ content: BACK(member.id), allowedMentions: { parse: [] } }));
        if (!isAllowed(settings, member)) throw denied('use `/afk`');
        const refused = reason && store.refusal(member, channelId, reason);
        if (refused) throw new FormError(refused, 'Blocked by Auto Mod');
        away(store).set(guildId, member.id, { reason, since: now });
        await interaction.reply({ content: `<@${member.id}> is now AFK${reason && `: ${reason}`}`, allowedMentions: { parse: [] } });
      },
    },
  ],

  events: {
    async messageCreate(desk, message) {
      const { member, guild, author, createdTimestamp: now } = message;
      if (!guild || !member || author.bot || message.webhookId || message.system) return;
      const list = away(desk.store);
      const answer = (content: string) => message.reply({ content: content.slice(0, 2000), allowedMentions: { parse: [], repliedUser: false }, failIfNotExists: false });

      const isBack = list.end(guild.id, author.id, now);
      const lines = [];
      for (const { id } of message.mentions.users.values()) {
        const found = list.get(guild.id, id);
        const who = found && (await guild.members.fetch(id).catch(() => null));
        if (who) lines.push(notice(desk, who, found, now));
      }
      if (lines.length) await answer(lines.join('\n'));
      if (!isBack) return;
      const { id } = await answer(BACK(author.id));
      setTimeout(() => erase(guild, message.channelId, [id]).catch((error) => fail('afk', `Couldn't delete a message in ${guild.name}`, error)), SHOWN).unref();
    },
  },

  saved: async ({ enabled }, guild) => (enabled ? lacking(guild, [...NEEDED]) : undefined),
  messages: async (desk, member) => {
    const now = Date.now();
    const example = (reason: string) => ({ content: notice(desk, member, { reason, since: now - 5 * 60_000 }, now) });
    return [
      { label: 'Without a Reason', channel: '', message: example('') },
      { label: 'With a Reason', channel: '', message: example('Walking the dog') },
    ];
  },
});
