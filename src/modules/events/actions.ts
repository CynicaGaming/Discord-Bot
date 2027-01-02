// Everything that can happen to an event, for Discord and the website alike.
import { GuildScheduledEventEntityType, GuildScheduledEventPrivacyLevel, type GuildMember, type MessageCreateOptions } from 'discord.js';
import { deleteEach } from '../../core/bulk.ts';
import { isLink } from '../../core/fill.ts';
import { denied, FormError, readSettings } from '../../core/form.ts';
import { log, logFailure } from '../../core/log.ts';
import type { AnyModule } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import { DAY, MINUTE } from '../../core/time.ts';
import { inTurn } from '../../core/turns.ts';
import { clockIn, minuteIn, zoneOf } from '../../core/zone.ts';
import { events, type Answer, type Event, type Position } from './data.ts';
import { announcement, calling, goingTo, lineupOf, reminder, textChannel, type Desk } from './post.ts';
import { durationOf, eventFields, GAP, MOST_POSITIONS, type EventInput } from './settings.ts';
import { nextOf, readClock } from './when.ts';

/** How long sign-ups are collected before the message is edited, or a rush would hit Discord's limit. Shorter in tests. */
export const patience = { ms: 1500 };
/** A reminder that is later than this is left out, such as after the bot was off. */
const LATE = 10 * MINUTE;

const form = { id: 'events', settings: eventFields } as unknown as AnyModule;
const wrong = (text: string) => new FormError(text, 'Check Your Entry');

/** "Tank: 2" is a position for two. */
function readPositions(text: string): Position[] {
  const positions = text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const [, name, limit] = /^(.*?)(?:\s*:\s*(\d{1,4}))?$/.exec(line)!;
    return { name: name.trim(), limit: Number(limit ?? 0) };
  });
  if (positions.length > MOST_POSITIONS) throw wrong(`An event can have up to ${MOST_POSITIONS} positions.`);
  if (positions.some((p) => !p.name || p.name.length > 50)) throw wrong('A position needs a name of up to 50 characters.');
  if (new Set(positions.map((p) => p.name.toLowerCase())).size < positions.length) throw wrong('Each position must be different.');
  return positions;
}

/** Checks what someone entered. Nothing in it is trusted. before: the event that is being edited. */
export function readEvent({ store, guild }: Desk, member: GuildMember, input: unknown, { before, enabled = true }: { before?: Event; enabled?: boolean } = {}) {
  const read = readSettings(form, input, { member, before: { enabled, settings: {} }, store, enabled, isTaken: () => false }) as unknown as EventInput;
  const zone = zoneOf(store, guild.id);
  const starts_at = readClock(read.starts, zone);
  if (!starts_at) throw wrong('Starts must be a date and time.');
  if (starts_at !== before?.starts_at && starts_at <= Date.now()) throw wrong('Starts must be in the future.');
  if (starts_at > Date.now() + 730 * DAY) throw wrong('Starts can be up to two years from now.');
  const length = durationOf(read);
  if (length > 30 * DAY) throw wrong('Duration can be up to 30 days.');
  if (read.repeats !== 'never' && length >= GAP[read.repeats]) throw wrong('Duration must be shorter than the time until it repeats.');
  if (read.image && !isLink(read.image)) throw wrong('Image Link must start with https://.');
  const { name, description, location, image, unit, repeats, channel, limit: limited } = read;
  return { name, description, location, image, unit, repeats, channel, limited, positions: readPositions(read.positions), starts_at, length: read.length, ends_at: starts_at + length, month_day: clockIn(zone, starts_at).getUTCDate() };
}
/** The same the other way around, to edit it. */
export const asInput = ({ store }: Desk, e: Event): EventInput => ({
  name: e.name, description: e.description, location: e.location, image: e.image, length: e.length, unit: e.unit, repeats: e.repeats, limit: e.limited, channel: e.channel_id,
  starts: minuteIn(zoneOf(store, e.guild_id), e.starts_at).replace(' ', 'T'), positions: e.positions.map((p) => (p.limit ? `${p.name}: ${p.limit}` : p.name)).join('\n'),
});

