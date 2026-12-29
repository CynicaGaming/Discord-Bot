import { MessageType, type Attachment, type Guild, type Message, type TextChannel } from 'discord.js';
import { minuteIn, nameOfZone } from '../../core/zone.ts';
import type { Ticket } from './data.ts';

// shortcut: the newest 5000 messages, raise it if a ticket ever gets longer.
const MAX_MESSAGES = 5000;
/** Discord takes 10 files and 10 MB per message. One of the files is the text; pictures beyond this are named only. */
const MAX_IMAGES = 9;
const MAX_IMAGE_TOTAL = 8 * 1024 * 1024;

export type File = { attachment: Buffer; name: string };

/** What people and bots wrote, the oldest first. */
export async function fetchAll(channel: TextChannel) {
  const all: Message[] = [];
  let before: string | undefined;
  while (all.length < MAX_MESSAGES) {
    const page = await channel.messages.fetch({ limit: 100, cache: false, ...(before && { before }) });
    if (!page.size) break;
    all.push(...page.values());
    before = page.lastKey();
    if (page.size < 100) break;
  }
  // Discord gives the newest first.
  return all.reverse().filter((m) => m.type === MessageType.Default || m.type === MessageType.Reply);
}

/** Discord's codes for people, roles, channels, emoji and times as words, without the marks for bold and small text. */
function readable(text: string, guild: Guild, zone: string) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^-# /gm, '')
    .replace(/<a?(:\w+:)\d+>/g, '$1')
    .replace(/<t:(\d{1,11})(?::\w)?>/g, (_, seconds: string) => minuteIn(zone, Number(seconds) * 1000))
    .replace(/<(@&|@!?|#)(\d+)>/g, (_, kind: string, id: string) => {
      const name =
        kind === '#' ? guild.channels.cache.get(id)?.name
        : kind === '@&' ? guild.roles.cache.get(id)?.name
        : (guild.members.cache.get(id)?.displayName ?? guild.client.users.cache.get(id)?.displayName);
      return `${kind === '#' ? '#' : '@'}${name ?? 'unknown'}`;
    });
}

/** Discord's links to files stop working after a while, so pictures are saved again next to the transcript. */
async function download(file: Attachment) {
  try {
    const response = await fetch(file.url, { signal: AbortSignal.timeout(15_000) });
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** The whole conversation as a text file, which Discord shows right in the chat, followed by its pictures. */
export async function makeTranscript(guild: Guild, channel: TextChannel, ticket: Ticket, zone: string, images = true, known?: Message[]): Promise<File[]> {
  const messages = known ?? (await fetchAll(channel));
  const pictures: File[] = [];
  let left = images ? MAX_IMAGE_TOTAL : 0;
  const rows: string[] = [];
  let unreadable = false;
  for (const message of messages) {
    const lines: string[] = [];
    if (message.content) lines.push(readable(message.content, guild, zone));
    for (const embed of message.embeds) {
      lines.push(...[embed.title, embed.description, ...embed.fields.map((f) => `${f.name}: ${f.value}`)].filter((l) => l != null).map((l) => readable(l, guild, zone)));
    }
    for (const file of message.attachments.values()) {
      const wanted = /^image\/(png|jpeg|gif|webp)$/.test(file.contentType ?? '') && file.size <= left && pictures.length < MAX_IMAGES;
      const attachment = wanted && (await download(file));
      if (attachment) {
        left -= attachment.length;
        const name = `${pictures.length + 1}-${file.name.replace(/^SPOILER_/, '')}`;
        pictures.push({ attachment, name: file.spoiler ? `SPOILER_${name}` : name });
        lines.push(`[Image: ${name}]`);
      } else lines.push(`[File, not saved: ${file.name}]`);
    }
    if (!lines.length) {
      if (message.stickers.size) lines.push(`[Sticker: ${message.stickers.first()!.name}]`);
      else {
        unreadable = true;
        lines.push('[Text not available]');
      }
    }
    const name = message.member?.displayName ?? message.author.displayName;
    // Indented, so nobody can write a message that passes for someone else's.
    rows.push(`${name}${message.author.bot ? ' (app)' : ''}, ${minuteIn(zone, message.createdTimestamp)}\n${lines.join('\n').replace(/^/gm, '    ')}`);
  }
  const details = [`${ticket.type_name} #${ticket.number}`, `Server: ${guild.name}`, `Opened by: ${ticket.opener_name}`, `Opened: ${minuteIn(zone, ticket.opened_at)}`];
  if (ticket.close_reason) details.push(`Reason for closing: ${ticket.close_reason}`);
  details.push(`Time zone: ${nameOfZone(zone)}`);
  if (unreadable) details.push("Some messages have no text because the bot can't read message content.");
  return [{ attachment: Buffer.from(`${[details.join('\n'), ...rows].join('\n\n')}\n`), name: `ticket-${ticket.number}.txt` }, ...pictures];
}
