// The Tickets page on the website: every ticket, what was written in it, and everything as files.
import { setTimeout as sleep } from 'node:timers/promises';
import type { Guild, GuildMember } from 'discord.js';
import { isAdmin } from '../../core/dashboard.ts';
import { Download, isDialect, links, toCsv, toSql, type Column, type Row, type Table } from '../../core/export.ts';
import { HttpError } from '../../core/http.ts';
import { log } from '../../core/log.ts';
import { fail } from '../../core/output.ts';
import type { PageRequest } from '../../core/module.ts';
import { DAY } from '../../core/time.ts';
import { dayIn, zoneOf } from '../../core/zone.ts';
import { claim, close, isTold, remove, reopen, unclaim } from './actions.ts';
import { channelOf, isStaff, names as variables, note, typeOf, type Desk } from './channel.ts';
import { fill } from '../../core/fill.ts';
import { answerText, contents, filesOf, textOf, type Answered, type FileInfo, type Said } from './content.ts';
import type { Ticket } from './data.ts';
import { placeOf, whenKept } from './keep.ts';
import { limitsOf, liveConversation, newMessages, reply } from './reply.ts';
import { allTypes } from './settings.ts';
import { savedTranscript } from './transcript.ts';

const TAKE = 50;
/** How long the website waits for a ticket to close. */
const PATIENCE = 8000;
const NAMES = { status: { open: 'Open', closed: 'Closed' }, priority: { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }, decision: { approved: 'Approved', denied: 'Rejected' } } as const;

/** The types whose tickets someone handles. null: all of them, and those of types that are gone. */
const typesOf = (desk: Desk, member: GuildMember) => (isAdmin(member) ? null : allTypes(desk.settings).filter((type) => isStaff(member, type)).map(({ id }) => id));
export const mayOpen = (desk: Desk, member: GuildMember) => typesOf(desk, member)?.length !== 0;

