import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type ButtonInteraction, type ChatInputCommandInteraction, type GuildMember } from 'discord.js';
import { defaultColor } from '../../core/embed.ts';
import { denied, FormError } from '../../core/form.ts';
import type { Context } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import { drawRoll } from './draw.ts';
import { LONGEST, read, roll, type Outcome, type Roll } from './notation.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;

/** For whoever can't see the picture. */
function describe({ text, label }: Roll, outcomes: Outcome[], name: string) {
  const results = outcomes.map(({ dice, total, counts, natural }) => {
    const all = dice.map(({ value, kept }) => (kept ? value : `${value} dropped`)).join(', ');
    return `${total}${counts ? ` ${total === 1 ? 'success' : 'successes'}` : ''}${natural ? ` (natural ${natural})` : ''} from ${all}`;
  });
  return `${name} rolled ${text}${label && ` for ${label}`}: ${results.join('; ')}`.slice(0, 1024);
}

export async function build({ settings, store }: Desk, member: GuildMember, plan: Roll, outcomes = Array.from({ length: plan.times }, () => roll(plan))) {
  const name = member.displayName;
  const picture = await drawRoll(plan, outcomes, name, settings.color || defaultColor(store, member.guild.id));
  return new AttachmentBuilder(picture, { name: 'roll.png', description: describe(plan, outcomes, name) });
}

async function send(desk: Desk, interaction: ChatInputCommandInteraction<'cached'> | ButtonInteraction<'cached'>, typed: string, isHidden: boolean, label?: string | null) {
  const { member } = interaction;
  if (!isAllowed(desk.settings, member)) throw denied('roll dice');
  const plan = read(typed, desk.settings.sides);
  if (label?.trim()) plan.label = label.trim();
  // Everything after a # is the label, even if it looks like dice.
  const again = [plan.text, plan.label].filter(Boolean).join(' # ');
  if (again.length > LONGEST + 3) throw new FormError(`Enter up to ${LONGEST} characters for the dice and label together.`, 'Roll Too Long');
  await interaction.deferReply({ ...(isHidden && { flags: MessageFlags.Ephemeral }) });
  const button = (id: string, label: string) => new ButtonBuilder().setCustomId(`roll:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button(`${isHidden ? 'hidden' : 'again'}:${again}`, 'Roll Again'));
  if (isHidden) row.addComponents(button('reveal', 'Reveal'));
  await interaction.editReply({ files: [await build(desk, member, plan)], components: [row] });
}

export const rollDice = (interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) =>
  send(desk, interaction, interaction.options.getString('dice') ?? '', interaction.options.getBoolean('hidden') ?? false, interaction.options.getString('label'));

export async function press(interaction: ButtonInteraction<'cached'>, desk: Desk, action: string, typed: string) {
  if (action !== 'reveal') return send(desk, interaction, typed, action === 'hidden');
  const { attachments, components } = interaction.message;
  const picture = attachments.first();
  if (!picture) throw new FormError('The picture of this roll is gone. Roll again with `/roll`.', 'No Longer Available');
  // Without this button, it can't be shown twice.
  await interaction.update({ components: components.slice(0, 0) });
  await interaction.followUp({ files: [new AttachmentBuilder(picture.url, { name: 'roll.png', description: picture.description ?? undefined })] });
}
