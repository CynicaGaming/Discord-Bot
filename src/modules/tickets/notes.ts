// Notes that only administrators see. They are in a private thread of the ticket, which the member isn't in, and never in a transcript or an export.
import { ChannelType, type GuildMember, type Message, type PrivateThreadChannel } from 'discord.js';
import { fail } from '../../core/output.ts';
import { inTurn } from '../../core/turns.ts';
import { channelOf, typeOf, type Desk } from './channel.ts';
import { viewOf, type Said } from './content.ts';
import { tickets, type Ticket } from './data.ts';
import { requireHook, sendAs } from '../../core/hook.ts';
import { fetchAll, isWritten } from './transcript.ts';

export async function threadOf(desk: Desk, ticket: Ticket) {
  const thread = ticket.notes_id && (await channelOf(desk.guild, ticket)?.threads.fetch(ticket.notes_id).catch(() => null));
  return thread ? (thread as PrivateThreadChannel) : null;
}

/** The thread, made with the first note. Two first notes at once still get one. */
const openThread = (desk: Desk, ticket: Ticket) =>
  inTurn(`notes ${ticket.guild_id} ${ticket.number}`, async () => {
    const data = tickets(desk.store);
    const existing = await threadOf(desk, data.get(ticket.guild_id, ticket.number)!);
    if (existing) return existing;
    const thread = await channelOf(desk.guild, ticket)!.threads.create({ name: 'Administrator Notes', type: ChannelType.PrivateThread, invitable: false });
    data.update(ticket, { notes_id: thread.id });
    const { staff } = typeOf(desk.settings, ticket);
    // Mentioning a role is how Discord lets its members into a private thread.
    if (staff.length) await thread.send({ content: staff.map((id) => `<@&${id}>`).join(' '), allowedMentions: { roles: staff } });
    return thread as PrivateThreadChannel;
  });

export async function addNote(desk: Desk, ticket: Ticket, member: GuildMember, text: string, files: { attachment: Buffer; name: string }[] = []) {
  const channel = channelOf(desk.guild, ticket)!;
  // Before the thread is made, so that it never stays empty.
  requireHook(channel);
  const { id: threadId } = await openThread(desk, ticket);
  // Nobody is mentioned: it could let the ticket's member into the thread.
  const sent = await sendAs(member, channel, { ...(text && { content: text }), files, threadId, allowedMentions: { parse: [] } });
  tickets(desk.store).saveReply(sent.id, member.id);
  return sent;
}

// Until December 2026, the bot posted them itself, with the name in front.
const SIGNATURE = /^\*\*([^\n]{1,100}?):\*\* ?/;
/** What administrators wrote, there or through the bot. What the bot says by itself isn't a note. */
export function notesFrom(desk: Desk, ticket: Ticket, messages: Message[]): Said[] {
  const { replyBy } = tickets(desk.store);
  return viewOf(desk, ticket, messages.filter(isWritten), []).messages.flatMap((m): Said[] => {
    if (m.by !== 'bot') return [{ ...m, isNote: true }];
    const [signature, name] = SIGNATURE.exec(m.text) ?? [];
    if (!signature) return [];
    const writer = replyBy(m.id!);
    return [{ ...m, who: writer, isNote: true, by: 'member', text: m.text.slice(signature.length), name: (writer && desk.guild.members.cache.get(writer)?.user.username) || name }];
  });
}

/** All of them. A ticket never fails to close or open over its notes. */
export async function readNotes(desk: Desk, ticket: Ticket): Promise<Said[]> {
  try {
    const thread = await threadOf(desk, ticket);
    return thread ? notesFrom(desk, ticket, await fetchAll(thread)) : [];
  } catch (error) {
    fail('tickets', `Couldn't read the notes of ticket #${ticket.number} in ${desk.guild.name}`, error);
    return [];
  }
}
/** Among the messages, by when they were written. */
export const inOrder = (messages: Said[]) => messages.sort((a, b) => a.at - b.at);