export function find({ store, guild }: Desk, number: number) {
  const e = events(store).get(guild.id, number);
  if (!e) throw new FormError('This event was deleted.', 'No Longer Available');
  return e;
}
const requireOpen = (e: Event) => {
  if (e.status !== 'open') throw new FormError(e.status === 'cancelled' ? 'This event was cancelled.' : 'This event is over.', 'Event Closed');
};
export const lineup = ({ store }: Desk, e: Event) => lineupOf(e, events(store).signUps(e.guild_id, e.number));
export const urlOf = (e: Event) => (e.message_id ? `https://discord.com/channels/${e.guild_id}/${e.channel_id}/${e.message_id}` : undefined);

const turn = <T>({ guild }: Desk, number: number, work: () => Promise<T>) => inTurn(`event ${guild.id} ${number}`, work);
const isGone = (error: any) => [10008, 10003, 10070].includes(error?.code);
const failed = ({ store, guild }: Desk, e: Event) => (error: unknown) => {
  if (!isGone(error)) logFailure(store, guild, 'events', error, { channelId: e.channel_id });
};
const told = (e: Event, title: string, by: GuildMember | null, more = '') => ({ title, action: [e.name, `<t:${Math.floor(e.starts_at / 1000)}:F>`, more, by && `By <@${by.id}>`].filter(Boolean).join('\n'), who: by, channelId: e.channel_id, url: urlOf(e) });

/** Makes the message match what is saved. What is saved counts, even if Discord doesn't take the message. */
const redraw = (desk: Desk, e: Event) => (e.message_id ? textChannel(desk.guild, e.channel_id)?.messages.edit(e.message_id, announcement(desk, e, lineup(desk, e))).catch(failed(desk, e)) : undefined);
const show = (desk: Desk, number: number) => turn(desk, number, async () => void (await redraw(desk, find(desk, number))));

const waiting = new Set<string>();
function showSoon(desk: Desk, { guild_id, number }: Event) {
  const key = `${guild_id} ${number}`;
  if (waiting.has(key)) return;
  waiting.add(key);
  setTimeout(() => {
    waiting.delete(key);
    void show(desk, number).catch(() => {});
  }, patience.ms).unref();
}

/** Discord's own event, at the top of the server. Without permission for it, everything else still works. */
async function syncNative(desk: Desk, e: Event) {
  const { settings, store, guild } = desk;
  const isWanted = settings.native && e.status === 'open';
  // Discord doesn't change one that has started.
  if (isWanted ? e.starts_at <= Date.now() : !e.native_id) return;
  try {
    if (!isWanted) await guild.scheduledEvents.delete(e.native_id!);
    else {
      const look = {
        name: e.name, description: e.description.slice(0, 1000), scheduledStartTime: e.starts_at, scheduledEndTime: e.ends_at, privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
        entityType: GuildScheduledEventEntityType.External as const, entityMetadata: { location: e.location || guild.name },
      };
      const edited = e.native_id && (await guild.scheduledEvents.edit(e.native_id, look).catch((error) => (isGone(error) ? null : Promise.reject(error))));
      if (!edited) events(store).change(guild.id, e.number, { native_id: (await guild.scheduledEvents.create(look)).id });
      return;
    }
  } catch (error) {
    failed(desk, e)(error);
    if (isWanted) return;
  }
  events(store).change(guild.id, e.number, { native_id: null });
}

/** Posts it and remembers where. */
async function post(desk: Desk, e: Event) {
  const { id } = await textChannel(desk.guild, e.channel_id)!.send(announcement(desk, e, lineup(desk, e)));
  events(desk.store).change(e.guild_id, e.number, { message_id: id });
}

const requireChannel = ({ guild }: Desk, id: string | null) => {
  if (!id || !textChannel(guild, id)) throw wrong('Channel can\'t be empty.');
  return id;
};
/** The time for its reminder has passed already. Nobody has signed up by then. */
const isLate = ({ settings }: Desk, starts: number, now = Date.now()) => Number(starts - settings.minutes * MINUTE <= now);

export async function create(desk: Desk, host: GuildMember, input: unknown) {
  const { store, guild } = desk;
  const { channel, ...read } = readEvent(desk, host, input);
  const e = events(store).add(guild.id, { ...read, channel_id: requireChannel(desk, channel), host_id: host.id, reminded: isLate(desk, read.starts_at) });
  await turn(desk, e.number, () => post(desk, e)).catch((error) => {
    events(store).drop(guild.id, e.number);
    failed(desk, e)(error);
    throw new FormError("Discord rejected the event. Check the bot's permissions in the channel, and the image link.", 'Event Not Posted');
  });
  await syncNative(desk, find(desk, e.number));
  const posted = find(desk, e.number);
  log(store, guild, 'events', told(posted, 'Event Created', host));
  return posted;
}

