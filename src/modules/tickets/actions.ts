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
import { notice } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import { fail } from '../../core/output.ts';
import { givable } from '../../core/roles.ts';
import { HOUR } from '../../core/time.ts';
import { zoneOf } from '../../core/zone.ts';
import { PRIORITIES, archive, change, channelOf, header, isStaff, names, note, typeOf, type Desk } from './channel.ts';
import { contents, filesOf, viewOf } from './content.ts';
import { tickets, type Ticket } from './data.ts';
import { keep, whenKept } from './keep.ts';
import { inOrder, readNotes } from './notes.ts';
import type { TicketType } from './settings.ts';
import { fetchAll, makeTranscript, type File } from './transcript.ts';


export function requireStaff(desk: Desk, ticket: Ticket, member: GuildMember): TicketType {
  const type = typeOf(desk.settings, ticket);
  if (!isStaff(member, type)) throw new FormError('Only administrators for this ticket can do this.', 'Administrators Only');
  return type;
}

export function requireCloser(desk: Desk, ticket: Ticket, member: GuildMember) {
  const type = typeOf(desk.settings, ticket);
  if (member.id === ticket.opener_id && desk.settings.memberCloses) return;
  if (!isStaff(member, type)) throw new FormError('Only administrators can close this ticket.', 'Administrators Only');
}

/** Whether the member is told about a decision. */
export const isTold = (type: TicketType, decision: 'approved' | 'denied') => (decision === 'approved' ? type.tellApproved : type.tellDenied);

export const reasonForm = (action: 'close' | 'approve' | 'deny', ticket: Ticket, isSeen = true) =>
  new ModalBuilder()
    .setCustomId(`tickets:${action}d:${ticket.number}`)
    .setTitle({ close: 'Close This Ticket?', approve: 'Approve This Request?', deny: 'Reject This Request?' }[action])
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Reason')
        .setDescription(isSeen ? 'Optional. The member can see it.' : 'Optional. Only administrators can see it.')
        .setTextInputComponent(
          new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(false),
        ),
    );

interface Closing {
  by: string;
  reason?: string;
  decision?: 'approved' | 'denied';
}

export async function close(desk: Desk, ticket: Ticket, { by, reason = '', decision }: Closing) {
  const { guild, store, settings } = desk;
  const data = tickets(store);
  const type = typeOf(settings, ticket);
  const closed = await change(
    desk,
    ticket,
    { status: 'closed', closed_at: Date.now(), closed_by: by, close_reason: reason || null, decision: decision ?? null, waiting_since: null },
    { status: 'open' },
    'This ticket is already closed.',
  );
  note(desk, closed, decision === 'approved' ? 'Approved' : decision ? 'Rejected' : 'Closed', by, reason && `Reason: ${reason}`);
  const channel = channelOf(guild, closed);
  const messages = channel && (settings.transcripts || settings.content)
    ? await fetchAll(channel).catch((error) => {
        if (settings.transcripts) throw error;
        fail('tickets', `Couldn't save the conversation of ticket #${closed.number} in ${guild.name}`, error);
        return undefined;
      })
    : undefined;
  if (messages && settings.content) {
    const kept = contents(store);
    const view = viewOf(desk, closed, messages, kept.get(closed).answers ?? []);
    view.messages = inOrder([...view.messages, ...(await readNotes(desk, closed))]);
    kept.saveMessages(closed, view.messages);
    if (view.answers.length) kept.saveAnswers(closed, view.answers);
    // Not waited for here: a video can take minutes. The channel stays until it's done.
    if (settings.contentFiles) void keep(desk, closed, filesOf(view));
  }
  const files = settings.transcripts && channel ? await makeTranscript(guild, channel, closed, zoneOf(desk.store, guild.id), settings.images, messages) : [];
  const what = `was ${decision === 'denied' ? 'rejected' : (decision ?? 'closed')} by <@${by}>.${reason ? ` Reason: ${reason}` : ''}`;
  const saved = await archive(desk, closed, type, what, files);

  const roles: string[] = [];
  if (decision === 'approved' && type.approvedRoles.length) {
    const member = await guild.members.fetch(closed.opener_id).catch(() => null);
    const ids = givable(guild, type.approvedRoles);
    if (member && ids.length) await member.roles.add(ids, `Ticket #${closed.number} approved`).then(() => roles.push(...ids), (error) => fail('tickets', `Couldn't give roles for ticket #${closed.number} in ${guild.name}`, error));
  }
  const rolesMissed = decision === 'approved' && roles.length < type.approvedRoles.length;

  await tellOpener(desk, type, closed, decision, reason, files);
  if (!channel) return;
  // Again under this message: in a long ticket, the first one is far away.
  const { components } = header(type, closed);
  const done = `This ticket ${what}`;
  const title = decision === 'approved' ? 'Ticket Approved' : decision ? 'Ticket Rejected' : 'Ticket Closed';
  if (saved) {
    // Only now: a conversation is never deleted before its transcript is safe.
    const due = Date.now() + settings.deleteAfter * HOUR;
    data.update(closed, { delete_at: due });
    if (!settings.deleteAfter) return void (await remove(desk, closed));
    await channel.send({ ...notice(store, guild.id, `${done}\nThe channel will be deleted <t:${Math.floor(due / 1000)}:R>.`, { title }), components });
  } else {
    await channel.send({ ...notice(store, guild.id, `${done}\nThe transcript couldn't be saved, so this channel won't be deleted automatically.`, { title }), components });
  }
  if (rolesMissed) await channel.send(notice(store, guild.id, "Some approval roles couldn't be assigned. Check that they are below the bot's role and have no moderator permissions.", { title: 'Roles Missing' }));
}

