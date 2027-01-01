import { EmbedBuilder, GatewayIntentBits, MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { colorOf, notice } from '../../core/embed.ts';
import { denied, FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import { MINUTE } from '../../core/time.ts';
import { clock, greeting, look, nameOf, type Desk } from './celebrate.ts';
import { birthdays, tables } from './data.ts';
import { settings } from './settings.ts';

type Command = ChatInputCommandInteraction<'cached'>;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** How many /birthday list shows. */
const SHOWN = 50;

const tasks = {
  async set({ settings, store }: Desk, { guildId, member, options }: Command, answer: (title: string, text: string) => Promise<unknown>) {
    if (!isAllowed(settings, member)) throw denied('add a birthday');
    const birthday = { userId: member.id, month: options.getInteger('month', true), day: options.getInteger('day', true) };
    const last = new Date(Date.UTC(2024, birthday.month, 0)).getUTCDate();
    if (birthday.day > last) throw new FormError(`${MONTHS[birthday.month - 1]} has ${last} days. Enter a day from 1 to ${last}.`, 'Invalid Date');
    birthdays(store).set(guildId, birthday);
    await answer('Birthday Saved', `Your birthday is set to ${nameOf(birthday)}.`);
  },

  async remove({ store }: Desk, { guildId, member }: Command, answer: (title: string, text: string) => Promise<unknown>) {
    if (!birthdays(store).remove(guildId, member.id)) throw new FormError("You haven't set a birthday, so there is nothing to remove.", 'No Birthday Set');
    await answer('Birthday Removed', 'Your birthday was removed.');
  },

  async view({ store }: Desk, interaction: Command) {
    const { id } = interaction.options.getUser('member') ?? interaction.user;
    const found = birthdays(store).get(interaction.guildId, id);
    if (!found) throw new FormError(id === interaction.user.id ? "You haven't set a birthday. Add it with `/birthday set`." : `<@${id}> hasn't set a birthday.`, 'No Birthday Set');
    await interaction.reply({ ...notice(store, interaction.guildId, `<@${id}>'s birthday is ${nameOf(found)}.`, { title: 'Birthday' }), allowedMentions: { parse: [] } });
  },

  async list({ store }: Desk, interaction: Command) {
    const { month, day } = clock(store, interaction.guildId, Date.now());
    const days = new Map<string, string[]>();
    for (const found of birthdays(store).upcoming(interaction.guildId, month, day, SHOWN)) {
      const date = nameOf(found);
      days.set(date, [...(days.get(date) ?? []), `<@${found.userId}>`]);
    }
    if (!days.size) throw new FormError('Nobody has set a birthday. Add yours with `/birthday set`.', 'No Birthdays Yet');
    const lines = [...days].map(([date, who]) => `**${date}:** ${who.join(', ')}`);
    await interaction.reply({ embeds: [new EmbedBuilder().setTitle('Upcoming Birthdays').setColor(colorOf(store, interaction.guildId)).setDescription(lines.join('\n'))] });
  },
};

/** When birthdays were last looked for, or Infinity while that is still going on. */
let last = 0;

const module = defineModule({
  id: 'birthdays',
  name: 'Birthdays',
  description: "Celebrates members' birthdays with a message and a role for the day.",
  look: {
    hue: 358,
    icon: ['M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8', 'M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1', 'M2 21h20', 'M7 8v3', 'M12 8v3', 'M17 8v3', 'M7 4h.01', 'M12 4h.01', 'M17 4h.01'],
    sample: { content: 'Happy birthday, <@0>!' },
  },
  intents: [GatewayIntentBits.GuildMembers],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ManageRoles'],
  tables,
  settings,

  commands: [
    {
      data: new SlashCommandBuilder()
        .setName('birthday')
        .setDescription('View and manage birthdays')
        .addSubcommand((s) =>
          s.setName('set').setDescription('Set your birthday, visible to everyone')
            .addIntegerOption((o) => o.setName('month').setDescription('Month').setRequired(true).addChoices(MONTHS.map((name, i) => ({ name, value: i + 1 }))))
            .addIntegerOption((o) => o.setName('day').setDescription('Day').setMinValue(1).setMaxValue(31).setRequired(true)),
        )
        .addSubcommand((s) => s.setName('remove').setDescription('Remove your birthday'))
        .addSubcommand((s) => s.setName('view').setDescription("View a member's birthday").addUserOption((o) => o.setName('member').setDescription('Defaults to you')))
        .addSubcommand((s) => s.setName('list').setDescription('View upcoming birthdays'))
        .toJSON(),
      run: (interaction, desk) =>
        tasks[interaction.options.getSubcommand() as keyof typeof tasks](desk, interaction, (title, text) => interaction.reply({ ...success(title, text), flags: MessageFlags.Ephemeral })),
    },
  ],

  events: {
    async guildMemberRemove({ store }, member) {
      birthdays(store).remove(member.guild.id, member.id);
    },
  },
  async tick(client, store) {
    if (Date.now() - last < MINUTE) return;
    last = Infinity;
    // Not awaited: many birthdays at once must not hold up the other modules.
    void look(client, store, (guildId) => store.get(guildId, module)).finally(() => (last = Date.now()));
  },

  saved: async ({ settings, enabled }, guild) => (enabled && settings.roles.length ? lacking(guild, ['ManageRoles']) : undefined),
  messages: async (desk, member) => [{ label: 'Birthday Message', channel: desk.settings.channel ?? '', message: greeting(desk, member, nameOf({ month: 1, day: 5 })) }],
});

export default module;
