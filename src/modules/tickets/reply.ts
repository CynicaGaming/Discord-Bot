// The conversation of an open ticket on the website, and replies from there. They carry the name and picture of whoever wrote them.
import { PermissionFlagsBits, type GuildMember, type Message, type TextChannel, type Webhook } from 'discord.js';
import { HttpError } from '../../core/http.ts';
import { staffReplied } from './actions.ts';
import { channelOf, type Desk } from './channel.ts';
import { contents, viewOf, type Said } from './content.ts';
import { tickets, type Ticket } from './data.ts';
import { fetchAll, isWritten } from './transcript.ts';

// shortcut: the newest 1000 messages, load older ones on demand if open tickets ever get longer.
const MOST = 1000;
const newest = (ids: (string | null | undefined)[]) => ids.reduce<string>((a, b) => (b && BigInt(b) > BigInt(a) ? b : a), '0');

/** last: up to where it was read. null: the channel is gone, or closed to the bot. */
export async function liveConversation(desk: Desk, ticket: Ticket) {
  const channel = channelOf(desk.guild, ticket);
  if (!channel) return null;
  const last = channel.lastMessageId;
  const found = await fetchAll(channel, MOST).catch(() => null);
  return found && { ...viewOf(desk, ticket, found, contents(desk.store).get(ticket).answers ?? []), last: newest([last, found.at(-1)?.id]) };
}

/** What was written after that. Discord is only asked when there is something new. */
export async function newMessages(desk: Desk, ticket: Ticket, after: string): Promise<{ messages: Said[]; last: string }> {
  const channel = channelOf(desk.guild, ticket);
  const last = channel?.lastMessageId;
  if (!channel || !last || !/^\d{1,20}$/.test(after) || BigInt(last) <= BigInt(after)) return { messages: [], last: after };
  const found = [...(await channel.messages.fetch({ after, limit: 100, cache: false })).values()].reverse();
  const { messages } = viewOf(desk, ticket, found.filter(isWritten), []);
  return { messages, last: newest([found.at(-1)?.id, found.length < 100 ? last : null, after]) };
}

const hooks = new Map<string, Promise<Webhook>>();
function hookOf(channel: TextChannel) {
  const known = hooks.get(channel.id);
  if (known) return known;
  const me = channel.client.user.id;
  const found = channel.fetchWebhooks().then((all) => all.find((hook) => hook.owner?.id === me && !!hook.token) ?? channel.createWebhook({ name: 'Ticket Replies' }));
  hooks.set(channel.id, found);
  found.catch(() => hooks.delete(channel.id));
  return found;
}

export async function reply(desk: Desk, ticket: Ticket, member: GuildMember, text: unknown) {
  const content = typeof text === 'string' ? text.trim() : '';
  if (!content || content.length > 2000) throw new HttpError(400, 'Enter a reply of up to 2,000 characters.');
  const channel = channelOf(desk.guild, ticket);
  if (ticket.status !== 'open' || !channel) throw new HttpError(409, 'This ticket is closed.');
  if (!channel.permissionsFor(desk.guild.members.me!)?.has(PermissionFlagsBits.ManageWebhooks)) throw new HttpError(403, 'The bot needs the Manage Webhooks permission to post replies.');
  const send = async (): Promise<Message> => (await hookOf(channel)).send({
    content,
    // Discord refuses names with these in them.
    username: /discord|clyde/i.test(member.displayName) ? 'Administrator' : member.displayName.slice(0, 80),
    avatarURL: member.displayAvatarURL({ extension: 'png', size: 256 }),
    allowedMentions: { parse: ['users'] },
  });
  const sent = await send().catch((error) => {
    // Someone deleted it in the channel's settings.
    if (error?.code !== 10015) throw error;
    hooks.delete(channel.id);
    return send();
  });
  tickets(desk.store).saveReply(sent.id, member.id);
  if (member.id !== ticket.opener_id) staffReplied(desk, ticket, sent.createdTimestamp);
  return viewOf(desk, ticket, [sent], []).messages;
}
/** Its webhook goes with the channel. */
export const forgetHook = (channelId: string) => void hooks.delete(channelId);