/** Which tickets, as SQL. Whoever may only see some types never gets past that. */
function pick(guildId: string, types: string[] | null, query: URLSearchParams) {
  const parts = ['guild_id = ?'];
  const values: (string | number)[] = [guildId];
  const among = (column: string, list: string[]) => {
    parts.push(`${column} IN (SELECT value FROM json_each(?))`);
    values.push(JSON.stringify(list));
  };
  const list = (name: string) => query.get(name)?.split(',').filter(Boolean).slice(0, 100) ?? [];
  if (types) among('type_id', types);
  for (const [name, column] of [['status', 'COALESCE(decision, status)'], ['type', 'type_id']]) if (list(name).length) among(column, list(name));
  // none: those that nobody took.
  if (list('assigned').length) among("COALESCE(claimed_by, 'none')", list('assigned'));
  const days = Number(query.get('days'));
  if (days > 0) (parts.push('opened_at >= ?'), values.push(Date.now() - days * DAY));
  const search = query.get('q')?.trim().slice(0, 100);
  if (search) {
    const number = /^#?(\d{1,9})$/.exec(search)?.[1];
    parts.push(`(number = ? OR opener_id IN (SELECT id FROM ticket_user WHERE username LIKE ? ESCAPE '\\') OR ${['opener_name', 'type_name', 'close_reason', 'rating_comment'].map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    values.push(number ? Number(number) : -1, ...Array(5).fill(`%${search.replace(/[\\%_]/g, '\\$&')}%`));
  }
  return { where: parts.join(' AND '), values };
}

/** Usernames by id, since the names that members show change often. Those the bot never saw are asked for, but only so many at once. */
async function namesOf({ guild, store: { db } }: Desk, ids: (string | null)[]) {
  const known = db.prepare('SELECT username FROM ticket_user WHERE id = ?');
  const keep = db.prepare('INSERT INTO ticket_user VALUES (?, ?) ON CONFLICT DO UPDATE SET username = excluded.username');
  const names = new Map<string, string>();
  const unknown: string[] = [];
  for (const id of new Set(ids)) {
    if (!id) continue;
    const before = known.get(id)?.username as string | undefined;
    const name = (guild.members.cache.get(id)?.user ?? guild.client.users.cache.get(id))?.username ?? before;
    if (!name) unknown.push(id);
    else if (names.set(id, name) && name !== before) keep.run(id, name);
  }
  await Promise.all(unknown.slice(0, 50).map(async (id) => {
    const user = await guild.client.users.fetch(id).catch(() => null);
    if (user) (names.set(id, user.username), keep.run(id, user.username));
  }));
  return names;
}
type Names = Awaited<ReturnType<typeof namesOf>>;
const nameOf = (names: Names, id: string | null) => (id ? (names.get(id) ?? id) : null);

const sumUp = (ticket: Ticket, names: Names) => ({
  number: ticket.number, type: ticket.type_name, status: ticket.status, priority: ticket.priority, decision: ticket.decision,
  member: names.get(ticket.opener_id) ?? ticket.opener_name, assigned: nameOf(names, ticket.claimed_by), openedAt: ticket.opened_at, closedAt: ticket.closed_at, rating: ticket.rating,
});

export async function answer(desk: Desk, request: PageRequest): Promise<unknown> {
  const { guild, store } = desk;
  const { member, method, path: [first, action, id], query } = request;
  const types = typesOf(desk, member);
  const { db } = store;
  if (first === 'export' || first === 'link') {
    if (!isAdmin(member)) throw new HttpError(403, 'Only administrators can export tickets.');
    return first === 'link' ? changeLink(desk, request, action) : exportAs(desk, member, query);
  }
  const isChange = action === 'reply' || action === 'do';
  if (method !== (isChange ? 'POST' : 'GET')) throw new HttpError(404, 'Not found.');

  if (first) {
    const scope = pick(guild.id, types, new URLSearchParams());
    const ticket = db.prepare(`SELECT * FROM ticket WHERE ${scope.where} AND number = ?`).get(...scope.values, Number(first) || 0) as unknown as Ticket | undefined;
    if (!ticket) throw new HttpError(404, 'Not found.');
    const saved = contents(store).get(ticket);
    if (action === 'file') return sendFile(desk, ticket, filesOf(saved).find((f) => f.id === id));
    if (action === 'reply') return { messages: showFiles(desk, ticket, await reply(desk, ticket, member, request.form)) };
    if (action === 'do') {
      const { what, reason } = await request.body();
      await act(desk, ticket, member, what, typeof reason === 'string' ? reason.trim().slice(0, 500) : '');
      return {};
    }
    if (action === 'new') {
      const { messages, last } = await newMessages(desk, ticket, query.get('after') ?? '');
      return { status: ticket.status, claimedBy: ticket.claimed_by, messages: showFiles(desk, ticket, messages), last };
    }
    const names = await namesOf(desk, [ticket.opener_id, ticket.claimed_by, ticket.closed_by]);
    if (action === 'transcript') {
      if (!saved.messages) throw new HttpError(404, 'Not found.');
      log(store, guild, 'tickets', { title: 'Transcript Downloaded', action: `${ticket.type_name} #${ticket.number}`, who: member });
      return new Download(`ticket-${ticket.number}.txt`, 'text/plain; charset=utf-8', savedTranscript(guild, ticket, names.get(ticket.opener_id) ?? ticket.opener_name, saved.answers ?? [], saved.messages, zoneOf(store, guild.id)));
    }
    if (action) throw new HttpError(404, 'Not found.');
    const channel = channelOf(guild, ticket);
    // A ticket that was reopened has an old conversation, one that closed before they were saved has none, and files may still be on their way.
    const live = channel && (ticket.status === 'open' || !saved.messages || whenKept(ticket)) ? await liveConversation(desk, ticket) : null;
    const isOpen = ticket.status === 'open';
    const type = typeOf(desk.settings, ticket);
    return {
      ...sumUp(ticket, names), firstReplyAt: ticket.first_reply_at, closedBy: nameOf(names, ticket.closed_by), closeReason: ticket.close_reason, comment: ticket.rating_comment,
      channel: channel ? { name: channel.name, url: `https://discord.com/channels/${guild.id}/${channel.id}` } : null,
      answers: showFiles(desk, ticket, live?.answers ?? saved.answers ?? []),
      messages: live || !isOpen ? (live?.messages ?? saved.messages) && showFiles(desk, ticket, (live?.messages ?? saved.messages)!) : null,
      canDownload: !!saved.messages && !isOpen,
      // Where to go on reading. Without it, nothing new can come.
      last: isOpen ? live?.last : undefined,
      claimedBy: ticket.claimed_by,
      // Nothing can be done without the channel. told: whether the member sees the reason of a decision.
      can: channel ? (isOpen ? [...(type.application ? ['approve', 'deny'] : []), ticket.claimed_by ? 'unclaim' : 'claim', 'close'] : ['reopen', 'delete']) : [],
      told: { approve: isTold(type, 'approved'), deny: isTold(type, 'denied') },
      limits: limitsOf(guild),
      replies: isOpen && live ? desk.settings.replies.filter((r) => r.name && r.message).map((r) => ({ name: r.name, text: fill(r.message, variables(guild, ticket), 1950) })) : undefined,
    };
  }

  // Before the search, which looks through the usernames.
  const all = pick(guild.id, types, new URLSearchParams());
  const people = db.prepare(`SELECT opener_id AS id FROM ticket WHERE ${all.where} UNION SELECT claimed_by FROM ticket WHERE ${all.where}`).all(...all.values, ...all.values) as { id: string | null }[];
  const names = await namesOf(desk, people.map(({ id }) => id));
  const { where, values } = pick(guild.id, types, query);
  const skip = Math.max(0, Math.trunc(Number(query.get('skip')) || 0));
  const found = db.prepare(`SELECT * FROM ticket WHERE ${where} ORDER BY number ${query.get('order') === 'asc' ? 'ASC' : 'DESC'} LIMIT ${TAKE} OFFSET ?`).all(...values, skip) as unknown as Ticket[];
  const claimed = db.prepare(`SELECT DISTINCT claimed_by AS id FROM ticket WHERE ${all.where} AND claimed_by IS NOT NULL`).all(...all.values) as { id: string }[];
  return {
    total: db.prepare(`SELECT COUNT(*) AS n FROM ticket WHERE ${where}`).get(...values)!.n,
    entries: found.map((ticket) => sumUp(ticket, names)),
    // A type is called what it was in its last ticket.
    types: db.prepare(`SELECT type_id AS id, type_name AS name, MAX(number) AS last FROM ticket WHERE ${all.where} GROUP BY type_id ORDER BY type_name`).all(...all.values).map(({ id, name }) => ({ id, name })),
    people: claimed.map(({ id }) => ({ id, name: nameOf(names, id) })),
    canExport: isAdmin(member),
  };
}

