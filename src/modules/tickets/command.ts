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
import { fill } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import type { Context } from '../../core/module.ts';
import type { Settings } from '../../core/store.ts';
import { claim, close, move, remove, reopen, requireCloser, requireStaff, setMember, staffReplied, unclaim } from './actions.ts';
import { change, channelOf, isStaff, names, PRIORITIES, typeOf, type Desk } from './channel.ts';
import { tickets, type Ticket } from './data.ts';
import { requireStaffFor, start } from './open.ts';
import { allTypes, typeById, withStaff, type settings } from './settings.ts';
import { statsEmbed } from './stats.ts';
import { makeTranscript } from './transcript.ts';

const text = (max: number) => (o: any) => o.setMaxLength(max);

export const data = new SlashCommandBuilder()
  .setName('ticket')
  .setDescription('Open and manage tickets')
  .addSubcommand((s) =>
    s.setName('open').setDescription('Open a ticket')
      .addStringOption((o) => o.setName('type').setDescription('What it is about').setRequired(true).setAutocomplete(true))
      .addUserOption((o) => o.setName('member').setDescription('Staff: open it for this member')),
  )
  .addSubcommand((s) =>
    s.setName('close').setDescription('Close this ticket')
      .addStringOption((o) => text(500)(o.setName('reason').setDescription('The member can see it'))),
  )
  .addSubcommand((s) => s.setName('reopen').setDescription('Reopen this ticket'))
  .addSubcommand((s) => s.setName('delete').setDescription('Delete the channel of this closed ticket now'))
  .addSubcommand((s) => s.setName('claim').setDescription('Take care of this ticket yourself'))
  .addSubcommand((s) => s.setName('unclaim').setDescription('Release this ticket to the other staff'))
  .addSubcommand((s) =>
    s.setName('assign').setDescription('Give this ticket to a staff member')
      .addUserOption((o) => o.setName('member').setDescription('Who should take it').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('move').setDescription('Move this ticket to another type and its staff')
      .addStringOption((o) => o.setName('type').setDescription('The new type').setRequired(true).setAutocomplete(true)),
  )
  .addSubcommand((s) =>
    s.setName('add').setDescription('Add someone to this ticket')
      .addUserOption((o) => o.setName('member').setDescription('Who to add').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('remove').setDescription('Remove someone who was added')
      .addUserOption((o) => o.setName('member').setDescription('Who to remove').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('priority').setDescription('Set how urgent this ticket is')
      .addStringOption((o) =>
        o.setName('level').setDescription('How urgent').setRequired(true)
          .addChoices(Object.entries(PRIORITIES).map(([value, name]) => ({ value, name }))),
      ),
  )
  .addSubcommand((s) =>
    s.setName('rename').setDescription("Rename this ticket's channel")
      .addStringOption((o) => text(100)(o.setName('name').setDescription('The new name').setRequired(true))),
  )
  .addSubcommand((s) =>
    s.setName('note').setDescription('Write a note only staff can see')
      .addStringOption((o) => text(1500)(o.setName('text').setDescription('The note').setRequired(true))),
  )
  .addSubcommand((s) =>
    s.setName('reply').setDescription('Send a saved reply')
      .addStringOption((o) => o.setName('name').setDescription('Which one').setRequired(true).setAutocomplete(true)),
  )
  .addSubcommand((s) => s.setName('transcript').setDescription('Get this conversation as a file'))
  .addSubcommand((s) => s.setName('list').setDescription('See the open tickets you can answer'))
  .addSubcommand((s) =>
    s.setName('stats').setDescription('See how support is doing')
      .addIntegerOption((o) => o.setName('days').setDescription('How far back, 30 if left out').setMinValue(1).setMaxValue(365)),
  )
  .addSubcommand((s) =>
    s.setName('block').setDescription('Stop someone from opening tickets')
      .addUserOption((o) => o.setName('member').setDescription('Who to block').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('unblock').setDescription('Let someone open tickets again')
      .addUserOption((o) => o.setName('member').setDescription('Who to unblock').setRequired(true)),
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
    if (interaction.options.getUser('member') && !other) throw new FormError("They aren't in this server.");
    if (other && other.id !== user.id) requireStaffFor(typeById(desk.settings, typeId), member);
    return start(desk, interaction, typeId, other ?? member, !!other && other.id !== user.id);
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  // These work anywhere in the server.
  if (['list', 'stats', 'block', 'unblock'].includes(command)) {
    const mine = new Set(allTypes(desk.settings).filter((type) => isStaff(member, type)).map((type) => type.id));
    const admin = member.permissions.has(PermissionFlagsBits.Administrator);
    if (!mine.size && !admin) throw new FormError('Only ticket staff can do that.');
    const visible = (ticket: Ticket) => admin || mine.has(ticket.type_id);

    if (command === 'list') return interaction.editReply({ embeds: [listEmbed(db.open(guild.id).filter(visible))] });
    if (command === 'stats') {
      const days = interaction.options.getInteger('days') ?? 30;
      const found = db.since(guild.id, Date.now() - days * 24 * 60 * 60_000).filter(visible);
      return interaction.editReply({ embeds: [statsEmbed(found, days, desk.settings.reminders ? desk.settings.replyTarget : 0)] });
    }
    const target = interaction.options.getUser('member', true);
    // The same list as on the website.
    const { blockedMembers } = desk.settings;
    const save = (list: string[]) =>
      desk.store.save(guild.id, { id: 'tickets' }, { enabled: true, settings: { ...context.settings, blockedMembers: list } as unknown as Settings });
    if (command === 'unblock') {
      if (!blockedMembers.includes(target.id)) return answer(`${target} wasn't blocked.`);
      save(blockedMembers.filter((id) => id !== target.id));
      return answer(`${target} can open tickets again.`);
    }
    if (blockedMembers.includes(target.id)) return answer(`${target} is already blocked.`);
    save([...blockedMembers, target.id]);
    return answer(`${target} can't open tickets anymore.`);
  }

  const ticket = db.inChannel(interaction.channelId);
  const channel = ticket && channelOf(guild, ticket);
  if (!ticket || !channel) throw new FormError('Use this inside a ticket.');

  if (command === 'close') {
    requireCloser(desk, ticket, member);
    await answer('Closing this ticket.');
    return close(desk, ticket, { by: user.id, reason: interaction.options.getString('reason')?.trim() });
  }
  const type = requireStaff(desk, ticket, member);
  const theMember = () => {
    const found = interaction.options.getMember('member') as GuildMember | null;
    if (!found) throw new FormError("They aren't in this server.");
    return found;
  };

  switch (command) {
    case 'reopen':
      await reopen(desk, ticket, user.id);
      return answer('Reopened.');
    case 'delete':
      if (ticket.status === 'open') throw new FormError('Close this ticket first.');
      await answer('Deleting this channel.');
      return remove(desk, ticket);
    case 'claim':
      if (ticket.claimed_by) throw new FormError(`<@${ticket.claimed_by}> has already claimed this ticket.`);
      await claim(desk, ticket, user.id);
      return answer('This ticket is yours.');
    case 'unclaim':
      await unclaim(desk, ticket, user.id);
      return answer('Released.');
    case 'assign': {
      const to = theMember();
      if (!isStaff(to, type)) throw new FormError(`${to} isn't staff for ${type.name} tickets.`);
      await claim(desk, ticket, user.id, to.id);
      return answer(`Assigned to ${to}.`);
    }
    case 'move': {
      const to = typeById(desk.settings, interaction.options.getString('type', true));
      if (!to) throw new FormError('Pick one of the listed ticket types.');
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
      return answer(`Priority is now ${PRIORITIES[level]}.`);
    }
    case 'rename': {
      // Discord allows two renames per ten minutes, and the library waits when they are used up.
      const done = channel.setName(interaction.options.getString('name', true)).then(() => true);
      const quick = await Promise.race([done, new Promise<false>((resolve) => setTimeout(resolve, 3000, false))]);
      done.catch(console.error);
      return answer(quick ? 'Renamed.' : 'Discord limits renames to two every ten minutes. This one will happen as soon as it allows it.');
    }
    case 'note': {
      const thread = await notesThread(desk, ticket);
      await thread.send(`**${member.displayName}:** ${interaction.options.getString('text', true)}`);
      return answer(`Noted in ${thread}.`);
    }
    case 'reply': {
      const reply = desk.settings.replies.find((r) => r.id === interaction.options.getString('name', true));
      if (!reply) throw new FormError('Pick one of the saved replies.');
      if (ticket.status !== 'open') throw new FormError('This ticket is closed.');
      await channel.send({
        content: `${fill(reply.message, names(guild, ticket), 1950)}\n-# ${member.displayName}`,
        allowedMentions: { users: [ticket.opener_id] },
      });
      staffReplied(desk, ticket);
      return answer('Sent.');
    }
    case 'transcript':
      return interaction.editReply({ files: await makeTranscript(guild, channel, ticket, desk.settings.images) });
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

function listEmbed(open: Ticket[]) {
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
    .setDescription(shown.join('\n') || 'Nothing is waiting.')
    .setColor(0xf2b84b);
}
