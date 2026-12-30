import { SlashCommandBuilder } from 'discord.js';
import { defineModule } from '../../core/module.ts';
import { build, press, rollDice } from './actions.ts';
import { LONGEST, read, type Outcome } from './notation.ts';
import { settings } from './settings.ts';

const EXAMPLE = '1d20+5 adv Stealth';
const die = (value: number, kept: boolean) => ({ value, sides: 20, kept });
const RESULT: Outcome = { dice: [die(8, false), die(17, true)], total: 22, sum: '17 + 5', counts: false };

export default defineModule({
  id: 'roll',
  name: 'Dice Roller',
  description: 'Rolls dice of any kind, and draws them.',
  look: {
    hue: 95,
    icon: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z', 'M16 8h.01', 'M8 8h.01', 'M8 16h.01', 'M16 16h.01', 'M12 12h.01'],
    sample: { content: 'You rolled **5** (1 to 6).' },
  },
  settings,
  // Without a channel there is nowhere to send one.
  noTest: true,
  commands: [
    {
      data: new SlashCommandBuilder()
        .setName('roll')
        .setDescription('Roll dice')
        .addStringOption((o) => o.setName('dice').setDescription('Any dice you like, such as 5d6, 3d3+2 or 1d20 adv').setMaxLength(LONGEST))
        .addStringOption((o) => o.setName('label').setDescription('What the roll is for, such as Stealth').setMaxLength(50))
        .addBooleanOption((o) => o.setName('hidden').setDescription('Shows the result to nobody else, until you reveal it'))
        .toJSON(),
      run: rollDice,
    },
  ],
  async component(interaction, desk, action, ...typed) {
    if (interaction.isButton() && interaction.inCachedGuild()) await press(interaction, desk, action, typed.join(':'));
  },
  messages: async (desk, member) => [{ label: 'Roll', channel: '', message: { files: [await build(desk, member, read(EXAMPLE, 6), [RESULT])] } }],
});
