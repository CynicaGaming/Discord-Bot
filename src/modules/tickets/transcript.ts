import { MessageType, type Attachment, type Guild, type Message, type TextChannel } from 'discord.js';
import type { Ticket } from './data.ts';

// shortcut: the newest 5000 messages, raise it if a ticket ever gets longer.
const MAX_MESSAGES = 5000;
/** Discord accepts files up to 10 MB. Pictures are kept until this much is used, the rest are named only. */
const MAX_IMAGE_TOTAL = 6 * 1024 * 1024;
const MAX_IMAGE = 3 * 1024 * 1024;

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function fetchAll(channel: TextChannel) {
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
  return all.reverse();
}

/** Turns mentions into names, and shows bold text, quotes and small print. The result is safe to put in a page. */
function render(text: string, guild: Guild) {
  const formatted = escape(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^&#62; (.*)$/gm, '<q>$1</q>')
    .replace(/^-# (.*)$/gm, '<small>$1</small>');
  return formatted.replace(/&#60;(@&#38;|@!?|#)(\d+)&#62;/g, (_, kind: string, id: string) => {
    const name =
      kind === '#' ? guild.channels.cache.get(id)?.name
      : kind === '@&#38;' ? guild.roles.cache.get(id)?.name
      : (guild.members.cache.get(id)?.displayName ?? guild.client.users.cache.get(id)?.displayName);
    return `<b>${kind === '#' ? '#' : '@'}${escape(name ?? 'unknown')}</b>`;
  });
}

/** Discord's links to files stop working after a while, so pictures are copied into the transcript. */
async function picture(file: Attachment, budget: { left: number }) {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.contentType ?? '') || file.size > Math.min(MAX_IMAGE, budget.left)) return null;
  budget.left -= file.size;
  try {
    const response = await fetch(file.url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return null;
    return `data:${file.contentType};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}

/** The whole conversation as one page that opens anywhere and loads nothing from the internet. */
export async function makeTranscript(guild: Guild, channel: TextChannel, ticket: Ticket, images = true) {
  const messages = (await fetchAll(channel)).filter((m) => m.type === MessageType.Default || m.type === MessageType.Reply);
  const budget = { left: images ? MAX_IMAGE_TOTAL : 0 };
  const time = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  const rows: string[] = [];
  let unreadable = false;
  for (const message of messages) {
    const parts: string[] = [];
    if (message.content) parts.push(`<p>${render(message.content, guild)}</p>`);
    for (const embed of message.embeds) {
      const lines = [embed.title, embed.description, ...embed.fields.map((f) => `${f.name}: ${f.value}`)].filter((l) => l != null);
      if (lines.length) parts.push(`<blockquote>${lines.map((l) => render(l, guild)).join('\n')}</blockquote>`);
    }
    for (const file of message.attachments.values()) {
      const data = await picture(file, budget);
      parts.push(data ? `<img src="${data}" alt="${escape(file.name)}">` : `<p>File: ${escape(file.name)}</p>`);
    }
    if (!parts.length) {
      if (message.stickers.size) parts.push(`<p>Sticker: ${escape(message.stickers.first()!.name)}</p>`);
      else unreadable = true;
    }
    const name = message.member?.displayName ?? message.author.displayName;
    rows.push(
      `<article><h2>${escape(name)}${message.author.bot ? ' <i>app</i>' : ''} <time>${time(message.createdTimestamp)}</time></h2>${parts.join('') || '<p><i>Text not available</i></p>'}</article>`,
    );
  }
  const title = escape(`${ticket.type_name} #${ticket.number}`);
  const details = [`Server: ${guild.name}`, `Opened by: ${ticket.opener_name}`, `Opened: ${time(ticket.opened_at)} UTC`];
  if (ticket.close_reason) details.push(`Reason for closing: ${ticket.close_reason}`);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${title}</title>
<style>body{margin:0 auto;max-width:760px;padding:24px 16px;background:#313338;color:#dbdee1;font:16px/1.45 system-ui,sans-serif}h1{color:#fff}h2{margin:0;font-size:1rem;color:#fff}
time{margin-left:6px;font-size:.8rem;font-weight:400;color:#a5abb3}i{color:#a5abb3;font-weight:400}article{padding:10px 0;border-top:1px solid #45474e}p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}
blockquote{margin:4px 0;padding:8px 12px;border-left:4px solid #5b7b88;background:#2b2d31;white-space:pre-wrap;overflow-wrap:anywhere}img{display:block;max-width:100%;margin:6px 0;border-radius:6px}b{color:#c9cdfb}strong{color:#fff}q{quotes:none;display:inline-block;padding-left:10px;border-left:3px solid #5b7b88}small{color:#a5abb3}</style></head>
<body><h1>${title}</h1><p>${details.map(escape).join('\n')}</p>${unreadable ? "<p><i>Some messages have no text because the bot isn't allowed to read messages.</i></p>" : ''}${rows.join('\n')}<p><i>Times are in UTC.</i></p></body></html>`;
  return { attachment: Buffer.from(html), name: `ticket-${ticket.number}.html` };
}
