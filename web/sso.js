// Single Sign-On: the page where a member agrees to log in to an app, and what administrators enter in that app.
import { api, iconOf, server } from './data.js';
import { h, isPhone } from './dom.js';
import { icon } from './icons.js';
import { outside, title } from './start.js';
import { ask, avatar, openSheet, say } from './ui.js';

/** At #sso/<server>/<request>. */
export async function visitPage(path) {
  const found = await api(path).catch((error) => {
    if (error.status !== 404) throw error;
    return null;
  });
  const go = async () => location.replace((await api(path, 'POST')).to);
  // They agreed before, so there is nothing to ask.
  if (found?.isKnown) await go();
  return () => {
    const page = (name, text, ...more) => outside(name, h('div', { className: 'servers-head', 'data-in': '' }, h('div', {}, title(name), found && h('p', { className: 'soft appeal-server' }, avatar(found.server.name, 'square tiny', iconOf(found.server)), found.server.name))), h('div', { className: 'appeal', 'data-in': '' }, h('p', {}, text), ...more));
    if (!found) return page('Login Expired', 'Go back to the app and log in again.');
    const leave = h('a', { className: 'button plain', href: found.cancel }, 'Cancel');
    if (found.isRejected) return page(`No Access to ${found.app}`, `Your roles in this server don't allow you to log in to ${found.app}.`, h('div', { className: 'actions' }, h('a', { className: 'button', href: found.cancel }, 'Go Back')));
    if (found.isKnown) return page(`Logging In to ${found.app}`, `Taking you to ${found.host}.`);
    const yes = h('button', { type: 'button', className: 'button', onclick: async () => {
      yes.disabled = true;
      await go().catch((error) => {
        yes.disabled = false;
        say('Not Logged In', { detail: error.status === 404 ? 'This login expired. Go back to the app and log in again.' : error.message, bad: true });
      });
    } }, 'Continue');
    return page(`Log In to ${found.app}`, `${found.host} will see your name, your picture, and which of its groups you are in.`, h('div', { className: 'actions' }, yes, leave));
  };
}

export async function openPage(address) {
  const path = address.split('/').slice(0, 3).join('/');
  const first = await api(path);
  return () => {
    const { body } = view(path, first);
    return outside('Connections', h('div', { className: 'servers-head', 'data-in': '' }, title('Connections')), h('div', { 'data-in': '' }, body));
  };
}
export async function tab(module) {
  const path = `page/${server.id}/${module.id}`;
  return view(path, await api(path));
}

const copy = (name, value) => h('button', { type: 'button', className: 'icon-button', 'aria-label': `Copy ${name}`, 'data-tip': 'Copy', onclick: () => navigator.clipboard.writeText(value).then(() => say(`${name} Copied`)) }, icon('copy'));
const row = (name, value, help) => h('div', { className: 'sso-row' }, h('dt', {}, name, help && h('small', {}, help)), h('dd', {}, h('code', {}, value), copy(name, value)));

function view(path, first) {
  const status = h('p', { className: 'soft', role: 'status' });
  const rows = h('div', {});
  function draw({ apps, ...all }) {
    rows.replaceChildren(...(apps.length ? apps.map((app) => h('button', { type: 'button', className: 'ticket-row', 'aria-haspopup': 'dialog', onclick: () => openOne(app, all) },
      h('strong', { className: 'i-name' }, app.name), h('span', { className: `badge ${app.hasSecret && app.enabled ? 'approved' : 'open'}` }, !app.enabled ? 'Off' : app.hasSecret ? 'Ready' : 'Needs a Secret')))
      : [h('div', { className: 'empty' }, icon('link'), h('strong', {}, 'No apps yet'), h('p', {}, 'Add one under General.'))]));
  }
  const load = () => api(path).then(draw, (error) => say('Failed to Load', { detail: error.message, bad: true }));
  function openOne(app, { issuer, discovery, authorize, token, userinfo, keys }) {
    const secret = h('div', {});
    const make = h('button', { type: 'button', className: 'button', onclick: () => (app.hasSecret ? ask({ title: 'Create a New Secret?', text: `${app.name} can't log anyone in until you enter the new one there.`, yes: 'Create Secret', onyes: create }) : create()) }, app.hasSecret ? 'New Secret' : 'Create Secret');
    async function create() {
      make.disabled = true;
      try {
        const made = await api(`${path}/${app.id}/secret`, 'POST');
        app.hasSecret = true;
        secret.replaceChildren(row('Client Secret', made.secret, 'Shown only once. Copy it now.'));
        make.textContent = 'New Secret';
        load();
      } catch (error) {
        say('Not Created', { detail: error.message, bad: true });
      }
      make.disabled = false;
    }
    openSheet({ title: app.name, middle: !isPhone(), content: h('div', {},
      h('p', { className: 'soft' }, 'Enter these in the app, under OpenID Connect, OIDC or OAuth.'),
      h('dl', { className: 'sso-rows' }, row('Issuer URL', issuer), row('Client ID', app.clientId), secret),
      h('details', { className: 'sso-more' }, h('summary', {}, 'More Addresses'), h('dl', { className: 'sso-rows' }, row('Discovery URL', discovery), row('Authorization URL', authorize), row('Token URL', token), row('User Info URL', userinfo), row('Keys URL', keys)))),
    foot: [make] });
  }
  draw(first);
  return { status, body: h('div', { className: 'tickets-view' }, h('div', { className: 'invite-list' }, h('div', { className: 'tickets sso-list' }, h('div', { className: 'ticket-row ticket-head', 'aria-hidden': 'true' }, ['App', 'Status'].map((n) => h('span', {}, n))), rows))) };
}
