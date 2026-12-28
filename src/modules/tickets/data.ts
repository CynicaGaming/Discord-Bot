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
    last_at        INTEGER NOT NULL,
    reminded_at    INTEGER,
    warned_at      INTEGER,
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
  CREATE TABLE IF NOT EXISTS ticket_block (
    guild_id TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    PRIMARY KEY (guild_id, user_id)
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
  last_at: number;
  reminded_at: number | null;
  warned_at: number | null;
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
    /** Forgets a ticket whose channel could not be created. */
    discard: (ticket: Ticket) => run('DELETE FROM ticket WHERE guild_id = ? AND number = ?', ticket.guild_id, ticket.number),

    open: (guildId: string) => many("SELECT * FROM ticket WHERE guild_id = ? AND status = 'open' AND channel_id IS NOT NULL ORDER BY number", guildId),
    /** Everything the automation has to look at, in every server. */
    live: () => many('SELECT * FROM ticket WHERE channel_id IS NOT NULL'),
    ofMember: (guildId: string, userId: string, typeId: string) =>
      many('SELECT * FROM ticket WHERE guild_id = ? AND opener_id = ? AND type_id = ? ORDER BY number DESC LIMIT 50', guildId, userId, typeId),
    since: (guildId: string, from: number) => many('SELECT * FROM ticket WHERE guild_id = ? AND opened_at >= ?', guildId, from),

    isBlocked: (guildId: string, userId: string) =>
      !!db.prepare('SELECT 1 FROM ticket_block WHERE guild_id = ? AND user_id = ?').get(guildId, userId),
    block: (guildId: string, userId: string) => run('INSERT OR IGNORE INTO ticket_block VALUES (?, ?)', guildId, userId) > 0,
    unblock: (guildId: string, userId: string) => run('DELETE FROM ticket_block WHERE guild_id = ? AND user_id = ?', guildId, userId) > 0,

    panels: (guildId: string) =>
      db.prepare('SELECT panel_id, channel_id, message_id FROM ticket_panel WHERE guild_id = ?').all(guildId) as unknown as PanelMessage[],
    savePanel: (guildId: string, p: PanelMessage) =>
      run('INSERT OR REPLACE INTO ticket_panel VALUES (?, ?, ?, ?)', guildId, p.panel_id, p.channel_id, p.message_id),
    forgetPanel: (guildId: string, panelId: string) => run('DELETE FROM ticket_panel WHERE guild_id = ? AND panel_id = ?', guildId, panelId),
  };
};
