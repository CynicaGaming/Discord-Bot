// Single Sign-On: the page where a member agrees to log in to an app, and what administrators enter in that app.
import { api, iconOf, server } from './data.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { outside, title } from './start.js';
import { ask, avatar, say } from './ui.js';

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

const copy = (name, value) => h('button', { type: 'button', className: 'icon-button', 'aria-label': `Copy ${name}`, 'data-tip': 'Copy', onclick: () => navigator.clipboard.writeText(value).then(() => say(`${name} Copied`)) }, icon('copy'));
const row = (name, value, help) => h('div', { className: 'sso-row' }, h('dt', {}, name, help && h('small', {}, help)), h('dd', {}, h('code', {}, value), copy(name, value)));

/** What administrators enter in the app, among its settings. */
export function connection(module, item) {
  const path = `page/${server.id}/${module.id}`;
  const body = h('div', { className: 'row sso' });
  const note = (text) => body.replaceChildren(h('p', { className: 'soft' }, text));
  async function draw() {
    // The bot only knows what is saved.
    if (!module.enabled || !module.settings.apps.some(({ id }) => id === item.id)) return note(`${module.enabled ? 'Save' : 'Install the module and save'} to get the Issuer URL, Client ID and Client Secret.`);
    // What was created stays readable when something else is saved.
    if (body.querySelector('dl')) return;
    try {
      const { apps, ...addresses } = await api(path);
      show(apps.find(({ id }) => id === item.id), addresses);
    } catch (error) {
      note(error.message);
    }
  }
  function show(app, { issuer, discovery, authorize, token, userinfo, keys }) {
    const secret = h('div', {});
    const make = h('button', { type: 'button', className: 'button plain', onclick: () => (app.hasSecret ? ask({ title: 'Create a New Secret?', text: `${item.name} can't log anyone in until you enter the new one there.`, yes: 'Create Secret', onyes: create }) : create()) }, app.hasSecret ? 'New Client Secret' : 'Create Client Secret');
    async function create() {
      make.disabled = true;
      try {
        const made = await api(`${path}/${app.id}/secret`, 'POST');
        app.hasSecret = true;
        secret.replaceChildren(row('Client Secret', made.secret, 'Shown only once. Copy it now.'));
        make.textContent = 'New Client Secret';
      } catch (error) {
        say('Not Created', { detail: error.message, bad: true });
      }
      make.disabled = false;
    }
    body.replaceChildren(h('p', { className: 'soft' }, 'Enter these in the app, under OpenID Connect, OIDC or OAuth.'),
      h('dl', { className: 'sso-rows' }, row('Issuer URL', issuer), row('Client ID', app.clientId), secret), make,
      h('details', { className: 'sso-more' }, h('summary', {}, 'More Addresses'), h('dl', { className: 'sso-rows' }, row('Discovery URL', discovery), row('Authorization URL', authorize), row('Token URL', token), row('User Info URL', userinfo), row('Keys URL', keys))));
  }
  draw();
  return { draw, element: h('section', { className: 'group' }, h('div', { className: 'section-head' }, h('h2', {}, 'Connection')), h('div', { className: 'body' }, body)) };
}
