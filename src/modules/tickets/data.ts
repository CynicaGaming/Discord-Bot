import type { Store } from '../../core/store.ts';

export const tables = `
  CREATE TABLE IF NOT EXISTS ticket (
    guild_id       TEXT NOT NULL,
    number         INTEGER NOT NULL,
    channel_id     TEXT,
    header_id      TEXT,
    notes_id       TEXT,
    type_id        TEXT NOT NULL,
    type_name      TEXT NOT NULL,
    opener_id      TEXT NOT NULL,
    opener_name    TEXT NOT NULL,
    added          TEXT NOT NULL DEFAULT '[]',
    claimed_by     TEXT,
    priority       TEXT NOT NULL DEFAULT 'normal',
    status         TEXT NOT NULL DEFAULT 'open',
    decision       TEXT,
    opened_at      INTEGER NOT NULL,
    first_reply_at INTEGER,
    waiting_since  INTEGER,
    last_at        INTEGER NOT NULL, -- No longer used, but older databases insist on it.
    reminded_at    INTEGER,
    closed_at      INTEGER,
    closed_by      TEXT,
    close_reason   TEXT,
    delete_at      INTEGER,
    rating         INTEGER,
    rating_comment TEXT,
    PRIMARY KEY (guild_id, number)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ticket_channel ON ticket (channel_id);
  CREATE INDEX IF NOT EXISTS ticket_status ON ticket (status);
  -- Usernames are kept for every module now.
  DROP TABLE IF EXISTS ticket_user;
  -- What the channel is called, or was before it was deleted.
  CREATE TABLE IF NOT EXISTS ticket_channel_name (
    guild_id TEXT NOT NULL,
    number   INTEGER NOT NULL,
    name     TEXT NOT NULL,
    PRIMARY KEY (guild_id, number)
  );
  -- When members were warned that their ticket closes. Gone once anyone writes.
  CREATE TABLE IF NOT EXISTS ticket_warning (
    guild_id TEXT NOT NULL,
    number   INTEGER NOT NULL,
    at       INTEGER NOT NULL,
    PRIMARY KEY (guild_id, number)
  );
  -- Who wrote a reply on the website. In Discord, a webhook posted it.
  CREATE TABLE IF NOT EXISTS ticket_reply (
    message_id TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ticket_panel (
    guild_id   TEXT NOT NULL,
    panel_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    PRIMARY KEY (guild_id, panel_id)
  )`;

export interface Ticket {
  guild_id: string;
  number: number;
  /** Null once the channel is gone. */
  channel_id: string | null;
  /** The message with the ticket's details and buttons. */
  header_id: string | null;
  /** The private thread with staff notes. */
  notes_id: string | null;
  type_id: string;
  type_name: string;
  opener_id: string;
  opener_name: string;
  /** JSON list of the members staff added. */
  added: string;
  claimed_by: string | null;
  priority: string;
  status: 'open' | 'closed';
  decision: 'approved' | 'denied' | null;
  opened_at: number;
  first_reply_at: number | null;
  /** When the member's oldest unanswered message was sent. Null when staff spoke last. */
  waiting_since: number | null;
  reminded_at: number | null;
  closed_at: number | null;
  closed_by: string | null;
  close_reason: string | null;
  delete_at: number | null;
  rating: number | null;
  rating_comment: string | null;
}

export interface PanelMessage {
  panel_id: string;
  channel_id: string;
  message_id: string;
}

