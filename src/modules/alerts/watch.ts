import type { Client, Guild } from 'discord.js';
import { log, logFailure } from '../../core/log.ts';
import type { AnyModule } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import type { Store } from '../../core/store.ts';
import { DAY, MINUTE } from '../../core/time.ts';
import { bluesky } from './bluesky.ts';
import { seen, type Place } from './data.ts';
import { kick } from './kick.ts';
import { buildAlert } from './message.ts';
import { rss } from './rss.ts';
import type { Alert, AlertSettings } from './settings.ts';
import type { Post, Site } from './sites.ts';
import { twitch } from './twitch.ts';
import { youtube } from './youtube.ts';

export const SITES: Site[] = [twitch, kick, youtube, bluesky, rss];

/** A stream that stops and comes back within this time is still the same one. */
const BREAK = 10 * MINUTE;
/** After so many failed looks in a row, the servers are told. */
const PATIENCE = 5;

const WANTS = { stream: 'streams', video: 'videos', short: 'shorts', post: 'enabled' } as const;
const NEWS = { stream: 'is live', video: 'has a new video', short: 'has a new Short', post: 'has a new post' };

/** Whether the bot has the keys it needs to ask a website anything. */
export const isReady = (site: Site) => site.keys.every((key) => process.env[key]);

export const alertsFor = (settings: AlertSettings, site: Site) => (settings[site.id] as Alert[]).filter((alert) => alert.enabled);

interface Follower {
  guild: Guild;
  settings: AlertSettings;
  alerts: Alert[];
}

/** Every account that some server has an alert for. */
function followers(client: Client, store: Store, module: AnyModule, site: Site) {
  const found = new Map<string, Follower[]>();
  for (const guild of client.guilds.cache.values()) {
    const { enabled, settings } = store.get(guild.id, module) as unknown as { enabled: boolean; settings: AlertSettings };
    if (!enabled) continue;
    for (const [account, alerts] of Map.groupBy(alertsFor(settings, site), (alert) => site.read(alert.account))) {
      if (account) found.set(account, [...(found.get(account) ?? []), { guild, settings, alerts }]);
    }
  }
  return found;
}

/** When each website is due next, and how often in a row it didn't answer. */
export const state = new Map<Site, { due: number; failures: number }>();

/** Looks at the websites that are due. Doesn't wait for them, so that they can't hold up the other modules. */
export function watch(client: Client, store: Store, module: AnyModule, now = Date.now()) {
  return SITES.filter(isReady).map(async (site) => {
    const accounts = followers(client, store, module, site);
    // Every time, so that a new alert counts from the moment it was saved.
    seen(store).follow(site.id, [...accounts].flatMap(([account, all]) => all.map(({ guild }): Place => [guild.id, site.id, account])), now);
    const { due, failures } = state.get(site) ?? { due: 0, failures: 0 };
    if (now < due || !accounts.size) return;
    // Until it is done, nothing is due.
    state.set(site, { due: Infinity, failures });
    let failed = 0;
    try {
      await look(store, site, accounts, now);
    } catch (error) {
      failed = failures + 1;
      if (failed === 1 || failed === PATIENCE) fail('alerts', `Couldn't check ${site.name}`, error);
      if (failed === PATIENCE) {
        for (const guild of new Set([...accounts.values()].flat().map((f) => f.guild))) {
          log(store, guild, module.id, { title: `${site.name} Alerts Delayed`, level: 'warning', action: `${site.name} isn't responding. Alerts resume automatically once it does.` });
        }
      }
    }
    state.set(site, { due: now + site.pace(accounts.size), failures: failed });
  });
}

/** Posts what is new since the last look. */
export async function look(store: Store, site: Site, accounts: Map<string, Follower[]>, now: number) {
  const posts = await site.look([...accounts.keys()]);
  // One server at a time per account, but an account with many servers at once.
  await Promise.all([...accounts].flatMap(([account, all]) => all.map((follower) => tell(store, site, account, follower, posts.get(account) ?? [], now).catch((error) => logFailure(store, follower.guild, 'alerts', error)))));
}

async function tell(store: Store, site: Site, account: string, { guild, settings, alerts }: Follower, posts: Post[], now: number) {
  // Discord has an outage. What is new now still is when it's over.
  if (!guild.available) return;
  const place: Place = [guild.id, site.id, account];
  const table = seen(store);
  const known = table.of(place);
  const added = known.find(({ item }) => !item)?.at ?? now;

  for (const post of posts) {
    // The one we know, or one that stopped a moment ago.
    const same = known.find(({ item }) => item === post.id) ?? known.find(({ item, live_at }) => post.live && live_at > now - BREAK && !posts.some(({ id }) => id === item));
    if (same) {
      if (post.live) table.goesOn(place, same.item, post.id, now);
      continue;
    }
    const isOld = post.at <= added || (!post.live && post.at < now - DAY);
    if (isOld && !post.live) continue;
    // Written down first: rather no alert than the same one over and over.
    table.add(place, post.id, now, post.live);
    if (!isOld) await announce(store, site, post, { guild, settings, alerts }, place);
  }

  for (const { item, live_at, posts: sent } of table.of(place)) {
    if (!live_at || live_at > now - BREAK) continue;
    table.ended(place, item);
    if (!settings.deleteEnded) continue;
    for (const [channelId, messageId] of JSON.parse(sent) as [string, string][]) {
      const channel = guild.channels.cache.get(channelId);
      // It may be gone already.
      if (channel?.isTextBased()) await channel.messages.delete(messageId).catch(() => {});
    }
  }
}

async function announce(store: Store, site: Site, post: Post, { guild, settings, alerts }: Follower, place: Place) {
  const sent: [string, string][] = [];
  for (const alert of alerts) {
    if (alert[WANTS[post.kind]] === false) continue;
    const channel = guild.channels.cache.get(alert.channel ?? '');
    try {
      if (!channel?.isSendable()) throw new Error(`The channel for the ${site.name} alert for ${post.name} no longer exists`);
      const message = await channel.send(buildAlert({ settings, store }, site, alert, post, guild));
      sent.push([channel.id, message.id]);
      log(store, guild, 'alerts', { title: 'Alert Posted', action: `${post.name} ${NEWS[post.kind]} on ${site.name}`, channelId: channel.id, url: message.url });
    } catch (error) {
      logFailure(store, guild, 'alerts', error, { title: "Alert Failed", channelId: channel?.id });
    }
  }
  if (post.live && sent.length) seen(store).posted(place, post.id, sent);
}