/** The same as the buttons in Discord. Whoever gets here may use them, since they see the ticket. */
async function act(desk: Desk, ticket: Ticket, member: GuildMember, what: unknown, reason: string) {
  if (!channelOf(desk.guild, ticket)) throw new HttpError(409, "This ticket's channel no longer exists.");
  if (what === 'claim' && ticket.claimed_by) throw new HttpError(409, 'Someone else has already claimed this ticket.');
  if (what === 'delete') {
    if (ticket.status === 'open') throw new HttpError(409, 'Close this ticket first.');
    note(desk, ticket, 'Channel Deleted', member.id);
  }
  const decision = ({ approve: 'approved', deny: 'denied' } as const)[what as 'approve'];
  if (decision && !typeOf(desk.settings, ticket).application) throw new HttpError(400, "This ticket type isn't an application.");
  const job = what === 'claim' ? claim(desk, ticket, member.id)
    : what === 'unclaim' ? unclaim(desk, ticket, member.id)
    : what === 'reopen' ? reopen(desk, ticket, member.id)
    : what === 'delete' ? remove(desk, ticket)
    : what === 'close' || decision ? close(desk, ticket, { by: member.id, reason, decision })
    : Promise.reject(new HttpError(400, 'Not available.'));
  // A transcript with many pictures takes a while, and a channel waits for its files. It goes on without the page, which would give up at some point.
  let isWaiting = true;
  job.catch((error) => isWaiting || fail('tickets', `Couldn't finish a change to ticket #${ticket.number} in ${desk.guild.name}`, error));
  await Promise.race([job, sleep(PATIENCE, undefined, { ref: false })]);
  isWaiting = false;
}