/** A private message to the member. Many people don't accept those, and that's fine. */
async function tellOpener(desk: Desk, type: TicketType, ticket: Ticket, decision: Closing['decision'], reason: string, files: File[]) {
  const { guild, settings } = desk;
  // With that message off, whatever else there is to send comes without the decision and its reason.
  const isSilent = !!decision && !isTold(type, decision);
  const text = decision && !isSilent
    ? fill(decision === 'approved' ? type.approvedMessage : type.deniedMessage, names(guild, ticket), 1200)
    : `Your ticket **${ticket.type_name} #${ticket.number}** in **${guild.name}** was closed.`;
  const sent = settings.sendTranscript ? files : [];
  const parts = [text];
  if (reason && !isSilent) parts.push(`**Reason:** ${reason}`);
  const components = [];
  if (settings.rating) {
    parts.push('How was your experience?');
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
  if ((isSilent || (!decision && !reason)) && !settings.rating && !sent.length) return;
  try {
    const user = await guild.client.users.fetch(ticket.opener_id);
    await user.send({ ...notice(desk.store, guild.id, parts.join('\n'), { from: guild }), components, files: sent });
  } catch {
    // Private messages are closed.
  }
}

export async function reopen(desk: Desk, ticket: Ticket, by: string) {
  const reopened = await change(
    desk,
    ticket,
    { status: 'open', closed_at: null, closed_by: null, close_reason: null, decision: null, delete_at: null },
    { status: 'closed' },
    'This ticket is already open.',
  );
  tickets(desk.store).forgetWarning(ticket);
  note(desk, reopened, 'Reopened', by);
  await channelOf(desk.guild, reopened)?.send({
    ...notice(desk.store, desk.guild.id, `<@${by}> reopened this ticket.`, { title: 'Ticket Reopened' }),
    content: `<@${ticket.opener_id}>`,
    allowedMentions: { users: [ticket.opener_id] },
  });
}

export async function remove(desk: Desk, ticket: Ticket) {
  await whenKept(ticket);
  await channelOf(desk.guild, ticket)?.delete(`Ticket #${ticket.number} is closed`);
  tickets(desk.store).update(ticket, { channel_id: null, delete_at: null });
}

export async function claim(desk: Desk, ticket: Ticket, by: string, forId = by) {
  await change(desk, ticket, { claimed_by: forId }, { status: 'open', claimed_by: ticket.claimed_by }, 'This ticket was just changed by someone else.');
  note(desk, ticket, 'Claimed', by, by === forId ? '' : `For <@${forId}>`);
  const text = by === forId ? `<@${by}> claimed this ticket.` : `<@${by}> assigned this ticket to <@${forId}>.`;
  await channelOf(desk.guild, ticket)?.send({ ...notice(desk.store, desk.guild.id, text, { title: by === forId ? 'Ticket Claimed' : 'Ticket Assigned' }), ...(by !== forId && { content: `<@${forId}>`, allowedMentions: { users: [forId] } }) });
}

export async function unclaim(desk: Desk, ticket: Ticket, by: string) {
  if (!ticket.claimed_by) throw new FormError('Nobody has claimed this ticket.', 'Not Claimed');
  await change(desk, ticket, { claimed_by: null }, { status: 'open', claimed_by: ticket.claimed_by }, 'This ticket was just changed by someone else.');
  note(desk, ticket, 'Released', by);
  await channelOf(desk.guild, ticket)?.send(notice(desk.store, desk.guild.id, `<@${by}> released this ticket.`, { title: 'Ticket Released' }));
}

export async function move(desk: Desk, ticket: Ticket, to: TicketType, by: string) {
  if (to.id === ticket.type_id) throw new FormError(`This is already a ${to.name} ticket.`, 'Nothing to Change');
  const moved = await change(
    desk,
    ticket,
    { type_id: to.id, type_name: to.name, claimed_by: null, reminded_at: null },
    { status: 'open', type_id: ticket.type_id },
    'This ticket was just changed by someone else.',
  );
  note(desk, ticket, 'Moved', by, `To ${to.name}`);
  const channel = channelOf(desk.guild, moved);
  const category = desk.guild.channels.cache.get(to.category ?? '');
  // A full category is no reason to fail: the access is what matters, and that has already changed.
  if (category?.type === ChannelType.GuildCategory) await channel?.setParent(category.id, { lockPermissions: false }).catch(() => {});
  await channel?.send({
    ...notice(desk.store, desk.guild.id, `<@${by}> moved this ticket to **${to.name}**.`, { title: 'Ticket Moved' }),
    ...(to.ping && { content: to.staff.map((id) => `<@&${id}>`).join(' '), allowedMentions: { roles: to.staff } }),
  });
}

export async function setPriority(desk: Desk, ticket: Ticket, level: string, by: string) {
  if (!Object.hasOwn(PRIORITIES, level)) throw new FormError('Select one of the priorities in the list.', 'Priority Not Found');
  await change(desk, ticket, { priority: level }, {}, '');
  note(desk, ticket, 'Priority Changed', by, PRIORITIES[level as keyof typeof PRIORITIES]);
}

/** Returns what to say. Discord allows two renames per ten minutes, and the library waits when they are used up. */
export async function rename(desk: Desk, ticket: Ticket, name: string, by: string) {
  const done = channelOf(desk.guild, ticket)!.setName(name).then(() => true);
  const quick = await Promise.race([done, new Promise<false>((resolve) => setTimeout(resolve, 3000, false))]);
  done.catch((error) => fail('tickets', `Couldn't rename a ticket in ${desk.guild.name}`, error));
  note(desk, ticket, 'Renamed', by, name);
  return quick ? 'The channel has its new name.' : 'Discord allows two renames every ten minutes. The new name will appear shortly.';
}

export async function setMember(desk: Desk, ticket: Ticket, member: Pick<GuildMember, 'id' | 'displayName'>, add: boolean, by: string) {
  const added = JSON.parse(ticket.added) as string[];
  if (add && (member.id === ticket.opener_id || added.includes(member.id))) throw new FormError('This member is already in the ticket.', 'Already Added');
  if (!add && !added.includes(member.id)) throw new FormError("This member wasn't added to the ticket, so they can't be removed.", 'Not Added');
  const next = add ? [...added, member.id] : added.filter((id) => id !== member.id);
  await change(desk, ticket, { added: JSON.stringify(next) }, { status: 'open', added: ticket.added }, 'This ticket was just changed by someone else.');
  note(desk, ticket, add ? 'Member Added' : 'Member Removed', by, member.displayName);
  await channelOf(desk.guild, ticket)?.send({
    ...notice(desk.store, desk.guild.id, `<@${by}> ${add ? 'added' : 'removed'} <@${member.id}>.`, { title: add ? 'Member Added' : 'Member Removed' }),
    ...(add && { content: `<@${member.id}>`, allowedMentions: { users: [member.id] } }),
  });
}

/** Records that staff answered, which stops reminders and says whose turn it is. */
export function staffReplied(desk: Pick<Desk, 'store'>, ticket: Ticket, now = Date.now()) {
  tickets(desk.store).forgetWarning(ticket);
  tickets(desk.store).update(ticket, {
    first_reply_at: ticket.first_reply_at ?? now,
    waiting_since: null,
    reminded_at: null,
  });
}

/** Deletes everything about a closed ticket, its channel included. */
export async function erase(desk: Desk, ticket: Ticket) {
  await remove(desk, ticket);
  const [data, saved] = [tickets(desk.store), contents(desk.store)];
  data.forgetReplies(saved.get(ticket).messages?.flatMap((m) => m.id ?? []) ?? []);
  saved.drop(ticket.guild_id, ticket.number);
  data.discard(ticket);
}

/** A star button in a private message. The comment form comes after the rating is already saved. */
export async function rate(desk: Desk, interaction: MessageComponentInteraction, ticket: Ticket, stars: number) {
  if (interaction.user.id !== ticket.opener_id || !(stars >= 1 && stars <= 5)) throw new FormError('Only the member who opened this ticket can rate it, once it is closed.', "Can't Rate This Ticket");
  tickets(desk.store).update(ticket, { rating: stars });
  await interaction.showModal(
    new ModalBuilder()
      .setCustomId(`tickets@${desk.guild.id}:comment:${ticket.number}`)
      .setTitle('Thank You')
      .addLabelComponents(
        new LabelBuilder()
          .setLabel('Additional Feedback')
          .setTextInputComponent(new TextInputBuilder().setCustomId('comment').setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(false)),
      ),
  );
}

export async function comment(desk: Desk, interaction: ModalSubmitInteraction, ticket: Ticket) {
  if (interaction.user.id !== ticket.opener_id) throw new FormError('Only the member who opened this ticket can rate it, once it is closed.', "Can't Rate This Ticket");
  const text = interaction.fields.getTextInputValue('comment').trim();
  tickets(desk.store).update(ticket, { rating_comment: text || null });
  if (interaction.isFromMessage()) {
    // Messages from before December 30, 2026 have no embed.
    const said = interaction.message.embeds[0]?.description ?? interaction.message.content;
    await interaction.update({ ...notice(desk.store, desk.guild.id, `${said}\nYour rating: ${ticket.rating} ★. Thank you.`, { from: desk.guild }), components: [] });
  }
  await archive(desk, ticket, typeOf(desk.settings, ticket), `was rated ${'★'.repeat(ticket.rating ?? 0)} by <@${ticket.opener_id}>.${text ? `\n> ${text.replaceAll('\n', '\n> ')}` : ''}`);
}
