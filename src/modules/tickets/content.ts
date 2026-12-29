// What was written in a ticket, kept for the website after its channel is gone. Locked, like the text of messages in the log.
import type { Guild, Message } from 'discord.js';
import { named } from '../../core/log.ts';
import type { Store } from '../../core/store.ts';
import type { Ticket } from './data.ts';

export const contentTable = `
  CREATE TABLE IF NOT EXISTS ticket_content (
    guild_id TEXT NOT NULL,
    number   INTEGER NOT NULL,
    answers  BLOB,
    messages BLOB,
    PRIMARY KEY (guild_id, number)
  )`;

export interface Answered {
  question: string;
  answer: string;
}
export interface Said {
  at: number;
  name: string;
  /** Whether this bot wrote it, or another one. */
  by: 'member' | 'bot' | 'app';
  text: string;
  embeds?: { title?: string; description?: string; fields?: { name: string; value: string }[]; footer?: string }[];
  /** Names of files. Discord's links to them stop working, and the files themselves would take a lot of room. */
  files?: string[];
}

type Key = Pick<Ticket, 'guild_id' | 'number'>;
export const contents = ({ db, seal, unseal }: Store) => {
  const save = (what: 'answers' | 'messages', { guild_id, number }: Key, list: unknown[]) =>
    void db.prepare(`INSERT INTO ticket_content (guild_id, number, ${what}) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET ${what} = excluded.${what}`).run(guild_id, number, seal(JSON.stringify(list)));
  const open = (sealed: unknown) => JSON.parse(unseal(sealed as Uint8Array | null) ?? 'null');
  return {
    saveAnswers: (ticket: Key, answers: Answered[]) => save('answers', ticket, answers),
    saveMessages: (ticket: Key, messages: Said[]) => save('messages', ticket, messages),
    /** null: never saved, or no longer kept. */
    get(ticket: Key): { answers: Answered[] | null; messages: Said[] | null } {
      const found = db.prepare('SELECT answers, messages FROM ticket_content WHERE guild_id = ? AND number = ?').get(ticket.guild_id, ticket.number);
      return { answers: open(found?.answers ?? null), messages: open(found?.messages ?? null) };
    },
    guilds: () => (db.prepare('SELECT DISTINCT guild_id AS id FROM ticket_content').all() as { id: string }[]).map(({ id }) => id),
    /** Throws out what was written in tickets that closed before then. */
    prune: (guildId: string, before: number) =>
      db.prepare('DELETE FROM ticket_content WHERE guild_id = ?1 AND number IN (SELECT number FROM ticket WHERE guild_id = ?1 AND closed_at < ?2)').run(guildId, before).changes as number,
  };
};

/** The conversation without what the page shows anyway: the ticket's details, and the answers as the bot repeated them. */
export function conversationOf(guild: Guild, messages: Message[], ticket: Ticket, repeated: string[]): Said[] {
  // By their usernames, like whoever wrote it.
  const words = (text: string) => named(guild, text.replace(/<@!?(\d+)>/g, (mention, id: string) => {
    const user = guild.members.cache.get(id)?.user ?? guild.client.users.cache.get(id);
    return user ? `@${user.username}` : mention;
  }));
  return messages.filter((m) => m.id !== ticket.header_id && !(m.author.id === guild.client.user.id && repeated.includes(m.content))).map((m) => ({
    at: m.createdTimestamp,
    name: m.author.username,
    by: m.author.id === guild.client.user.id ? 'bot' : m.author.bot ? 'app' : 'member',
    text: m.content ? words(m.content) : m.stickers.size ? `[Sticker: ${m.stickers.first()!.name}]` : m.embeds.length || m.attachments.size ? '' : '[Text not available]',
    ...(m.embeds.length && {
      embeds: m.embeds.map((e) => ({
        ...(e.title && { title: words(e.title) }),
        ...(e.description && { description: words(e.description) }),
        ...(e.fields.length && { fields: e.fields.map((f) => ({ name: words(f.name), value: words(f.value) })) }),
        ...(e.footer?.text && { footer: e.footer.text }),
      })),
    }),
    ...(m.attachments.size && { files: [...m.attachments.values()].map((f) => f.name) }),
  }));
}

/** A message as plain text, for tables. */
export const textOf = ({ text, embeds = [], files = [] }: Said) =>
  [text, ...embeds.flatMap((e) => [e.title, e.description, ...(e.fields ?? []).map((f) => `${f.name}: ${f.value}`), e.footer]), ...files.map((name) => `[File: ${name}]`)].filter(Boolean).join('\n');
