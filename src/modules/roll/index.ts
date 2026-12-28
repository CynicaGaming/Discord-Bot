import { randomInt } from 'node:crypto';
import { SlashCommandBuilder } from 'discord.js';
import { defineModule } from '../../core/module.ts';

export default defineModule({
  id: 'roll',
  name: 'Dice Roller',
  description: 'Adds a /roll command.',
  look: {
    hue: 95,
    icon: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z', 'M16 8h.01', 'M8 8h.01', 'M8 16h.01', 'M16 16h.01', 'M12 12h.01'],
    sample: { content: 'You rolled **5** (1 to 6).' },
  },
  settings: {
    sides: { type: 'number', label: 'Default Sides', help: 'For a roll where nobody says how many sides the dice have.', default: 6, min: 2, max: 1000 },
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
