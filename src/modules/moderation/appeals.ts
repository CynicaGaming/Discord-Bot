// Banned users ask to be let back in, on the website: a banned account can't reach the server any other way.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  type Guild, type GuildMember, type MessageComponentInteraction, type ModalSubmitInteraction,
} from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { HttpError } from '../../core/http.ts';
import { log } from '../../core/log.ts';
import { fail } from '../../core/output.ts';
import type { PageRequest } from '../../core/module.ts';
import type { Store } from '../../core/store.ts';
import { DAY } from '../../core/time.ts';
import { note, requireMay, type Desk } from './act.ts';
import { bans } from './bans.ts';

export const appealTable = `
  CREATE TABLE IF NOT EXISTS ban_appeal (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    user_name  TEXT NOT NULL,
    text       BLOB NOT NULL, -- Encrypted.
    at         INTEGER NOT NULL,
    status     TEXT NOT NULL DEFAULT 'open',
    reason     TEXT NOT NULL DEFAULT '',
    by_name    TEXT,
    decided_at INTEGER,
    channel_id TEXT,
    message_id TEXT
  );
  CREATE INDEX IF NOT EXISTS ban_appeal_user ON ban_appeal (guild_id, user_id);
  -- Two at once can't both be waiting.
  CREATE UNIQUE INDEX IF NOT EXISTS ban_appeal_open ON ban_appeal (guild_id, user_id) WHERE status = 'open'`;

const LONGEST = 2000;
const PAGE = 50;
type Status = 'open' | 'approved' | 'rejected';
interface Appeal {
  id: number;
  user_id: string;
  user_name: string;
  text: string;
  at: number;
  status: Status;
  reason: string;
  by_name: string | null;
  decided_at: number | null;
  channel_id: string | null;
  message_id: string | null;
}

const appeals = ({ db, seal, unseal }: Store) => {
  const read = (row: any) => row && ({ ...row, text: unseal(row.text) ?? '[Text not available]' }) as Appeal;
  return {
    add: (guildId: string, user: { id: string; name: string }, text: string, now: number) =>
      read(db.prepare('INSERT INTO ban_appeal (guild_id, user_id, user_name, text, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING *').get(guildId, user.id, user.name, seal(text), now)) as Appeal | undefined,
    get: (guildId: string, id: number) => read(db.prepare('SELECT * FROM ban_appeal WHERE guild_id = ? AND id = ?').get(guildId, id)) as Appeal | undefined,
    last: (guildId: string, userId: string) => read(db.prepare('SELECT * FROM ban_appeal WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1').get(guildId, userId)) as Appeal | undefined,
    /** Those still waiting come first. */
    list: (guildId: string, skip: number) =>
      (db.prepare("SELECT * FROM ban_appeal WHERE guild_id = ? ORDER BY status = 'open' DESC, id DESC LIMIT ? OFFSET ?").all(guildId, PAGE, skip) as any[]).map(read),
    count: (guildId: string) => db.prepare("SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'open') AS open FROM ban_appeal WHERE guild_id = ?").get(guildId) as { total: number; open: number },
    posted: (id: number, channelId: string, messageId: string) => void db.prepare('UPDATE ban_appeal SET channel_id = ?, message_id = ? WHERE id = ?').run(channelId, messageId, id),
    /** Returns false if someone else was faster. */
    decide: (id: number, status: Status, reason: string, by: string, now: number) =>
      db.prepare("UPDATE ban_appeal SET status = ?, reason = ?, by_name = ?, decided_at = ? WHERE id = ? AND status = 'open'").run(status, reason, by, now, id).changes > 0,
    reopen: (id: number) => void db.prepare("UPDATE ban_appeal SET status = 'open', reason = '', by_name = NULL, decided_at = NULL WHERE id = ?").run(id),
  };
};

const STATUS: Record<Status, { title: string; color?: number }> = { open: { title: 'New Ban Appeal' }, approved: { title: 'Ban Appeal Approved', color: 0x8fdcb0 }, rejected: { title: 'Ban Appeal Rejected', color: 0xf07a6a } };

/** The appeal as a message in Discord, with buttons while it waits. */
function card(store: Store, guildId: string, appeal: Appeal) {
  const { title, color = colorOf(store, guildId) } = STATUS[appeal.status];
  const embed = new EmbedBuilder().setTitle(title).setColor(color).setDescription(appeal.text).addFields({ name: 'User', value: `<@${appeal.user_id}> (${appeal.user_name})` });
  if (appeal.by_name) embed.addFields({ name: 'Decided By', value: appeal.by_name });
  if (appeal.reason) embed.addFields({ name: 'Reason', value: appeal.reason });
  const button = (what: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(`moderation:appeal:${appeal.id}:${what}`).setLabel(label).setStyle(style);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button('approve', 'Approve', ButtonStyle.Success), button('reject', 'Reject', ButtonStyle.Danger));
  return { embeds: [embed], components: appeal.status === 'open' ? [row] : [], allowedMentions: { parse: [] } };
}