// ---------- Screenshots and other files ----------

/** Other types could run something in the browser, so they are only for saving. */
const PICTURES = /^image\/(png|jpeg|gif|webp|avif)$/;
const isPicture = ({ type, name }: FileInfo) => PICTURES.test(type) && !name.startsWith('SPOILER_');

/** With where the page finds each file: at Discord while the channel is there, then here. */
const showFiles = <T extends Answered | Said>({ store }: Desk, ticket: Ticket, list: T[]) =>
  list.map((entry) => ({ ...entry, files: entry.files?.map((file) => {
    if (typeof file === 'string') return { name: file };
    const url = file.url ?? (store.files.has(placeOf(ticket, file.id)) ? `/api/page/${ticket.guild_id}/tickets/${ticket.number}/file/${file.id}` : undefined);
    return { ...file, url, isPicture: isPicture(file) };
  }) }));

async function sendFile({ store }: Desk, ticket: Ticket, file?: FileInfo) {
  const found = file && (await store.files.read(placeOf(ticket, file.id)));
  if (!found) throw new HttpError(404, 'Not found.');
  return new Download(file.name, isPicture(file) ? file.type : 'application/octet-stream', found.stream, { size: found.size, isShown: isPicture(file) });
}

// ---------- Exports ----------

const NUMBER = { key: 'ticket_number', label: 'Ticket Number', type: 'number', keyOf: 'tickets' } as const;
const COLUMNS = {
  tickets: [
    NUMBER, { key: 'ticket_type', label: 'Type', type: 'text' }, { key: 'status', label: 'Status', type: 'text' }, { key: 'priority', label: 'Priority', type: 'text' },
    { key: 'opened_by', label: 'Opened By', type: 'text', isPrivate: true }, { key: 'opened_at', label: 'Opened', type: 'time' }, { key: 'first_reply_at', label: 'First Reply', type: 'time' },
    { key: 'assigned_to', label: 'Assigned To', type: 'text', isPrivate: true }, { key: 'closed_at', label: 'Closed', type: 'time' }, { key: 'closed_by', label: 'Closed By', type: 'text', isPrivate: true },
    { key: 'close_reason', label: 'Close Reason', type: 'text', isPrivate: true }, { key: 'decision', label: 'Decision', type: 'text' }, { key: 'rating', label: 'Rating', type: 'number' },
    { key: 'rating_comment', label: 'Rating Comment', type: 'text', isPrivate: true },
  ],
  answers: [NUMBER, { key: 'question', label: 'Question', type: 'text', isPrivate: true }, { key: 'answer', label: 'Answer', type: 'text', isPrivate: true }],
  messages: [NUMBER, { key: 'sent_at', label: 'Sent', type: 'time' }, { key: 'author', label: 'Author', type: 'text', isPrivate: true }, { key: 'from_bot', label: 'From a Bot', type: 'text' }, { key: 'message', label: 'Message', type: 'text', isPrivate: true }],
} satisfies Record<string, Column[]>;
type TableName = keyof typeof COLUMNS;
const isTable = (name: string | null): name is TableName => !!name && Object.hasOwn(COLUMNS, name);
/** Names in a database, where these stand among others. */
const SQL_NAMES = { tickets: 'tickets', answers: 'ticket_answers', messages: 'ticket_messages' };

