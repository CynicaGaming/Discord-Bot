import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type GuildMember,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from 'discord.js';
import { fill } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import { roleProblem } from '../../core/roles.ts';
import { change, channelOf, isStaff, log, names, typeOf, type Desk } from './channel.ts';
import { tickets, type Ticket } from './data.ts';
import type { TicketType } from './settings.ts';
import { makeTranscript } from './transcript.ts';

const HOUR = 60 * 60_000;

export function requireStaff(desk: Desk, ticket: Ticket, member: GuildMember): TicketType {
  const type = typeOf(desk.settings, ticket);
  if (!isStaff(member, type)) throw new FormError('Only staff for this ticket can do that.');
  return type;
}

export function requireCloser(desk: Desk, ticket: Ticket, member: GuildMember) {
  const type = typeOf(desk.settings, ticket);
  if (member.id === ticket.opener_id && type.memberCloses) return;
  if (!isStaff(member, type)) throw new FormError('Only staff can close this ticket.');
}

export const reasonForm = (action: 'close' | 'approve' | 'deny', ticket: Ticket) =>
  new ModalBuilder()
    .setCustomId(`tickets:${action}d:${ticket.number}`)
    .setTitle({ close: 'Close This Ticket?', approve: 'Approve This Request?', deny: 'Deny This Request?' }[action])
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Reason')
        .setDescription('Optional. The member can see it.')
        .setTextInputComponent(
          new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(false),
        ),
    );

interface Closing {
  /** Null when the bot closes it by itself. */
  by: string | null;
  reason?: string;
  decision?: 'approved' | 'denied';
}

export async function close(desk: Desk, ticket: Ticket, { by, reason = '', decision }: Closing) {
  const { guild, store } = desk;
  const data = tickets(store);
  const type = typeOf(desk.settings, ticket);
  const closed = await change(
    desk,
    ticket,
    { status: 'closed', closed_at: Date.now(), closed_by: by, close_reason: reason || null, decision: decision ?? null, waiting_since: null },
    { status: 'open' },
    'This ticket is already closed.',
  );
  const channel = channelOf(guild, closed);
  const file = channel && (await makeTranscript(guild, channel, closed));
  const files = file ? [file] : [];
  const what = `was ${decision ?? 'closed'} by ${by ? `<@${by}>` : 'the bot'}.${reason ? ` Reason: ${reason}` : ''}`;
  const logged = await log(desk, closed, what, files);

  const roles: string[] = [];
  if (decision === 'approved' && type.approvedRoles.length) {
    const member = await guild.members.fetch(closed.opener_id).catch(() => null);
    // Checked again: a role may have gained powers since it was picked.
    const ids = type.approvedRoles.filter((id) => {
      const role = guild.roles.cache.get(id);
      return role && !roleProblem(role);
    });
    if (member && ids.length) await member.roles.add(ids, `Ticket #${closed.number} approved`).then(() => roles.push(...ids), console.error);
  }
  const rolesMissed = decision === 'approved' && roles.length < type.approvedRoles.length;

  await tellOpener(desk, type, closed, decision, reason, files);
  if (!channel) return;
  if (logged) {
    // Only now: a conversation is never deleted before its transcript is safe in the log.
    const due = Date.now() + type.deleteAfter * HOUR;
    data.update(closed, { delete_at: due });
    if (!type.deleteAfter) return void (await remove(desk, closed));
    await channel.send(`This ticket ${what}\nThe channel will be deleted <t:${Math.floor(due / 1000)}:R>.`);
  } else {
    await channel.send(`This ticket ${what}\nThe transcript couldn't be saved to the log channel, so this channel will stay until someone deletes it.`);
  }
  if (rolesMissed) await channel.send("Some approval roles couldn't be given. Check that they are below the bot's role and hold no moderator powers.");
}

/** A private message to the member. Many people don't accept those, and that's fine. */
async function tellOpener(desk: Desk, type: TicketType, ticket: Ticket, decision: Closing['decision'], reason: string, files: { attachment: Buffer; name: string }[]) {
  const { guild } = desk;
  const text = decision
    ? fill(decision === 'approved' ? type.approvedMessage : type.deniedMessage, names(guild, ticket), 1200)
    : `Your ticket **${ticket.type_name} #${ticket.number}** in **${guild.name}** was closed.`;
  const parts = [text];
  if (reason) parts.push(`**Reason:** ${reason}`);
  const components = [];
  if (type.rating) {
    parts.push('How did we do?');
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        [1, 2, 3, 4, 5].map((stars) =>
          new ButtonBuilder()
            .setCustomId(`tickets@${guild.id}:rate:${ticket.number}:${stars}`)
            .setLabel(`${stars} ★`)
            .setStyle(ButtonStyle.Secondary),
        ),
      ),
    );
  }
  if (!decision && !reason && !type.rating && !type.sendTranscript) return;
  try {
    const user = await guild.client.users.fetch(ticket.opener_id);
    await user.send({ content: parts.join('\n'), components, files: type.sendTranscript ? files : [] });
  } catch {
    // Private messages are closed.
  }
}

export async function reopen(desk: Desk, ticket: Ticket, by: string) {
  const reopened = await change(
    desk,
    ticket,
    { status: 'open', closed_at: null, closed_by: null, close_reason: null, decision: null, delete_at: null, warned_at: null, last_at: Date.now() },
    { status: 'closed' },
    'This ticket is already open.',
  );
  await channelOf(desk.guild, reopened)?.send({
    content: `<@${ticket.opener_id}>, this ticket was reopened by <@${by}>.`,
    allowedMentions: { users: [ticket.opener_id] },
  });
  await log(desk, reopened, `was reopened by <@${by}>.`);
}

