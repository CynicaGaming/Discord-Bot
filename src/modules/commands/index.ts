import { log } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { defineModule } from '../../core/module.ts';
import { register, reply, runCommand, templates } from './run.ts';
import { check, settings } from './settings.ts';
import { addMember, baseVariables } from './variables.ts';

export default defineModule({
  id: 'commands',
  name: 'Custom Commands',
  description: 'Create your own slash commands.',
  look: {
    hue: 305,
    icon: ['M15.5 3.5 8.5 20.5'],
    sample: { embed: { title: 'Server Rules', description: '1. Be kind.\n2. No spoilers outside of the spoiler channel.\n3. Have fun.', color: 0xf2b84b } },
  },
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ManageRoles'],
  settings,
  noTest: true,
  check,
  custom: {
    commands: ({ commands }) => commands.map(register),
    async run(interaction, { settings, store }) {
      const command = settings.commands.find((c) => c.name === interaction.commandName);
      if (!command) throw new FormError('This command was removed.', 'No Longer Available');
      await runCommand(interaction, settings, command, store);
      log(store, interaction.guild, 'commands', { title: 'Command Used', quiet: true, action: `/${command.name}`, who: interaction.member, channelId: interaction.channelId });
    },
  },

  /** Shows the command being edited, with every reply it can give, as if this admin used it. */
  async messages({ settings, store }, member, focus = 0) {
    const command = settings.commands[focus] ?? settings.commands[0];
    if (!command) return [];
    const variables = baseVariables(member, member.guild.systemChannelId ?? '0', store.facts(member));
    for (const input of command.asks ? command.inputs : []) {
      if (input.kind === 'member') addMember(variables, input.name, member, store.facts(member));
      else variables.set(input.name, input.kind === 'number' ? '5' : input.name);
    }
    const all = templates(command);
    return (all.length ? all : ['']).map((template, i) => ({
      label: `/${command.name}${all.length > 1 ? `, Reply ${i + 1}` : ''}`,
      channel: '',
      message: reply(command, variables, member.guild, template, store),
    }));
  },
});