/** Notifies whoever has a place, under the event. */
async function tellGoing(desk: Desk, e: Event, message: Pick<MessageCreateOptions, 'content' | 'embeds'>, ids = goingTo(lineup(desk, e))) {
  for (const part of calling(ids, message)) {
    await textChannel(desk.guild, e.channel_id)?.send({ ...part, ...(e.message_id && { reply: { messageReference: e.message_id, failIfNotExists: false } }) });
  }
}

export async function edit(desk: Desk, number: number, by: GuildMember, input: unknown) {
  const { store, guild } = desk;
  const before = find(desk, number);
  requireOpen(before);
  const { channel, ...read } = readEvent(desk, by, input, { before });
  const channel_id = requireChannel(desk, channel);
  const isMoved = read.starts_at !== before.starts_at;
  const data = events(store);
  data.change(guild.id, number, { ...read, channel_id, ...(isMoved && { reminded: isLate(desk, read.starts_at) }) });
  // A position that is gone takes its sign-ups along.
  const names = read.positions.length ? read.positions.map((p) => p.name) : [''];
  for (const s of data.signUps(guild.id, number)) if (s.answer === 'yes' && !names.includes(s.position)) data.leave(guild.id, number, s.user_id);
  await turn(desk, number, async () => {
    const e = find(desk, number);
    if (e.message_id && channel_id === before.channel_id) return void (await redraw(desk, e));
    if (before.message_id) await textChannel(guild, before.channel_id)?.messages.delete(before.message_id).catch(failed(desk, before));
    data.change(guild.id, number, { message_id: null });
    await post(desk, e).catch(failed(desk, e));
  });
  await syncNative(desk, find(desk, number));
  const e = find(desk, number);
  log(store, guild, 'events', told(e, 'Event Changed', by));
  if (isMoved) await tellGoing(desk, e, { content: `**${e.name}** was moved to <t:${Math.floor(e.starts_at / 1000)}:F>.` }).catch(failed(desk, e));
}

/** Closes the message of this date. An event that repeats goes on to the next one. */
async function close(desk: Desk, e: Event, status: 'done' | 'cancelled', goesOn: boolean) {
  const { store, guild } = desk;
  const data = events(store);
  const people = lineup(desk, e);
  let next = e.starts_at;
  const zone = zoneOf(store, guild.id);
  // Those that passed while the bot was off are left out.
  if (goesOn) do next = nextOf(next, e.repeats, e.month_day, zone); while (next + durationOf(e) <= Date.now());
  // Saved before anything is sent, so that this happens once.
  data.change(guild.id, e.number, goesOn ? { starts_at: next, ends_at: next + durationOf(e), message_id: null, native_id: null, reminded: isLate(desk, next) } : { status });
  if (goesOn) data.clear(guild.id, e.number);
  await turn(desk, e.number, async () => {
    if (e.message_id) await textChannel(guild, e.channel_id)?.messages.edit(e.message_id, announcement(desk, { ...e, status }, people)).catch(failed(desk, e));
    if (goesOn) await post(desk, find(desk, e.number)).catch(failed(desk, e));
  });
  // Discord ends its own by itself, but one that was called off has to go.
  if (e.native_id && status === 'cancelled') await guild.scheduledEvents.delete(e.native_id).catch(failed(desk, e));
  if (goesOn) await syncNative(desk, find(desk, e.number));
  else data.change(guild.id, e.number, { native_id: null });
}

/** isAll: false calls off only the next date of an event that repeats. */
export async function cancel(desk: Desk, number: number, by: GuildMember, isAll: boolean) {
  const e = find(desk, number);
  requireOpen(e);
  if (!isAll && e.repeats === 'never') throw new FormError("This event doesn't repeat. Cancel it instead.", 'Nothing to Skip');
  log(desk.store, desk.guild, 'events', told(e, isAll ? 'Event Cancelled' : 'Event Skipped', by));
  const ids = goingTo(lineup(desk, e));
  await close(desk, e, 'cancelled', !isAll);
  await tellGoing(desk, e, { content: `**${e.name}** on <t:${Math.floor(e.starts_at / 1000)}:F> was cancelled.` }, ids).catch(failed(desk, e));
  return find(desk, number);
}

