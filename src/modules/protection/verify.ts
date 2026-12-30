import { randomInt } from 'node:crypto';
import { createCanvas } from '@napi-rs/canvas';
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle,
  type Guild, type MessageComponentInteraction, type ModalSubmitInteraction,
} from 'discord.js';
import { buildMessage, notice } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { fitText } from '../../core/image.ts';
import { log } from '../../core/log.ts';
import { givable } from '../../core/roles.ts';
import { inTurn } from '../../core/turns.ts';
import type { Desk } from './alert.ts';
import { lockdowns, panels } from './data.ts';

const row = (button: ButtonBuilder) => new ActionRowBuilder<ButtonBuilder>().addComponents(button);

export const panel = ({ settings, store }: Desk, guild: Guild) => ({
  ...buildMessage({ settings, store }, guild.id, 'panel', { server: guild.name, count: guild.memberCount.toLocaleString('en-US') }),
  components: [row(new ButtonBuilder().setCustomId('protection:verify').setLabel('Verify').setStyle(ButtonStyle.Success))],
});

const unlessGone = (error: any) => {
  if (error?.code !== 10003 && error?.code !== 10008) throw error;
};

/** Makes the message with the button match the settings. */
export const publish = (desk: Desk, guild: Guild, isOn: boolean) =>
  inTurn(`protection ${guild.id}`, async () => {
    const data = panels(desk.store);
    const old = data.get(guild.id);
    const textChannel = (id: string | null) => {
      const channel = guild.channels.cache.get(id ?? '');
      return channel?.isTextBased() && channel.isSendable() ? channel : null;
    };
    if (old && (!isOn || old.channel_id !== desk.settings.channel)) {
      await textChannel(old.channel_id)?.messages.delete(old.message_id).catch(unlessGone);
      data.drop(guild.id);
    }
    const channel = textChannel(desk.settings.channel);
    if (!isOn || !channel) return;
    // Both, so that a plain message takes the place of an embed.
    const message = { content: '', embeds: [], ...panel(desk, guild) };
    const edited = old?.channel_id === channel.id && (await channel.messages.edit(old.message_id, message).catch(unlessGone));
    if (!edited) data.save(guild.id, { channel_id: channel.id, message_id: (await channel.send(message)).id });
  });

/** Without letters and numbers that look alike. */
const LETTERS = 'ACDEFGHJKLMNPQRTUVWXY34679';
const LENGTH = 5;
const TRIES = 5;
const WAIT = 10 * 60_000;
/** The code each member has to type, and how often they got one wrong. */
const codes = new Map<string, { code: string; wrong: number; until: number }>();

export function drawCode(code: string) {
  const [width, height] = [420, 150];
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1c2c33';
  ctx.fillRect(0, 0, width, height);
  const color = () => `hsl(${randomInt(360)}, 65%, 72%)`;
  const line = () => {
    ctx.strokeStyle = color();
    ctx.lineWidth = randomInt(2, 5);
    ctx.beginPath();
    ctx.moveTo(0, randomInt(height));
    ctx.bezierCurveTo(randomInt(width), randomInt(height), randomInt(width), randomInt(height), width, randomInt(height));
    ctx.stroke();
  };
  for (let i = 0; i < 4; i++) line();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [...code].forEach((letter, i) => {
    ctx.save();
    ctx.translate(55 + i * 77 + randomInt(-8, 9), height / 2 + randomInt(-16, 17));
    ctx.rotate(randomInt(-35, 36) / 100);
    ctx.fillStyle = color();
    ctx.fillText(fitText(ctx, letter, 700, randomInt(74, 92), 200), 0, 0);
    ctx.restore();
  });
  for (let i = 0; i < 3; i++) line();
  return canvas.encode('png');
}

const keyOf = ({ guildId, user }: { guildId: string | null; user: { id: string } }) => `${guildId}:${user.id}`;

function requireTries(key: string) {
  const now = Date.now();
  for (const [old, { until }] of codes) if (until < now) codes.delete(old);
  const found = codes.get(key);
  if (found && found.wrong >= TRIES) throw new FormError('You entered too many incorrect codes. Try again in 10 minutes.', 'Too Many Attempts');
  return found;
}

/** The Verify button. */
export async function start(desk: Desk, interaction: MessageComponentInteraction<'cached'>) {
  requireOpen(desk, interaction.guildId);
  const { member } = interaction;
  if (desk.settings.verifiedRoles.every((id) => member.roles.cache.has(id))) throw new FormError('You already have access to this server.', 'Already Verified');
  if (!desk.settings.picture) return give(desk, interaction);
  const key = keyOf(interaction);
  const wrong = requireTries(key)?.wrong ?? 0;
  const code = Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  codes.set(key, { code, wrong, until: Date.now() + WAIT });
  const { embeds: [embed] } = notice(desk.store, interaction.guildId, "Enter the code from the picture. Select **Verify** again for a new one, or contact an administrator if you can't read it.", { title: 'Verification' });
  await interaction.reply({
    embeds: [embed.setImage('attachment://code.png')],
    files: [new AttachmentBuilder(await drawCode(code), { name: 'code.png' })],
    components: [row(new ButtonBuilder().setCustomId('protection:code').setLabel('Enter Code').setStyle(ButtonStyle.Primary))],
    flags: MessageFlags.Ephemeral,
  });
}

export const ask = (interaction: MessageComponentInteraction<'cached'>) =>
  interaction.showModal(
    new ModalBuilder().setCustomId('protection:answer').setTitle('Verification').addLabelComponents(
      new LabelBuilder().setLabel('Code').setTextInputComponent(new TextInputBuilder().setCustomId('code').setStyle(TextInputStyle.Short).setMinLength(LENGTH).setMaxLength(LENGTH + 5)),
    ),
  );

export async function answer(desk: Desk, interaction: ModalSubmitInteraction<'cached'>) {
  requireOpen(desk, interaction.guildId);
  const key = keyOf(interaction);
  const found = requireTries(key);
  if (!found?.code) throw new FormError('Select **Verify** for a new code.', 'Code Expired');
  if (interaction.fields.getTextInputValue('code').replace(/\s/g, '').toUpperCase() !== found.code) {
    // Each code can be tried once.
    codes.set(key, { code: '', wrong: found.wrong + 1, until: Date.now() + WAIT });
    throw new FormError("That didn't match the picture. Select **Verify** for a new code.", 'Incorrect Code');
  }
  codes.delete(key);
  await give(desk, interaction);
}

/** A button may have been there before the settings changed. */
function requireOpen({ settings, store }: Desk, guildId: string) {
  if (!settings.verify) throw new FormError("This server doesn't use verification anymore.", 'Verification Off');
  const lockdown = lockdowns(store).get(guildId);
  if (lockdown && !lockdown.dry) throw new FormError('Verification is paused while the server is protected from a raid. Try again later.', 'Verification Paused');
}

async function give({ settings, store }: Desk, interaction: MessageComponentInteraction<'cached'> | ModalSubmitInteraction<'cached'>) {
  const { guild, member } = interaction;
  const roles = givable(guild, settings.verifiedRoles);
  if (!roles.length) throw new FormError("The bot can't give you the verified role. Contact an administrator.", 'Verification Unavailable');
  await member.roles.add(roles, 'Verified');
  log(store, guild, 'protection', { title: 'Member Verified', quiet: true, who: member });
  await interaction.reply({ ...success('Verified', 'You now have access to this server.'), flags: MessageFlags.Ephemeral });
}
