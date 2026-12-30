import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type AutocompleteInteraction, type ButtonInteraction, type ChatInputCommandInteraction, type GuildMember } from 'discord.js';
import { defaultColor } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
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

async function send(desk: Desk, interaction: ChatInputCommandInteraction<'cached'> | ButtonInteraction<'cached'>, typed: string, isHidden: boolean) {
  const { member } = interaction;
  if (!isAllowed(desk.settings, member)) throw new FormError("You don't have permission to roll dice.");
  const plan = read(typed, desk.settings.sides);
  await interaction.deferReply({ ...(isHidden && { flags: MessageFlags.Ephemeral }) });
  const button = (id: string, label: string) => new ButtonBuilder().setCustomId(`roll:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary);
  // Fits: what was typed has at most 80 characters, and an id 100.
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button(`${isHidden ? 'hidden' : 'again'}:${[plan.text, plan.label].filter(Boolean).join(' ')}`, 'Roll Again'));
  if (isHidden) row.addComponents(button('reveal', 'Reveal'));
  await interaction.editReply({ files: [await build(desk, member, plan)], components: [row] });
}

export const rollDice = (interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) =>
  send(desk, interaction, interaction.options.getString('dice') ?? '', interaction.options.getBoolean('hidden') ?? false);

export async function press(interaction: ButtonInteraction<'cached'>, desk: Desk, action: string, typed: string) {
  if (action !== 'reveal') return send(desk, interaction, typed, action === 'hidden');
  const { attachments, components } = interaction.message;
  const picture = attachments.first();
  if (!picture) throw new FormError('This roll is no longer available.');
  // Without this button, it can't be shown twice.
  await interaction.update({ components: components.slice(0, 0) });
  await interaction.followUp({ files: [new AttachmentBuilder(picture.url, { name: 'roll.png', description: picture.description ?? undefined })] });
}

const EXAMPLES = [
  ['1d20', 'One d20'],
  ['2d6+3', 'Two d6, plus 3'],
  ['1d20+5 adv', 'Advantage. Use dis for disadvantage'],
  ['4d6kh3', 'Four d6, keep the highest 3'],
  ['6x 4d6kh3', 'The same, six times'],
  ['3d6!', 'Every 6 adds another die'],
  ['8d10>=7', 'Count the dice that reach 7'],
  ['4dF', 'Fate dice'],
  ['1d20+5 Stealth', 'With a label'],
];
/** What was typed comes first, since Discord picks the first one on Enter. The rest are examples. */
export async function suggest(interaction: AutocompleteInteraction<'cached'>) {
  const typed = interaction.options.getFocused().trim().slice(0, LONGEST);
  const examples = EXAMPLES.filter(([dice]) => dice !== typed && dice.toLowerCase().startsWith(typed.toLowerCase()));
  await interaction.respond([...(typed ? [{ name: `Roll ${typed}`, value: typed }] : []), ...examples.map(([value, help]) => ({ name: `Example: ${value} (${help})`, value }))]);
}