/** Lifts the ban or not, and shows the decision wherever the appeal is. */
async function decide(desk: Desk, by: GuildMember, id: number, isApproved: boolean, reason: string) {
  requireMay(desk, 'unban', by);
  const { store } = desk;
  const { guild } = by;
  const data = appeals(store);
  const appeal = data.get(guild.id, id);
  if (!appeal) throw new FormError('This appeal no longer exists.');
  if (!data.decide(id, isApproved ? 'approved' : 'rejected', reason, by.user.username, Date.now())) throw new FormError('This appeal was already decided.');
  const who = { id: appeal.user_id, displayName: appeal.user_name };
  if (isApproved) {
    await guild.bans.remove(appeal.user_id, `${by.user.username}: Appeal approved`).catch((error) => {
      // Unbanned already.
      if (error?.code === 10026) return;
      data.reopen(id);
      fail('moderation', `Couldn't lift a ban in ${guild.name}`, error);
      throw new FormError("Discord rejected this action. Check the bot's permissions.");
    });
    bans(store).set(guild.id, appeal.user_id, null);
    note(desk, guild, 'unban', who, by, ['Appeal approved', reason].filter(Boolean).join(': '));
  } else log(store, guild, 'moderation', { title: STATUS.rejected.title, action: [`By <@${by.id}>`, reason && `Reason: ${reason}`].filter(Boolean).join('\n'), who });
  const channel = guild.channels.cache.get(appeal.channel_id ?? '');
  if (appeal.message_id && channel?.isTextBased()) await channel.messages.edit(appeal.message_id, card(store, guild.id, data.get(guild.id, id)!)).catch(() => {});
}

/** The buttons under an appeal, and the form that follows. */
export async function pressAppeal(interaction: MessageComponentInteraction<'cached'> | ModalSubmitInteraction<'cached'>, desk: Desk, id: string, what: string) {
  requireMay(desk, 'unban', interaction.member);
  const isApproved = what === 'approve';
  if (!interaction.isModalSubmit()) {
    const input = new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(false);
    return interaction.showModal(new ModalBuilder().setCustomId(interaction.customId).setTitle(isApproved ? 'Approve and Unban?' : 'Reject This Appeal?')
      .addLabelComponents(new LabelBuilder().setLabel('Reason').setDescription('Optional. The user can see it.').setTextInputComponent(input)));
  }
  await interaction.deferUpdate();
  await decide(desk, interaction.member, Number(id), isApproved, interaction.fields.getTextInputValue('reason').trim());
}

/** The Appeals tab, for whoever may unban. */
export async function answer({ guild, ...desk }: Desk & { guild: Guild }, { member, method, path: [id, ...rest], query, body }: PageRequest) {
  const data = appeals(desk.store);
  if (rest.length) throw new HttpError(404, 'Not found.');
  if (id && method === 'POST') {
    const { approve, reason } = await body();
    if (typeof approve !== 'boolean' || typeof reason !== 'string' || reason.length > 500) throw new FormError('Reason can have at most 500 characters.');
    await decide(desk, member, Number(id), approve, reason.trim());
    return {};
  }
  if (id || method !== 'GET') throw new HttpError(404, 'Not found.');
  return {
    ...data.count(guild.id),
    entries: data.list(guild.id, Math.max(0, Math.trunc(Number(query.get('skip'))) || 0)).map((a) => ({ id: a.id, user: a.user_name, text: a.text, at: a.at, status: a.status, reason: a.reason, by: a.by_name, decidedAt: a.decided_at })),
  };
}

/** What a banned user sees and sends. */
export async function visit({ guild, ...desk }: Desk & { guild: Guild }, user: { id: string }, { method, body }: Pick<PageRequest, 'method' | 'body'>, now = Date.now()) {
  const { settings, store } = desk;
  const isBanned = settings.appeals && (await guild.bans.fetch({ user: user.id, force: true }).then(() => true, (error) => {
    if (error?.code === 10026) return false;
    throw error;
  }));
  // One answer for every case, so this can't be used to find out which servers have the bot.
  if (!isBanned) throw new HttpError(404, 'Not found.');
  const data = appeals(store);
  const last = data.last(guild.id, user.id);
  const again = last?.status === 'rejected' ? last.decided_at! + settings.appealWait * DAY : 0;
  const describe = (appeal: Appeal | undefined) => ({
    canAppeal: appeal?.status !== 'open' && again <= now,
    // One that was approved is about an earlier ban.
    last: appeal && appeal.status !== 'approved' ? { status: appeal.status, text: appeal.text, reason: appeal.reason, at: appeal.at } : null,
    againAt: again > now ? again : null,
    longest: LONGEST,
  });
  if (method === 'GET') return describe(last);
  if (method !== 'POST') throw new HttpError(404, 'Not found.');
  if (!describe(last).canAppeal) throw new FormError('You already sent an appeal.');
  const { text } = await body();
  if (typeof text !== 'string' || !text.trim()) throw new FormError('Enter a text.');
  if (text.trim().length > LONGEST) throw new FormError('Enter up to 2,000 characters.');
  const { username } = await guild.client.users.fetch(user.id);
  const appeal = data.add(guild.id, { id: user.id, name: username }, text.trim(), now);
  if (!appeal) throw new FormError('You already sent an appeal.');
  log(store, guild, 'moderation', { title: STATUS.open.title, who: { id: user.id, displayName: username } });
  const channel = guild.channels.cache.get(settings.appealChannel ?? '');
  if (channel?.isSendable()) {
    await channel.send(card(store, guild.id, appeal)).then((sent) => data.posted(appeal.id, channel.id, sent.id), (error) => fail('moderation', `Couldn't post an appeal in ${guild.name}`, error));
  }
  return describe(appeal);
}
