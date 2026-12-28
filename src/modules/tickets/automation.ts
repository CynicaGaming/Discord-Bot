import type { Client } from 'discord.js';
import type { Store } from '../../core/store.ts';
import { close, remove } from './actions.ts';
import { channelOf, typeOf, type Desk } from './channel.ts';
import { tickets, type Ticket } from './data.ts';
import type { TicketSettings } from './settings.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Looks after every ticket: deletes, reminds, warns and closes. `load` gives a server's settings, or null while tickets are off. */
export async function lookAfter(client: Client<true>, store: Store, load: (guildId: string) => TicketSettings | null) {
  const known = new Map<string, TicketSettings | null>();
  for (const ticket of tickets(store).live()) {
    const guild = client.guilds.cache.get(ticket.guild_id);
    // An outage hides the server for a while. Try again later.
    if (!guild?.available) continue;
    if (!known.has(guild.id)) known.set(guild.id, load(guild.id));
    const settings = known.get(guild.id);
    if (!settings) continue;
    try {
      await check({ settings, store, guild }, ticket, Date.now());
    } catch (error) {
      console.error(`Looking after ticket ${ticket.number} in ${guild.id} failed:`, error);
    }
  }
}

export async function check(desk: Desk, ticket: Ticket, now: number) {
  const data = tickets(desk.store);
  const channel = channelOf(desk.guild, ticket);
  if (!channel) return void gone(desk.store, ticket);
  if (ticket.status === 'closed') {
    if (ticket.delete_at && ticket.delete_at <= now) await remove(desk, ticket);
    return;
  }
  const { settings } = desk;
  const type = typeOf(settings, ticket);

  if (ticket.waiting_since) {
    if (settings.reminders && !ticket.reminded_at && now - ticket.waiting_since >= settings.replyTarget * MINUTE) {
      // Saved first, so a failed message can't turn into one every minute.
      data.update(ticket, { reminded_at: now });
      const roles = [...new Set([...type.staff, ...settings.escalate])];
      const users = ticket.claimed_by ? [ticket.claimed_by] : [];
      const pings = [...users.map((id) => `<@${id}>`), ...(users.length ? settings.escalate : roles).map((id) => `<@&${id}>`)].join(' ');
      await channel.send({
        content: `${pings} This ticket has been waiting for an answer since <t:${Math.floor(ticket.waiting_since / 1000)}:R>.`,
        allowedMentions: { users, roles },
      });
    }
    return;
  }

  // Staff spoke last, so it's the member's turn. Without any staff reply yet, there is nothing to answer.
  if (!settings.autoClose || !ticket.first_reply_at) return;
  const warning = Math.min(settings.closeWarning, settings.closeAfter) * HOUR;
  const closes = ticket.last_at + settings.closeAfter * HOUR;
  if (warning && !ticket.warned_at) {
    if (now < closes - warning) return;
    data.update(ticket, { warned_at: now });
    // Counted from the warning, so the member gets the full time even if the bot was away.
    const at = Math.floor(Math.max(closes, now + warning) / 1000);
    await channel.send({
      content: `<@${ticket.opener_id}>, do you still need help? Without a reply, this ticket closes <t:${at}:R>.`,
      allowedMentions: { users: [ticket.opener_id] },
    });
    return;
  }
  if (now >= Math.max(closes, (ticket.warned_at ?? 0) + warning)) await close(desk, ticket, { by: null, reason: 'No reply' });
}

/** Someone deleted the channel by hand. */
export const gone = (store: Store, ticket: Ticket) =>
  tickets(store).update(ticket, {
    channel_id: null,
    delete_at: null,
    ...(ticket.status === 'open' && { status: 'closed', closed_at: Date.now(), waiting_since: null, close_reason: 'Channel deleted' }),
  });
