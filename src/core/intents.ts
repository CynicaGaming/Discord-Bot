import { ApplicationFlags, GatewayIntentBits, REST, Routes, type RESTGetCurrentApplicationResult } from 'discord.js';
import type { AnyModule } from './module.ts';
import { caution } from './output.ts';

/** Kinds of data that are off until the bot's owner turns them on in the Developer Portal. */
const SWITCHES = new Map([
  [GatewayIntentBits.GuildMembers, { name: 'Server Members Intent', flags: ApplicationFlags.GatewayGuildMembers | ApplicationFlags.GatewayGuildMembersLimited }],
  [GatewayIntentBits.MessageContent, { name: 'Message Content Intent', flags: ApplicationFlags.GatewayMessageContent | ApplicationFlags.GatewayMessageContentLimited }],
  [GatewayIntentBits.GuildPresences, { name: 'Presence Intent', flags: ApplicationFlags.GatewayPresence | ApplicationFlags.GatewayPresenceLimited }],
]);

/** What the features want, minus what is switched off. Asking Discord for that would stop the whole bot from starting. */
export async function usableIntents(token: string, modules: AnyModule[]) {
  const app = (await new REST().setToken(token).get(Routes.currentApplication())) as RESTGetCurrentApplicationResult;
  const wanted = new Set([GatewayIntentBits.Guilds, GatewayIntentBits.GuildExpressions, ...modules.flatMap((m) => m.intents ?? [])]);
  for (const [intent, { name, flags }] of SWITCHES) {
    if (!wanted.has(intent) || (app.flags ?? 0) & flags) continue;
    wanted.delete(intent);
    const affected = modules.filter((m) => m.intents?.includes(intent)).map((m) => m.name);
    caution('Discord', `${name} is off, which limits ${affected.join(', ')}. Turn it on in the Developer Portal, on the Bot page, then restart`);
  }
  return [...wanted];
}
