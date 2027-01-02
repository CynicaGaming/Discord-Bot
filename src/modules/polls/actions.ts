// Everything that can happen to a poll, for Discord and the website alike.
import type { GuildMember } from 'discord.js';
import { deleteEach } from '../../core/bulk.ts';
import { denied, FormError, readSettings } from '../../core/form.ts';
import { log, logFailure } from '../../core/log.ts';
import { lengthOf } from '../../core/messages.ts';
import type { AnyModule } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import { DAY } from '../../core/time.ts';
import { inTurn } from '../../core/turns.ts';
import { polls, type Poll } from './data.ts';
import { announcement, resultOf, results, textChannel, unlessGone, type Desk } from './post.ts';
import { LIMIT, newFields, type NewPoll } from './settings.ts';

/** How long new votes are collected before the message is edited, or a rush would hit Discord's limit. Shorter in tests. */
export const patience = { ms: 2500 };

const form = { id: 'polls', settings: newFields } as unknown as AnyModule;
const wrong = (text: string) => new FormError(text, 'Check Your Entry');
/** Checks what someone entered for a new poll. Nothing in it is trusted. */
export function readNew({ store }: Desk, member: GuildMember, input: unknown, enabled = true) {
  const { choices: typed, length, unit, ...read } = readSettings(form, input, { member, before: { enabled, settings: {} }, store, enabled, isTaken: () => false }) as unknown as NewPoll;
  const choices = typed.split('\n').map((line) => line.trim()).filter(Boolean);
  if (choices.length < LIMIT.fewest || choices.length > LIMIT.most) throw wrong(`A poll needs ${LIMIT.fewest} to ${LIMIT.most} choices.`);
  if (choices.some((c) => c.length > LIMIT.letters)) throw wrong(`A choice can have at most ${LIMIT.letters} characters.`);
  if (new Set(choices.map((c) => c.toLowerCase())).size < choices.length) throw wrong('Each choice must be different.');
  if (lengthOf(length, unit) > 365 * DAY) throw wrong('A poll can last up to 365 days.');
  return { ...read, choices, ends_at: length ? Date.now() + lengthOf(length, unit) : null };
}

export async function start(desk: Desk, host: GuildMember, input: unknown) {
  const { store, guild } = desk;
  const { channel: channelId, ...read } = readNew(desk, host, input);
  const channel = textChannel(guild, channelId ?? '');
  if (!channelId || !channel) throw wrong('Select a channel for the poll.');
  const data = polls(store);
  const p = data.add({ ...read, guild_id: guild.id, host_id: host.id, channel_id: channelId, created_at: Date.now() });
  const message = announcement(desk, p, data.tally(p));
  // The text is cut there, and choices would be missing.
  if (message.content.length >= 1900) {
    data.drop(guild.id, p.number);
    throw wrong('This poll is too long for a plain message. Shorten it, or set Message Type to Embed.');
  }
  const { id, url } = await channel.send(message).catch((error) => {
    data.drop(guild.id, p.number);
    logFailure(store, guild, 'polls', error, { channelId });
    throw new FormError("Discord rejected the poll. Check the bot's permissions and the emoji in the choices.", 'Poll Not Posted');
  });
  data.posted(guild.id, p.number, id);
  log(store, guild, 'polls', { title: 'Poll Started', action: p.question, who: host, channelId, url });
  return { ...p, message_id: id };
}

export function find({ store, guild }: Desk, number: number) {
  const p = polls(store).get(guild.id, number);
  if (!p?.message_id) throw new FormError('This poll was deleted.', 'No Longer Available');
  return p;
}
export const urlOf = (p: Poll) => `https://discord.com/channels/${p.guild_id}/${p.channel_id}/${p.message_id}`;

const turn = <T>({ guild }: Desk, number: number, work: () => Promise<T>) => inTurn(`poll ${guild.id} ${number}`, work);
/** Makes the message match what is saved. What is saved counts, even if Discord doesn't take the message. */
const show = (desk: Desk, { number }: Poll) =>
  turn(desk, number, async () => {
    const { store, guild } = desk;
    const p = polls(store).get(guild.id, number);
    if (!p?.message_id) return;
    await textChannel(guild, p.channel_id)?.messages.edit(p.message_id, announcement(desk, p, polls(store).tally(p))).catch(unlessGone).catch((error) => logFailure(store, guild, 'polls', error, { channelId: p.channel_id }));
  });

