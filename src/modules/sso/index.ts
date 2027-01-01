import { GatewayIntentBits } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { HttpError } from '../../core/http.ts';
import { publicUrl } from '../../core/address.ts';
import { isAdmin } from '../../core/dashboard.ts';
import { log } from '../../core/log.ts';
import { defineModule } from '../../core/module.ts';
import { sso, tables } from './data.ts';
import { describeProvider, issuerOf, lookForLost, open, visit, type Desk } from './provider.ts';
import { check, settings } from './settings.ts';

/** How often it looks for members who lost access. */
const EVERY = 30_000;
let last = 0;

const module = defineModule({
  id: 'sso',
  name: 'Single Sign-On',
  description: 'Members log in to your own apps and websites with Discord, and roles decide who gets in.',
  look: { hue: 45, icon: ['M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z', 'M16.5 7.5h.01'] },
  // To hear at once who left or lost a role.
  intents: [GatewayIntentBits.GuildMembers],
  tables,
  settings,
  check,
  noTest: true,
  // Whoever changes this decides who gets into other apps.
  adminOnly: true,

  async saved({ settings, store, enabled }, guild) {
    sso(store).keep(guild.id, settings.apps.map(({ id }) => id));
    if (!enabled) return;
    const everyone = settings.apps.filter((app) => app.enabled && !app.allowedRoles.length).map(({ name }) => name);
    if (everyone.length) return `Every member of the server can log in to ${everyone.join(', ')}. Select Allowed Roles to change that.`;
  },

  async tick(client, store) {
    if (Date.now() - last < EVERY || !publicUrl()) return;
    last = Date.now();
    lookForLost(function* (): Generator<Desk> {
      for (const guild of client.guilds.cache.values()) {
        const { enabled, settings } = store.get(guild.id, module);
        // During an outage, nobody seems to be there.
        if (enabled && guild.available) yield { settings: settings as any, store, guild };
      }
    });
  },

  open: { path: 'sso', answer: open },
  visitor: { path: 'sso', answer: visit },
  page: {
    mayOpen: (_, member) => isAdmin(member),
    async answer({ settings, store, guild }, { member, method, path: [appId, ...rest] }) {
      const data = sso(store);
      if (method === 'GET' && !appId) {
        const issuer = issuerOf(guild.id);
        const { authorization_endpoint: authorize, token_endpoint: token, userinfo_endpoint: userinfo, jwks_uri: keys } = describeProvider(issuer);
        return { issuer, discovery: `${issuer}/.well-known/openid-configuration`, authorize, token, userinfo, keys, apps: settings.apps.map(({ id, name, enabled }) => ({ id, name, enabled, ...data.clientOf(guild.id, id) })) };
      }
      const app = settings.apps.find(({ id }) => id === appId);
      if (method !== 'POST' || rest.join() !== 'secret') throw new HttpError(404, 'Not found.');
      if (!app) throw new FormError('This app no longer exists.');
      data.clientOf(guild.id, app.id);
      const secret = data.newSecret(guild.id, app.id);
      log(store, guild, 'sso', { title: 'Client Secret Created', action: app.name, who: member });
      return { secret };
    },
  },
});

export default module;