export async function remove(desk: Desk, ticket: Ticket) {
  await channelOf(desk.guild, ticket)?.delete(`Ticket #${ticket.number} is closed`);
  tickets(desk.store).update(ticket, { channel_id: null, delete_at: null });
}

export async function claim(desk: Desk, ticket: Ticket, by: string, forId = by) {
  await change(desk, ticket, { claimed_by: forId }, { status: 'open', claimed_by: ticket.claimed_by }, 'Someone else just changed this ticket.');
  const text = by === forId ? `<@${by}> is taking care of this ticket.` : `<@${by}> assigned this ticket to <@${forId}>.`;
  await channelOf(desk.guild, ticket)?.send({ content: text, allowedMentions: { users: by === forId ? [] : [forId] } });
  await log(desk, ticket, by === forId ? `was claimed by <@${by}>.` : `was assigned to <@${forId}> by <@${by}>.`);
}

export async function unclaim(desk: Desk, ticket: Ticket, by: string) {
  if (!ticket.claimed_by) throw new FormError('Nobody has claimed this ticket.');
  await change(desk, ticket, { claimed_by: null }, { status: 'open', claimed_by: ticket.claimed_by }, 'Someone else just changed this ticket.');
  await channelOf(desk.guild, ticket)?.send(`<@${by}> released this ticket. Any staff member can take it.`);
  await log(desk, ticket, `was released by <@${by}>.`);
}

export async function move(desk: Desk, ticket: Ticket, to: TicketType, by: string) {
  if (to.id === ticket.type_id) throw new FormError(`This is already a ${to.name} ticket.`);
  const moved = await change(
    desk,
    ticket,
    { type_id: to.id, type_name: to.name, claimed_by: null, reminded_at: null },
    { status: 'open', type_id: ticket.type_id },
    'Someone else just changed this ticket.',
  );
  const channel = channelOf(desk.guild, moved);
  const category = desk.guild.channels.cache.get(to.category ?? '');
  // A full category is no reason to fail: the access is what matters, and that has already changed.
  if (category?.type === ChannelType.GuildCategory) await channel?.setParent(category.id, { lockPermissions: false }).catch(() => {});
  await channel?.send({
    content: `<@${by}> moved this ticket to **${to.name}**. ${to.staff.map((id) => `<@&${id}>`).join(' ')}`,
    allowedMentions: { roles: to.ping ? to.staff : [] },
  });
  await log(desk, moved, `was moved from ${ticket.type_name} by <@${by}>.`);
}

export async function setMember(desk: Desk, ticket: Ticket, member: GuildMember, add: boolean, by: string) {
  const added = JSON.parse(ticket.added) as string[];
  if (add && (member.id === ticket.opener_id || added.includes(member.id))) throw new FormError('They are already in this ticket.');
  if (!add && !added.includes(member.id)) throw new FormError("They weren't added to this ticket.");
  const next = add ? [...added, member.id] : added.filter((id) => id !== member.id);
  await change(desk, ticket, { added: JSON.stringify(next) }, { status: 'open', added: ticket.added }, 'Someone else just changed this ticket.');
  await channelOf(desk.guild, ticket)?.send({
    content: `<@${by}> ${add ? 'added' : 'removed'} <@${member.id}>.`,
    allowedMentions: { users: add ? [member.id] : [] },
  });
  await log(desk, ticket, `${add ? 'gained' : 'lost'} <@${member.id}>, by <@${by}>.`);
}

/** Records that staff answered, which stops reminders and starts the wait for the member. */
export function staffReplied(desk: Pick<Desk, 'store'>, ticket: Ticket, now = Date.now()) {
  tickets(desk.store).update(ticket, {
    first_reply_at: ticket.first_reply_at ?? now,
    waiting_since: null,
    reminded_at: null,
    warned_at: null,
    last_at: now,
  });
}

/** A star button in a private message. The comment form comes after the rating is already saved. */
export async function rate(desk: Desk, interaction: MessageComponentInteraction, ticket: Ticket, stars: number) {
  if (interaction.user.id !== ticket.opener_id || !(stars >= 1 && stars <= 5)) throw new FormError("You can't rate this ticket.");
  tickets(desk.store).update(ticket, { rating: stars });
  await interaction.showModal(
    new ModalBuilder()
      .setCustomId(`tickets@${desk.guild.id}:comment:${ticket.number}`)
      .setTitle('Thank You')
      .addLabelComponents(
        new LabelBuilder()
          .setLabel('Anything You Want To Add?')
          .setTextInputComponent(new TextInputBuilder().setCustomId('comment').setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(false)),
      ),
  );
}

export async function comment(desk: Desk, interaction: ModalSubmitInteraction, ticket: Ticket) {
  if (interaction.user.id !== ticket.opener_id) throw new FormError("You can't rate this ticket.");
  const text = interaction.fields.getTextInputValue('comment').trim();
  tickets(desk.store).update(ticket, { rating_comment: text || null });
  if (interaction.isFromMessage()) await interaction.update({ content: `${interaction.message.content}\nYou rated it ${ticket.rating} ★. Thank you!`, components: [] });
  await log(desk, ticket, `was rated ${'★'.repeat(ticket.rating ?? 0)} by <@${ticket.opener_id}>.${text ? `\n> ${text.replaceAll('\n', '\n> ')}` : ''}`);
}
