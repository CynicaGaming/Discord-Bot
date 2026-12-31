// What was written in a ticket, kept for the website after its channel is gone. Locked, like the text of messages in the log.
import type { Attachment, Guild, Message } from 'discord.js';
import { named } from '../../core/log.ts';
import type { Store } from '../../core/store.ts';
import { tickets, type Ticket } from './data.ts';
import { answerMessages } from './open.ts';

export const contentTable = `
  CREATE TABLE IF NOT EXISTS ticket_content (
    guild_id TEXT NOT NULL,
    number   INTEGER NOT NULL,
    answers  BLOB,
    messages BLOB,
    PRIMARY KEY (guild_id, number)
  )`;

/** Whether it was saved shows on the disk. */
export interface FileInfo {
  id: string;
  name: string;
  type: string;
  size: number;
  width?: number;
  height?: number;
  /** Where Discord has it, for as long as the channel is there. Never saved. */
  url?: string;
}
export interface Answered {
  question: string;
  answer: string;
  files?: FileInfo[];
}
export interface Said {
  id?: string;
  /** Hidden from the member, so it is left out of transcripts and exports. */
  isNote?: true;
  at: number;
  name: string;
  /** Their ID, for their picture. Missing for webhooks, and in tickets that closed before January 2027. */
  who?: string;
  /** Only for webhooks, which have one for each message and can't be looked up later. */
  picture?: string;
  /** Whether this bot wrote it, or another one. */
  by: 'member' | 'bot' | 'app';
  text: string;
  embeds?: { title?: string; description?: string; fields?: { name: string; value: string }[]; footer?: string }[];
  /** Only names in tickets that were closed before files were saved. */
  files?: (FileInfo | string)[];
}

export const PICTURE = { extension: 'png', size: 128, forceStatic: true } as const;

type Key = Pick<Ticket, 'guild_id' | 'number'>;
export const contents = ({ db, seal, unseal, files }: Store) => {
  const save = (what: 'answers' | 'messages', { guild_id, number }: Key, list: unknown[]) =>
    void db.prepare(`INSERT INTO ticket_content (guild_id, number, ${what}) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET ${what} = excluded.${what}`).run(guild_id, number, seal(JSON.stringify(list, (key, value) => (key === 'url' ? undefined : value))));
  const open = (sealed: unknown) => JSON.parse(unseal(sealed as Uint8Array | null) ?? 'null');
  const drop = (guildId: string, number: number) => {
    files.drop([guildId, String(number)]);
    db.prepare('DELETE FROM ticket_content WHERE guild_id = ? AND number = ?').run(guildId, number);
  };
  return {
    drop,
    saveAnswers: (ticket: Key, answers: Answered[]) => save('answers', ticket, answers),
    saveMessages: (ticket: Key, messages: Said[]) => save('messages', ticket, messages),
    /** null: never saved, or no longer kept. */
    get(ticket: Key): { answers: Answered[] | null; messages: Said[] | null } {
      const found = db.prepare('SELECT answers, messages FROM ticket_content WHERE guild_id = ? AND number = ?').get(ticket.guild_id, ticket.number);
      return { answers: open(found?.answers ?? null), messages: open(found?.messages ?? null) };
    },
    guilds: () => (db.prepare('SELECT DISTINCT guild_id AS id FROM ticket_content').all() as { id: string }[]).map(({ id }) => id),
    /** Throws out what was written in tickets that closed before then, and their files. Returns how many. */
    prune(guildId: string, before: number) {
      const old = db.prepare('SELECT number FROM ticket_content WHERE guild_id = ?1 AND number IN (SELECT number FROM ticket WHERE guild_id = ?1 AND closed_at < ?2)').all(guildId, before) as { number: number }[];
      for (const { number } of old) drop(guildId, number);
      return old.length;
    },
  };
};

