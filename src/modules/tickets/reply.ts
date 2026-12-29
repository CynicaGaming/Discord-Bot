// The conversation of an open ticket on the website, and replies from there. They carry the name and picture of whoever wrote them.
import { GuildPremiumTier, PermissionFlagsBits, type Guild, type GuildMember, type Message, type TextChannel, type Webhook } from 'discord.js';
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

const MB = 1024 * 1024;
const MOST_FILES = 10;
/** What Discord takes in a message here. each: per file, from how much the server is boosted. all: so that it fits in memory, and through a tunnel. */
export const limitsOf = ({ premiumTier }: Guild) => ({ files: MOST_FILES, each: (premiumTier === GuildPremiumTier.Tier3 ? 100 : premiumTier === GuildPremiumTier.Tier2 ? 50 : 20) * MB, all: 100 * MB });

/** read: gets the form, up to so many bytes. */
export async function reply(desk: Desk, ticket: Ticket, member: GuildMember, read: (most: number) => Promise<FormData>) {
  const channel = channelOf(desk.guild, ticket);
  if (ticket.status !== 'open' || !channel) throw new HttpError(409, 'This ticket is closed.');
  if (!channel.permissionsFor(desk.guild.members.me!)?.has(PermissionFlagsBits.ManageWebhooks)) throw new HttpError(403, 'The bot needs the Manage Webhooks permission to post replies.');
  const { each, all } = limitsOf(desk.guild);
  // The text and what stands between the files take some room too.
  const form = await read(all + MB);
  const content = String(form.get('text') ?? '').trim();
  const uploads = form.getAll('files').filter((f) => typeof f !== 'string');
  if (!content && !uploads.length) throw new HttpError(400, 'Enter a reply or attach a file.');
  if (content.length > 2000) throw new HttpError(400, 'Replies can have up to 2,000 characters.');
  if (uploads.length > MOST_FILES) throw new HttpError(400, `Attach up to ${MOST_FILES} files.`);
  const large = uploads.find((f) => f.size > each);
  if (large) throw new HttpError(413, `${large.name} is larger than ${each / MB} MB.`);
  const files = await Promise.all(uploads.map(async (f) => ({ attachment: Buffer.from(await f.arrayBuffer()), name: f.name || 'file' })));
  const send = async (): Promise<Message> => (await hookOf(channel)).send({
    ...(content && { content }),
    files,
    // Discord refuses names with these in them.
    username: /discord|clyde/i.test(member.displayName) ? 'Administrator' : member.displayName.slice(0, 80),
    avatarURL: member.displayAvatarURL({ extension: 'png', size: 256 }),
    allowedMentions: { parse: ['users'] },
  });
  const sent = await send().catch((error) => {
    // Its limits change now and then.
    if (error?.code === 40005 || error?.status === 413) throw new HttpError(413, 'Discord rejected the files because they are too large.');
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
