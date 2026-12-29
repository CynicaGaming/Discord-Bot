import type { Client } from 'discord.js';
import { fail } from '../../core/output.ts';
import { MINUTE } from '../../core/time.ts';
import type { Store } from '../../core/store.ts';
import { remove } from './actions.ts';
import { channelOf, typeOf, type Desk } from './channel.ts';
import { tickets, type Ticket } from './data.ts';
import { whenKept } from './keep.ts';
import type { TicketSettings } from './settings.ts';


/** Looks after every ticket: deletes closed ones and reminds staff. `load` gives a server's settings, or null while tickets are off. */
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
      fail('tickets', `Couldn't look after ticket #${ticket.number} in ${guild.name}`, error);
    }
  }
}

export async function check(desk: Desk, ticket: Ticket, now: number) {
  const data = tickets(desk.store);
  const channel = channelOf(desk.guild, ticket);
  if (!channel) return void gone(desk.store, ticket);
  data.saveChannelName(ticket, channel.name);
  if (ticket.status === 'closed') {
    // Its files may still be on their way, and the other tickets don't wait for them.
    if (ticket.delete_at && ticket.delete_at <= now && !whenKept(ticket)) await remove(desk, ticket);
    return;
  }
  const { settings } = desk;
  if (!settings.reminders || !ticket.waiting_since || ticket.reminded_at || now - ticket.waiting_since < settings.replyTarget * MINUTE) return;
  // Saved first, so a failed message can't turn into one every minute.
  data.update(ticket, { reminded_at: now });
  const roles = [...new Set([...typeOf(settings, ticket).staff, ...settings.escalate])];
  const users = ticket.claimed_by ? [ticket.claimed_by] : [];
  const pings = [...users.map((id) => `<@${id}>`), ...(users.length ? settings.escalate : roles).map((id) => `<@&${id}>`)].join(' ');
  await channel.send({
    content: `${pings} This ticket has been waiting for a reply since <t:${Math.floor(ticket.waiting_since / 1000)}:R>.`,
    allowedMentions: { users, roles },
  });
}

/** Someone deleted the channel by hand. */
export const gone = (store: Store, ticket: Ticket) =>
  tickets(store).update(ticket, {
    channel_id: null,
    delete_at: null,
    ...(ticket.status === 'open' && { status: 'closed', closed_at: Date.now(), waiting_since: null, close_reason: 'Channel deleted' }),
  });
