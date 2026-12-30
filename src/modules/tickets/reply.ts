// The conversation of an open ticket on the website, and replies from there. They carry the name and picture of whoever wrote them.
import { GuildPremiumTier, PermissionFlagsBits, type Guild, type GuildMember, type Message, type PrivateThreadChannel, type TextChannel, type Webhook } from 'discord.js';
import { HttpError } from '../../core/http.ts';
import { staffReplied } from './actions.ts';
import { channelOf, type Desk } from './channel.ts';
import { contents, viewOf } from './content.ts';
import { tickets, type Ticket } from './data.ts';
import { addNote, inOrder, notesFrom, readNotes, roomFor, threadOf } from './notes.ts';
import { fetchAll, isWritten } from './transcript.ts';

// shortcut: the newest 1000 messages, load older ones on demand if open tickets ever get longer.
const MOST = 1000;
const newest = (ids: (string | null | undefined)[]) => ids.reduce<string>((a, b) => (b && BigInt(b) > BigInt(a) ? b : a), '0');

/** last: up to where it was read. null: the channel is gone, or closed to the bot. */
export async function liveConversation(desk: Desk, ticket: Ticket) {
  const channel = channelOf(desk.guild, ticket);
  if (!channel) return null;
  const last = channel.lastMessageId;
  const [found, notes] = await Promise.all([fetchAll(channel, MOST).catch(() => null), readNotes(desk, ticket)]);
  if (!found) return null;
  const { answers, messages } = viewOf(desk, ticket, found, contents(desk.store).get(ticket).answers ?? []);
  return { answers, messages: inOrder([...messages, ...notes]), last: newest([last, found.at(-1)?.id]), lastNote: newest([notes.at(-1)?.id]) };
}

/** What was written in there after that. Discord is only asked when there is something new. */
async function since(channel: TextChannel | PrivateThreadChannel | null | undefined, after: string) {
  const last = channel?.lastMessageId;
  if (!channel || !last || !/^\d{1,20}$/.test(after) || BigInt(last) <= BigInt(after)) return { found: [], last: after };
  const found: Message[] = [...(await channel.messages.fetch({ after, limit: 100, cache: false })).values()].reverse();
  return { found: found.filter(isWritten), last: newest([found.at(-1)?.id, found.length < 100 ? last : null, after]) };
}
/** after and afterNote: up to where the page has read the channel, and the notes. */
export async function newMessages(desk: Desk, ticket: Ticket, after: string, afterNote: string) {
  const [talk, notes] = await Promise.all([since(channelOf(desk.guild, ticket), after), threadOf(desk, ticket).then((thread) => since(thread, afterNote))]);
  return { messages: inOrder([...viewOf(desk, ticket, talk.found, []).messages, ...notesFrom(desk, ticket, notes.found)]), last: talk.last, lastNote: notes.last };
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
type Read = (most: number) => Promise<FormData>;
/** What someone typed and attached on the website. */
async function readForm(desk: Desk, read: Read, longest: number) {
  const { each, all } = limitsOf(desk.guild);
  // The text and what stands between the files take some room too.
  const form = await read(all + MB);
  // Browsers send every new line of a form as two characters.
  const content = String(form.get('text') ?? '').replace(/\r\n/g, '\n').trim();
  const uploads = form.getAll('files').filter((f) => typeof f !== 'string');
  if (!content && !uploads.length) throw new HttpError(400, 'Enter a text or attach a file.');
  if (content.length > longest) throw new HttpError(400, `Enter up to ${longest.toLocaleString('en-US')} characters.`);
  if (uploads.length > MOST_FILES) throw new HttpError(400, `Attach up to ${MOST_FILES} files.`);
  const large = uploads.find((f) => f.size > each);
  if (large) throw new HttpError(413, `${large.name} is larger than ${each / MB} MB.`);
  const files = await Promise.all(uploads.map(async (f) => ({ attachment: Buffer.from(await f.arrayBuffer()), name: f.name || 'file' })));
  return { content, files };
}
const channelToWrite = (desk: Desk, ticket: Ticket) => {
  const channel = channelOf(desk.guild, ticket);
  if (ticket.status !== 'open' || !channel) throw new HttpError(409, 'This ticket is closed.');
  return channel;
};
/** Discord's limits change now and then. */
function tooLarge(error: any): never {
  if (error?.code === 40005 || error?.status === 413) throw new HttpError(413, 'Discord rejected the files because they are too large.');
  throw error;
}

/** Only for those who handle the ticket. */
export async function writeNote(desk: Desk, ticket: Ticket, member: GuildMember, read: Read) {
  channelToWrite(desk, ticket);
  const { content, files } = await readForm(desk, read, roomFor(member));
  return notesFrom(desk, ticket, [await addNote(desk, ticket, member, content, files).catch(tooLarge)]);
}

export async function reply(desk: Desk, ticket: Ticket, member: GuildMember, read: Read) {
  const channel = channelToWrite(desk, ticket);
  if (!channel.permissionsFor(desk.guild.members.me!)?.has(PermissionFlagsBits.ManageWebhooks)) throw new HttpError(403, 'The bot needs the Manage Webhooks permission to post replies.');
  const { content, files } = await readForm(desk, read, 2000);
  const send = async (): Promise<Message> => (await hookOf(channel)).send({
    ...(content && { content }),
    files,
    // Discord refuses names with these in them.
    username: /discord|clyde/i.test(member.displayName) ? 'Administrator' : member.displayName.slice(0, 80),
    avatarURL: member.displayAvatarURL({ extension: 'png', size: 256 }),
    allowedMentions: { parse: ['users'] },
  });
  const sent = await send().catch((error) => {
    // Someone deleted it in the channel's settings.
    if (error?.code !== 10015) return tooLarge(error);
    hooks.delete(channel.id);
    return send();
  });
  tickets(desk.store).saveReply(sent.id, member.id);
  if (member.id !== ticket.opener_id) staffReplied(desk, ticket, sent.createdTimestamp);
  return viewOf(desk, ticket, [sent], []).messages;
}
/** Its webhook goes with the channel. */
export const forgetHook = (channelId: string) => void hooks.delete(channelId);
