import { randomInt } from 'node:crypto';
import { SlashCommandBuilder } from 'discord.js';
import { defineModule } from '../../core/module.ts';

export default defineModule({
  id: 'roll',
  name: 'Dice Roller',
  description: 'Adds a /roll command.',
  settings: {
    sides: { type: 'number', label: 'Default Sides', default: 6, min: 2, max: 1000 },
  },
  commands: [
    {
      data: new SlashCommandBuilder()
        .setName('roll')
        .setDescription('Roll a die')
        .addIntegerOption((o) =>
          o.setName('sides').setDescription('How many sides the die has').setMinValue(2).setMaxValue(1000),
        )
        .toJSON(),
      run(interaction, { settings }) {
        const sides = interaction.options.getInteger('sides') ?? settings.sides;
        return interaction.reply(`You rolled **${randomInt(1, sides + 1)}** (1 to ${sides}).`);
      },
    },
  ],
});
