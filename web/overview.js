// A server's first page: all its modules as a keyboard, what needs attention, and what happened last.

import { icon } from './icons.js';
import { key, named } from './key.js';
import { api, h, picture } from './lib.js';

const ago = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });
function since(at) {
  const minutes = Math.round((at - Date.now()) / 60_000);
  if (minutes > -60) return ago.format(minutes, 'minute');
  return minutes > -48 * 60 ? ago.format(Math.round(minutes / 60), 'hour') : ago.format(Math.round(minutes / 1440), 'day');
}

export function drawOverview(server) {
  const settingsPage = server.modules.find((m) => m.alwaysOn);
  const modules = server.modules.filter((m) => m !== settingsPage);
  const byId = Object.fromEntries(server.modules.map((m) => [m.id, m]));
  const cap = (module, name = module.name) =>
    named(key(module, { tag: 'a', className: 'cap', isOn: module.enabled || module.alwaysOn, href: `#${server.id}/${module.id}` }, h('span', { className: 'legend' }, name), h('span', { className: 'hidden' }, module.alwaysOn ? '' : module.enabled ? ', On' : ', Off')), module);
  const limping = modules.filter((m) => m.enabled && m.missing);

  // Only administrators may read the logs.
  const latest = settingsPage && h('section', { className: 'panel latest', hidden: true });
  if (latest) {
    api(`servers/${server.id}/log`).then(
      ({ entries }) => {
        latest.hidden = !entries.length;
        latest.replaceChildren(
          h('h2', {}, 'Latest'),
          h('ol', {}, entries.slice(0, 7).map(({ at, moduleId, title, userName, channel }) =>
            h('li', {}, key(byId[moduleId] ?? { name: moduleId }, { className: 'mini' }), h('div', {}, h('strong', {}, title), h('span', {}, [userName, channel && `#${channel}`].filter(Boolean).join(' in '))), h('time', { dateTime: new Date(at).toISOString() }, since(at))),
          )),
          h('a', { className: 'button plain', href: `#${server.id}/logs` }, 'All Logs'),
        );
      },
      // The keyboard is what matters here. The Logs page says what is wrong.
      () => {},
    );
  }

  return h(
    'main',
    { className: 'overview' },
    h('header', { className: 'title' }, picture('icons', server), h('div', {}, h('h1', {}, server.name), h('p', {}, `${modules.filter((m) => m.enabled).length} of ${modules.length} modules on`))),
    limping.length > 0 &&
      h('section', { className: 'panel attention' }, h('h2', {}, icon('warning'), 'Needs Attention'), h('ul', {}, limping.map((m) =>
        h('li', {}, key(m, { className: 'mini' }), h('div', {}, h('strong', {}, m.name), h('span', {}, `The bot is missing: ${m.missing}`))),
      )), h('a', { className: 'button', href: server.invite, target: '_blank', rel: 'noopener' }, 'Grant Permissions')),
    h('div', { className: 'case' }, h('div', { className: 'plate' }, modules.map((m) => cap(m)), settingsPage && cap(settingsPage, 'Dashboard Settings'))),
    latest,
  );
}