const erase = async (desk: Desk, number: number) => {
  const { store, guild } = desk;
  const e = find(desk, number);
  await turn(desk, number, async () => {
    if (e.message_id) await textChannel(guild, e.channel_id)?.messages.delete(e.message_id).catch((error) => (isGone(error) ? undefined : Promise.reject(error)));
    if (e.native_id) await guild.scheduledEvents.delete(e.native_id).catch(failed(desk, e));
    events(store).drop(guild.id, number);
  });
  return e;
};
export async function remove(desk: Desk, number: number, by: GuildMember) {
  log(desk.store, desk.guild, 'events', { ...told(await erase(desk, number), 'Event Deleted', by), url: undefined });
}
/** What was selected on the website, as one entry in the log. */
export async function removeAll(desk: Desk, ids: unknown, by: GuildMember) {
  const gone = await deleteEach(desk, 'events', ids, (number) => erase(desk, number));
  if (gone.length) log(desk.store, desk.guild, 'events', { title: gone.length === 1 ? 'Event Deleted' : 'Events Deleted', action: `${gone.map((e) => e.name).join('\n').slice(0, 1000)}\nBy <@${by.id}>`, who: by });
  return { deleted: gone.length };
}

/** position: its place in the list, for an event that has them. Returns what to tell them. */
export function signUp(desk: Desk, member: GuildMember, number: number, answer: Answer, position: number | null = null, messageId?: string) {
  const { settings, store } = desk;
  const e = find(desk, number);
  requireOpen(e);
  // The message of an earlier date, which should have lost its buttons.
  if (messageId && e.message_id !== messageId) throw new FormError('This event is over.', 'Event Closed');
  if (!isAllowed(settings, member)) throw denied('sign up for events');
  const name = position === null ? '' : e.positions[position]?.name;
  if (name === undefined || (answer === 'yes' && !name !== !e.positions.length)) throw new FormError('This event has changed. Try again.', 'Event Changed');
  const data = events(store);
  const old = data.signUps(e.guild_id, number).find((s) => s.user_id === member.id);
  showSoon(desk, e);
  if (old?.answer === answer && old.position === name) {
    data.leave(e.guild_id, number, member.id);
    return { title: 'Sign-Up Removed', text: `You are no longer on the list of **${e.name}**.` };
  }
  data.sign(e.guild_id, number, member.id, answer, name, Date.now());
  if (answer === 'maybe') return { title: 'Answer Saved', text: `You might go to **${e.name}**.` };
  if (answer === 'no') return { title: 'Answer Saved', text: `You can't go to **${e.name}**.` };
  const as = name && ` as **${name}**`;
  return goingTo(lineup(desk, e)).includes(member.id)
    ? { title: 'Signed Up', text: `You are going to **${e.name}**${as}. Select it again to remove your sign-up.` }
    : { title: 'On the Waitlist', text: `**${e.name}** is full, so you are on the waitlist${as}. You move up when someone leaves.` };
}

/** Someone who left the server makes room for others. */
export function forget(desk: Desk, userId: string) {
  for (const e of events(desk.store).open(desk.guild.id)) if (events(desk.store).leave(desk.guild.id, e.number, userId)) showSoon(desk, e);
}

/** Reminds, and ends those whose time is up, also if that was while the bot was off. */
export async function lookAfter(desk: Desk, now = Date.now()) {
  const { settings, store, guild } = desk;
  for (const { number } of events(store).open(guild.id)) {
    // Read again, because it can be cancelled while the ones before it are handled.
    const e = events(store).get(guild.id, number);
    if (e?.status !== 'open') continue;
    if (e.ends_at <= now) await close(desk, e, 'done', e.repeats !== 'never').catch(failed(desk, e));
    else if (!e.reminded && e.starts_at - settings.minutes * MINUTE <= now) {
      events(store).change(guild.id, e.number, { reminded: 1 });
      if (settings.remind && now < e.starts_at + LATE) await tellGoing(desk, e, reminder(desk, e)).catch(failed(desk, e));
    }
  }
}
