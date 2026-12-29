import { DiscordAPIError, GatewayIntentBits, type Guild, type GuildMember } from 'discord.js';
import { log, logFailure } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { fail } from '../../core/output.ts';
import type { Store } from '../../core/store.ts';

type Job = { done: number; all: number };
// shortcut: a restart ends it. Pressing the button again goes on where it stopped, since those who have the roles are skipped.
const jobs = new Map<string, Job>();

const people = (n: number, what: string) => `${n.toLocaleString('en-US')} ${n === 1 ? what : `${what}s`}`;

/** Gives everyone who is here already what newcomers get. Goes on in the background, at the pace Discord allows. */
export async function giveToExisting(
  { guild, by, bots, lacks, give, goesOn, wait, store }: {
    guild: Guild;
    by: GuildMember;
    bots: boolean;
    /** Whether a member still needs any of the roles. */
    lacks: (member: GuildMember) => boolean;
    give: (member: GuildMember) => Promise<unknown>;
    /** False once the module is turned off. */
    goesOn: () => boolean;
    /** For those who haven't accepted the server's rules yet. */
    wait: (member: GuildMember) => void;
    store: Store;
  },
) {
  const what = bots ? 'bot' : 'member';
  const running = jobs.get(guild.id);
  if (running) throw new FormError(`Already in progress: ${running.done.toLocaleString('en-US')} of ${people(running.all, 'member')} done.`);
  if (!guild.client.options.intents.has(GatewayIntentBits.GuildMembers)) throw new FormError('Server Members Intent must be turned on in the Discord Developer Portal first.');
  const job: Job = { done: 0, all: 0 };
  jobs.set(guild.id, job);
  try {
    const members = [...(await guild.members.fetch()).values()].filter((m) => m.user.bot === bots && lacks(m));
    const ready = members.filter((m) => bots || !m.pending);
    for (const member of members) if (!ready.includes(member)) wait(member);
    job.all = ready.length;
    if (!ready.length) {
      jobs.delete(guild.id);
      return `Every ${what} already has these roles.`;
    }
    void (async () => {
      let failed = 0;
      try {
        for (const member of ready) {
          if (!goesOn()) break;
          await give(member).catch((error) => {
            // Left in the meantime.
            if (error instanceof DiscordAPIError && error.code === 10007) return;
            failed++;
            logFailure(store, guild, 'autorole', error, { who: member });
          });
          job.done++;
        }
        const action = [`${people(job.done - failed, what)} received roles`, failed && `${people(failed, what)} didn't`, job.done < job.all && 'Stopped early'].filter(Boolean).join('. ');
        log(store, guild, 'autorole', { title: 'Roles Given to Existing Members', level: failed ? 'warning' : 'info', action, who: by });
      } finally {
        jobs.delete(guild.id);
      }
    })().catch((error) => fail('autorole', `Couldn't give roles to existing members in ${guild.name}`, error));
    return `Giving roles to ${people(ready.length, what)}. Completion is reported on the Logs page.`;
  } catch (error) {
    jobs.delete(guild.id);
    throw error;
  }
}