const waiting = new Set<string>();
function showSoon(desk: Desk, p: Poll) {
  const key = `${p.guild_id} ${p.number}`;
  if (waiting.has(key)) return;
  waiting.add(key);
  setTimeout(() => {
    waiting.delete(key);
    void show(desk, p);
  }, patience.ms).unref();
}

function requireOpen(p: Poll) {
  if (p.status !== 'open' || (p.ends_at && p.ends_at <= Date.now())) throw new FormError('This poll has ended.', 'Poll Closed');
}

/** Returns what they voted for. */
export function vote(desk: Desk, member: GuildMember, number: number, values: string[]) {
  const p = find(desk, number);
  requireOpen(p);
  if (!isAllowed(p, member)) throw denied('vote in this poll');
  const picks = [...new Set(values.map(Number))].sort((a, b) => a - b);
  if (!picks.length || picks.some((i) => !(i in p.choices)) || (!p.multiple && picks.length > 1)) throw wrong('Select one of the choices.');
  polls(desk.store).vote(p.guild_id, number, member.id, picks);
  showSoon(desk, p);
  return { poll: p, names: picks.map((i) => p.choices[i]) };
}

export function unvote(desk: Desk, userId: string, number: number) {
  const p = find(desk, number);
  requireOpen(p);
  if (!polls(desk.store).unvote(p.guild_id, number, userId)) throw new FormError("You haven't voted in this poll.", 'No Vote to Remove');
  showSoon(desk, p);
}

/** by: null when the time is up. */
export async function end(desk: Desk, number: number, by: GuildMember | null) {
  const { settings, store, guild } = desk;
  const data = polls(store);
  const p = find(desk, number);
  if (p.status !== 'open') throw new FormError('This poll has already ended.', 'Poll Closed');
  data.close(guild.id, number, Math.min(p.ends_at ?? Infinity, Date.now()));
  const tally = data.tally(p);
  log(store, guild, 'polls', { title: 'Poll Ended', action: [p.question, resultOf(p, tally), by && `By <@${by.id}>`].filter(Boolean).join('\n'), who: by, channelId: p.channel_id, url: urlOf(p) });
  await show(desk, p);
  if (settings.announce) await textChannel(guild, p.channel_id)?.send({ ...results(desk, p, tally), reply: { messageReference: p.message_id!, failIfNotExists: false } }).catch((error) => logFailure(store, guild, 'polls', error, { channelId: p.channel_id }));
  return resultOf(p, tally);
}

const erase = (desk: Desk, number: number) =>
  turn(desk, number, async () => {
    const { store, guild } = desk;
    const p = find(desk, number);
    await textChannel(guild, p.channel_id)?.messages.delete(p.message_id!).catch(unlessGone);
    polls(store).drop(guild.id, number);
    return p;
  });
export async function remove(desk: Desk, number: number, by: GuildMember) {
  const p = await erase(desk, number);
  log(desk.store, desk.guild, 'polls', { title: 'Poll Deleted', action: `${p.question}\nBy <@${by.id}>`, who: by, channelId: p.channel_id });
}
/** What was selected on the website, as one entry in the log. */
export async function removeAll(desk: Desk, numbers: unknown, by: GuildMember) {
  const gone = await deleteEach(desk, 'polls', numbers, (number) => erase(desk, number));
  if (gone.length) log(desk.store, desk.guild, 'polls', { title: gone.length === 1 ? 'Poll Deleted' : 'Polls Deleted', action: `${gone.map((p) => p.question).join('\n').slice(0, 1000)}\nBy <@${by.id}>`, who: by });
  return { deleted: gone.length };
}

/** Ends those whose time is up, also if that was while the bot was off. */
export function endDue(desk: Desk, now = Date.now()) {
  for (const { number } of polls(desk.store).due(desk.guild.id, now)) void end(desk, number, null).catch((error) => logFailure(desk.store, desk.guild, 'polls', error));
}