async function tablesOf(desk: Desk, tables: TableName[], query = new URLSearchParams()): Promise<Table[]> {
  const { guild, store } = desk;
  // Only administrators export, so every type is in it.
  const { where, values } = pick(guild.id, null, query);
  const found = store.db.prepare(`SELECT * FROM ticket WHERE ${where} ORDER BY number`).all(...values) as unknown as Ticket[];
  const names = tables.includes('tickets') ? await namesOf(desk, found.flatMap((t) => [t.opener_id, t.claimed_by, t.closed_by])) : new Map();
  const { get } = contents(store);
  const rows: Record<TableName, () => Row[]> = {
    tickets: () => found.map((t) => ({
      ticket_number: t.number, ticket_type: t.type_name, status: NAMES.status[t.status], priority: NAMES.priority[t.priority as 'low'], opened_by: names.get(t.opener_id) ?? t.opener_name, opened_at: t.opened_at, first_reply_at: t.first_reply_at,
      assigned_to: nameOf(names, t.claimed_by), closed_at: t.closed_at, closed_by: nameOf(names, t.closed_by), close_reason: t.close_reason, decision: t.decision && NAMES.decision[t.decision], rating: t.rating, rating_comment: t.rating_comment,
    })),
    answers: () => found.flatMap((t) => (get(t).answers ?? []).map((a) => ({ ticket_number: t.number, question: a.question, answer: answerText(a) }))),
    messages: () => found.flatMap((t) => (get(t).messages ?? []).map((m) => ({ ticket_number: t.number, sent_at: m.at, author: m.name, from_bot: m.by === 'member' ? 'No' : 'Yes', message: textOf(m) }))),
  };
  return tables.map((table) => ({ name: SQL_NAMES[table], columns: COLUMNS[table], rows: rows[table]() }));
}

async function exportAs(desk: Desk, member: GuildMember, query: URLSearchParams) {
  const { guild, store } = desk;
  const [as, table] = [query.get('as') ?? '', query.get('table')];
  const zone = zoneOf(store, guild.id);
  const day = dayIn(zone, Date.now());
  const done = (what: string) => log(store, guild, 'tickets', { title: 'Tickets Exported', action: what, who: member });
  if (as === 'csv' && isTable(table)) {
    const [found] = await tablesOf(desk, [table], query);
    done(`CSV, ${{ tickets: 'Tickets', answers: 'Form Answers', messages: 'Messages' }[table]}`);
    // Excel takes a file for UTF-8 only if it starts with this.
    return new Download(`${SQL_NAMES[table].replace('_', '-')}-${day}.csv`, 'text/csv; charset=utf-8', `\ufeff${toCsv(found, zone)}`);
  }
  if (!isDialect(as)) throw new HttpError(404, 'Not found.');
  const tables = await tablesOf(desk, ['tickets', 'answers', 'messages'], query);
  done('SQL');
  return new Download(`tickets-${day}.sql`, 'application/sql; charset=utf-8', toSql(tables, zone, as));
}

/** The link for Google Sheets: none, a new one, or what is in it. */
async function changeLink({ guild, store }: Desk, { member, method, body }: PageRequest, action?: string) {
  const data = links(store);
  const before = data.of(guild.id, 'tickets');
  const done = (title: string) => log(store, guild, 'tickets', { title, who: member, level: 'warning' });
  if (method === 'POST' && (action === 'new' || !before)) {
    data.renew(guild.id, 'tickets', !!before?.is_full);
    done(before ? 'Export Link Replaced' : 'Export Link Created');
  } else if (method === 'POST') {
    const isFull = (await body()).isFull === true;
    data.setFull(guild.id, 'tickets', isFull);
    done(isFull ? 'Export Link Includes Names and Messages' : 'Export Link Excludes Names and Messages');
  } else if (method === 'DELETE' && before) {
    data.drop(guild.id, 'tickets');
    done('Export Link Turned Off');
  }
  const link = data.of(guild.id, 'tickets');
  return { path: link ? `/export/${link.token}/` : null, isFull: !!link?.is_full };
}

/** What the link gives to whoever has it. null: no such table, or it isn't in the link. */
export async function shared(desk: Desk, file: string, isFull: boolean) {
  const table = file.replace(/\.csv$/, '');
  if (!isTable(table) || (table !== 'tickets' && !isFull)) return null;
  const [{ columns, rows }] = await tablesOf(desk, [table]);
  return toCsv({ columns: columns.filter((c) => isFull || !c.isPrivate), rows }, zoneOf(desk.store, desk.guild.id));
}