const infoOf = ({ id, name, contentType, size, width, height, url }: Attachment): FileInfo => ({ id, name, type: contentType ?? '', size, ...(width && height && { width, height }), url });
const FILE_LINE = /^\[File: .+\]$/gm;
/** The files next to the questions they answer. null: they don't add up, such as after one was too large. */
function place(answers: Answered[], files: FileInfo[]): Answered[] | null {
  const counts = answers.map((a) => a.files?.length ?? a.answer.match(FILE_LINE)?.length ?? 0);
  if (counts.reduce((a, b) => a + b, 0) !== files.length) return null;
  let at = 0;
  return answers.map((a, i) => (counts[i] ? { ...a, answer: a.answer.replace(FILE_LINE, '').trim(), files: files.slice(at, (at += counts[i])) } : a));
}

/** The conversation without what the page shows anyway: the ticket's details, and the answers as the bot repeated them. */
export function viewOf({ guild, store }: { guild: Guild; store: Store }, ticket: Ticket, messages: Message[], known: Answered[]): { answers: Answered[]; messages: Said[] } {
  const userOf = (id: string) => guild.members.cache.get(id)?.user ?? guild.client.users.cache.get(id);
  // By their usernames, like whoever wrote it.
  const words = (text: string) => named(guild, text.replace(/<@!?(\d+)>/g, (mention, id: string) => (userOf(id) ? `@${userOf(id)!.username}` : mention)));
  const isBot = (m: Message) => m.author.id === guild.client.user.id;
  const repeated = answerMessages(known.map((a) => ({ label: a.question, text: a.answer })));
  // The bot posts the files of a form without a word.
  const filed = messages.filter((m) => isBot(m) && !m.content && !m.embeds.length && m.attachments.size);
  const answers = place(known, filed.flatMap((m) => [...m.attachments.values()].map(infoOf)));
  const shown = messages.filter((m) => m.id !== ticket.header_id && !(isBot(m) && repeated.includes(m.content)) && !(answers && filed.includes(m)));
  return {
    answers: answers ?? known,
    messages: shown.map((m) => {
      const writer = m.webhookId ? tickets(store).replyBy(m.id) : undefined;
      return {
        id: m.id,
        at: m.createdTimestamp,
        name: (writer && userOf(writer)?.username) || m.author.username,
        // What was written on the website has someone behind it. Other webhooks are nobody.
        ...(writer || !m.webhookId ? { who: writer ?? m.author.id } : { picture: m.author.displayAvatarURL(PICTURE) }),
        by: isBot(m) ? 'bot' : m.author.bot && !writer ? 'app' : 'member',
        text: m.content ? words(m.content) : m.stickers.size ? `[Sticker: ${m.stickers.first()!.name}]` : m.embeds.length || m.attachments.size ? '' : '[Text not available]',
        ...(m.embeds.length && {
          embeds: m.embeds.map((e) => ({
            ...(e.title && { title: words(e.title) }),
            ...(e.description && { description: words(e.description) }),
            ...(e.fields.length && { fields: e.fields.map((f) => ({ name: words(f.name), value: words(f.value) })) }),
            ...(e.footer?.text && { footer: e.footer.text }),
          })),
        }),
        ...(m.attachments.size && { files: [...m.attachments.values()].map(infoOf) }),
      };
    }),
  };
}
export const filesOf = ({ answers, messages }: { answers: Answered[] | null; messages: Said[] | null }) =>
  [...(answers ?? []), ...(messages ?? [])].flatMap((x) => x.files ?? []).filter((f) => typeof f !== 'string');

const fileLines = (files: (FileInfo | string)[] = []) => files.map((f) => `[File: ${typeof f === 'string' ? f : f.name}]`);
export const answerText = ({ answer, files }: Answered) => [answer, ...fileLines(files)].filter(Boolean).join('\n');
/** A message as plain text, for tables. */
export const textOf = ({ text, embeds = [], files }: Said) =>
  [text, ...embeds.flatMap((e) => [e.title, e.description, ...(e.fields ?? []).map((f) => `${f.name}: ${f.value}`), e.footer]), ...fileLines(files)].filter(Boolean).join('\n');
