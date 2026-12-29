import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
} from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import type { Context } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { zoneOf } from '../../core/zone.ts';
import { claim, close, move, requireCloser, requireStaff, setMember, staffReplied } from './actions.ts';
import { change, channelOf, isStaff, names, PRIORITIES, typeOf, type Desk } from './channel.ts';
import { tickets, type Ticket } from './data.ts';
import { requireStaffFor, start } from './open.ts';
import { allTypes, typeById, withStaff, type settings } from './settings.ts';
import { statsEmbed } from './stats.ts';
import { makeTranscript } from './transcript.ts';

const text = (max: number) => (o: any) => o.setMaxLength(max);

export const data = new SlashCommandBuilder()
  .setName('ticket')
  .setDescription('Manage tickets')
  .addSubcommand((s) =>
    s.setName('open').setDescription('Open a ticket')
      .addStringOption((o) => o.setName('type').setDescription('Ticket type').setRequired(true).setAutocomplete(true))
      .addUserOption((o) => o.setName('member').setDescription('Member to open it for (staff only)')),
  )
  .addSubcommand((s) =>
    s.setName('close').setDescription('Close this ticket')
      .addStringOption((o) => text(500)(o.setName('reason').setDescription('Shared with the member'))),
  )
  .addSubcommand((s) =>
    s.setName('assign').setDescription('Assign this ticket to a staff member')
      .addUserOption((o) => o.setName('member').setDescription('Staff member to assign (you if empty)')),
  )
  .addSubcommand((s) =>
    s.setName('move').setDescription("Change this ticket's type")
      .addStringOption((o) => o.setName('type').setDescription('New ticket type').setRequired(true).setAutocomplete(true)),
  )
  .addSubcommand((s) =>
    s.setName('add').setDescription('Add a member to this ticket')
      .addUserOption((o) => o.setName('member').setDescription('Member to add').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('remove').setDescription('Remove a member from this ticket')
      .addUserOption((o) => o.setName('member').setDescription('Member to remove').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('priority').setDescription("Set this ticket's priority")
      .addStringOption((o) =>
        o.setName('level').setDescription('Priority level').setRequired(true)
          .addChoices(Object.entries(PRIORITIES).map(([value, name]) => ({ value, name }))),
      ),
  )
  .addSubcommand((s) =>
    s.setName('rename').setDescription("Rename this ticket's channel")
      .addStringOption((o) => text(100)(o.setName('name').setDescription('New channel name').setRequired(true))),
  )
  .addSubcommand((s) =>
    s.setName('note').setDescription('Add a staff-only note')
      .addStringOption((o) => text(1500)(o.setName('text').setDescription('Note text').setRequired(true))),
  )
  .addSubcommand((s) =>
    s.setName('reply').setDescription('Send a saved reply')
      .addStringOption((o) => o.setName('name').setDescription('Saved reply to send').setRequired(true).setAutocomplete(true)),
  )
  .addSubcommand((s) => s.setName('transcript').setDescription("Download this ticket's transcript"))
  .addSubcommand((s) => s.setName('list').setDescription('View open tickets'))
  .addSubcommand((s) =>
    s.setName('stats').setDescription('View ticket statistics')
      .addIntegerOption((o) => o.setName('days').setDescription('Number of days to include (30 if empty)').setMinValue(1).setMaxValue(365)),
  )
  .toJSON();

type Command = ChatInputCommandInteraction<'cached'>;

export async function autocomplete(interaction: AutocompleteInteraction<'cached'>, { settings, store }: Context<typeof import('./settings.ts').settings>) {
  const { name, value } = interaction.options.getFocused(true);
  const all = name === 'type' ? allTypes(withStaff(settings, store, interaction.guildId)) : settings.replies;
  await interaction.respond(
    all
      .filter((entry) => entry.name.toLowerCase().includes(value.toLowerCase()))
      .slice(0, 25)
      .map((entry) => ({ name: entry.name, value: entry.id })),
  );
}

export async function run(interaction: Command, context: Context<typeof settings>) {
  const { member, guild, user } = interaction;
  const desk: Desk = { settings: withStaff(context.settings, context.store, guild.id), store: context.store, guild };
  const db = tickets(desk.store);
  const answer = (content: string) => interaction.editReply(content);
  const command = interaction.options.getSubcommand();

  if (command === 'open') {
    const typeId = interaction.options.getString('type', true);
    const other = interaction.options.getMember('member');
    if (interaction.options.getUser('member') && !other) throw new FormError("That member isn't in this server.");
    if (other && other.id !== user.id) requireStaffFor(typeById(desk.settings, typeId), member);
    return start(desk, interaction, typeId, other ?? member, !!other && other.id !== user.id);
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  // These work anywhere in the server.
  if (command === 'list' || command === 'stats') {
    const mine = new Set(allTypes(desk.settings).filter((type) => isStaff(member, type)).map((type) => type.id));
    const admin = member.permissions.has(PermissionFlagsBits.Administrator);
    if (!mine.size && !admin) throw new FormError('Only staff can do that.');
    const visible = (ticket: Ticket) => admin || mine.has(ticket.type_id);

    if (command === 'list') return interaction.editReply({ embeds: [listEmbed(db.open(guild.id).filter(visible), colorOf(desk.store, guild.id))] });
    const days = interaction.options.getInteger('days') ?? 30;
    const found = db.since(guild.id, Date.now() - days * 24 * 60 * 60_000).filter(visible);
    return interaction.editReply({ embeds: [statsEmbed(found, days, desk.settings.reminders ? desk.settings.replyTarget : 0, colorOf(desk.store, guild.id))] });
  }

  const ticket = db.inChannel(interaction.channelId);
  const channel = ticket && channelOf(guild, ticket);
  if (!ticket || !channel) throw new FormError('This command only works in a ticket.');

  if (command === 'close') {
    requireCloser(desk, ticket, member);
    await answer('Closing ticket.');
    return close(desk, ticket, { by: user.id, reason: interaction.options.getString('reason')?.trim() });
  }
  const type = requireStaff(desk, ticket, member);
  const theMember = () => {
    const found = interaction.options.getMember('member') as GuildMember | null;
    if (!found) throw new FormError("That member isn't in this server.");
    return found;
  };

  switch (command) {
    case 'assign': {
      const to = interaction.options.getUser('member') ? theMember() : member;
      if (ticket.claimed_by === to.id) throw new FormError(`${to} has already claimed this ticket.`);
      if (!isStaff(to, type)) throw new FormError(`${to} isn't staff for ${type.name} tickets.`);
      await claim(desk, ticket, user.id, to.id);
      return answer(`Assigned to ${to}.`);
    }
    case 'move': {
      const to = typeById(desk.settings, interaction.options.getString('type', true));
      if (!to) throw new FormError('Select a ticket type from the list.');
      await move(desk, ticket, to, user.id);
      return answer(`Moved to ${to.name}.`);
    }
    case 'add':
    case 'remove': {
      const who = theMember();
      await setMember(desk, ticket, who, command === 'add', user.id);
      return answer(`${command === 'add' ? 'Added' : 'Removed'} ${who}.`);
    }
    case 'priority': {
      const level = interaction.options.getString('level', true) as keyof typeof PRIORITIES;
      await change(desk, ticket, { priority: level }, {}, '');
      return answer(`Priority set to ${PRIORITIES[level]}.`);
    }
    case 'rename': {
      // Discord allows two renames per ten minutes, and the library waits when they are used up.
      const done = channel.setName(interaction.options.getString('name', true)).then(() => true);
      const quick = await Promise.race([done, new Promise<false>((resolve) => setTimeout(resolve, 3000, false))]);
      done.catch((error) => fail('tickets', `Couldn't rename a ticket in ${interaction.guild?.name}`, error));
      return answer(quick ? 'Renamed.' : 'Discord allows two renames every ten minutes. The new name will appear shortly.');
    }
    case 'note': {
      const thread = await notesThread(desk, ticket);
      await thread.send(`**${member.displayName}:** ${interaction.options.getString('text', true)}`);
      return answer(`Note added in ${thread}.`);
    }
    case 'reply': {
      const reply = desk.settings.replies.find((r) => r.id === interaction.options.getString('name', true));
      if (!reply) throw new FormError('Select a saved reply from the list.');
      if (ticket.status !== 'open') throw new FormError('This ticket is closed.');
      await channel.send({
        content: `${fill(reply.message, names(guild, ticket), 1950)}\n-# ${member.displayName}`,
        allowedMentions: { users: [ticket.opener_id] },
      });
      staffReplied(desk, ticket);
      return answer('Sent.');
    }
    case 'transcript':
      return interaction.editReply({ files: await makeTranscript(guild, channel, ticket, zoneOf(desk.store, guild.id), desk.settings.images) });
  }
}

/** A private thread in the ticket. The member can't see it, and it never ends up in a transcript. */
async function notesThread(desk: Desk, ticket: Ticket) {
  const channel = channelOf(desk.guild, ticket)!;
  const existing = ticket.notes_id ? await channel.threads.fetch(ticket.notes_id).catch(() => null) : null;
  if (existing) return existing;
  const thread = await channel.threads.create({ name: 'Staff Notes', type: ChannelType.PrivateThread, invitable: false });
  tickets(desk.store).update(ticket, { notes_id: thread.id });
  const { staff } = typeOf(desk.settings, ticket);
  // Mentioning a role is how Discord lets its members into a private thread.
  if (staff.length) await thread.send({ content: staff.map((id) => `<@&${id}>`).join(' '), allowedMentions: { roles: staff } });
  return thread;
}

function listEmbed(open: Ticket[], color: number) {
  const order = ['urgent', 'high', 'normal', 'low'];
  const lines = open
    .sort((a, b) => order.indexOf(a.priority) - order.indexOf(b.priority) || (a.waiting_since ?? Infinity) - (b.waiting_since ?? Infinity))
    .map((t) => {
      const state = t.waiting_since ? `waiting since <t:${Math.floor(t.waiting_since / 1000)}:R>` : 'answered';
      return `${PRIORITIES[t.priority as keyof typeof PRIORITIES].split(' ')[0]} <#${t.channel_id}> ${t.type_name}, ${state}${t.claimed_by ? `, <@${t.claimed_by}>` : ''}`;
    });
  const shown = lines.slice(0, 30);
  if (lines.length > shown.length) shown.push(`and ${lines.length - shown.length} more`);
  return new EmbedBuilder()
    .setTitle(open.length === 1 ? '1 Open Ticket' : `${open.length} Open Tickets`)
    .setDescription(shown.join('\n') || 'No open tickets.')
    .setColor(color);
}