export const tickets = ({ db }: Store) => {
  const one = (sql: string, ...values: (string | number)[]) => db.prepare(sql).get(...values) as unknown as Ticket | undefined;
  const many = (sql: string, ...values: (string | number)[]) => db.prepare(sql).all(...values) as unknown as Ticket[];
  const run = (sql: string, ...values: (string | number | null)[]) => db.prepare(sql).run(...values).changes as number;

  return {
    create(guildId: string, type: { id: string; name: string }, opener: { id: string; name: string }, now = Date.now()) {
      return one(
        `INSERT INTO ticket (guild_id, number, type_id, type_name, opener_id, opener_name, opened_at, last_at, waiting_since)
         VALUES (?1, (SELECT COALESCE(MAX(number), 0) + 1 FROM ticket WHERE guild_id = ?1), ?2, ?3, ?4, ?5, ?6, ?6, ?6)
         RETURNING *`,
        guildId, type.id, type.name, opener.id, opener.name, now,
      )!;
    },
    get: (guildId: string, number: number) => one('SELECT * FROM ticket WHERE guild_id = ? AND number = ?', guildId, number),
    inChannel: (channelId: string) => one('SELECT * FROM ticket WHERE channel_id = ?', channelId),
    /** Changes a ticket. With `unless`, only if that still holds, so two clicks at once can't both win. */
    update(ticket: Ticket, changes: Partial<Ticket>, expect: Partial<Ticket> = {}) {
      const set = Object.keys(changes).map((key) => `${key} = ?`).join(', ');
      const where = Object.keys(expect).map((key) => ` AND ${key} IS ?`).join('');
      const values = [...Object.values(changes), ticket.guild_id, ticket.number, ...Object.values(expect)];
      return run(`UPDATE ticket SET ${set} WHERE guild_id = ? AND number = ?${where}`, ...values) > 0;
    },
    /** Forgets a ticket: one whose channel could not be created, or that nobody needs anymore. The next new one follows the highest number that is left. */
    discard({ guild_id, number }: Ticket) {
      for (const table of ['ticket_channel_name', 'ticket_warning', 'ticket']) run(`DELETE FROM ${table} WHERE guild_id = ? AND number = ?`, guild_id, number);
    },
    forgetReplies: (messageIds: string[]) => run('DELETE FROM ticket_reply WHERE message_id IN (SELECT value FROM json_each(?))', JSON.stringify(messageIds)),

    open: (guildId: string) => many("SELECT * FROM ticket WHERE guild_id = ? AND status = 'open' AND channel_id IS NOT NULL ORDER BY number", guildId),
    /** Everything the automation has to look at, in every server. */
    live: () => many('SELECT * FROM ticket WHERE channel_id IS NOT NULL'),
    ofMember: (guildId: string, userId: string) =>
      many('SELECT * FROM ticket WHERE guild_id = ? AND opener_id = ? ORDER BY number DESC LIMIT 200', guildId, userId),
    since: (guildId: string, from: number) => many('SELECT * FROM ticket WHERE guild_id = ? AND opened_at >= ?', guildId, from),

    saveChannelName: ({ guild_id, number }: Ticket, name: string) =>
      run('INSERT INTO ticket_channel_name VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET name = excluded.name WHERE name != excluded.name', guild_id, number, name),
    channelName: ({ guild_id, number }: Ticket) => db.prepare('SELECT name FROM ticket_channel_name WHERE guild_id = ? AND number = ?').get(guild_id, number)?.name as string | undefined,

    warnedAt: ({ guild_id, number }: Ticket) => db.prepare('SELECT at FROM ticket_warning WHERE guild_id = ? AND number = ?').get(guild_id, number)?.at as number | undefined,
    setWarned: ({ guild_id, number }: Ticket, at: number) => run('INSERT OR REPLACE INTO ticket_warning VALUES (?, ?, ?)', guild_id, number, at),
    forgetWarning: ({ guild_id, number }: Ticket) => run('DELETE FROM ticket_warning WHERE guild_id = ? AND number = ?', guild_id, number),

    saveReply: (messageId: string, userId: string) => run('INSERT OR REPLACE INTO ticket_reply VALUES (?, ?)', messageId, userId),
    replyBy: (messageId: string) => db.prepare('SELECT user_id FROM ticket_reply WHERE message_id = ?').get(messageId)?.user_id as string | undefined,

    panels: (guildId: string) =>
      db.prepare('SELECT panel_id, channel_id, message_id FROM ticket_panel WHERE guild_id = ?').all(guildId) as unknown as PanelMessage[],
    savePanel: (guildId: string, p: PanelMessage) =>
      run('INSERT OR REPLACE INTO ticket_panel VALUES (?, ?, ?, ?)', guildId, p.panel_id, p.channel_id, p.message_id),
    forgetPanel: (guildId: string, panelId: string) => run('DELETE FROM ticket_panel WHERE guild_id = ? AND panel_id = ?', guildId, panelId),
  };
};
