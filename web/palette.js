// The command palette: one search for pages, settings, entries and actions.

import { entryTitle } from './fields.js';
import { h } from './lib.js';
import { picker } from './picker.js';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export const SHORTCUT = isMac ? '⌘K' : 'Ctrl K';
export const isShortcut = (event) => (isMac ? event.metaKey : event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k';

/** Everything there is to do. run is what happens when it's picked. */
function commands({ guilds, server, settingsOf, go, toggle, logOut }) {
  const all = [];
  const add = (group, label, run, more) => all.push({ value: String(all.length), group, label, run, ...more });
  const features = server?.modules.filter((m) => !m.alwaysOn) ?? [];
  const settingsPage = server?.modules.find((m) => m.alwaysOn);

  for (const m of features) add('Go To', m.name, () => go(m.id), { detail: m.enabled ? 'On' : 'Off' });
  if (settingsPage) {
    add('Go To', 'Dashboard Settings', () => go(settingsPage.id));
    add('Go To', 'Logs', () => go('logs'));
  }
  for (const guild of guilds) if (guild.hasBot && guild.id !== server?.id) add('Servers', guild.name, () => go(null, null, guild.id));
  if (server) add('Servers', 'All Servers', () => go(null, null, ''));

  for (const m of server?.modules ?? []) {
    const settings = settingsOf(m);
    let tab;
    for (const [key, field] of Object.entries(m.fields)) {
      tab = field.tab ?? tab;
      const place = [m.name, tab].filter(Boolean).join(', ');
      if (field.type !== 'list') {
        add('Settings', field.label, () => go(m.id, { key }), { detail: place, quiet: true });
        continue;
      }
      add('Add', `Add ${field.item}`, () => go(m.id, { key, add: true }), { detail: place });
      settings[key].forEach((item, index) => add('Entries', entryTitle(field, item, index, server), () => go(m.id, { key, index }), { detail: place, quiet: true }));
      // Settings of every entry lead to the list, since there may be no entry yet.
      for (const inner of Object.values(field.fields)) {
        if (!inner.entry) add('Settings', inner.label, () => go(m.id, { key }), { detail: `${m.name}, in each ${field.item}`, quiet: true });
      }
    }
  }
  for (const m of features) add('Turn On Or Off', `Turn ${m.enabled ? 'Off' : 'On'} ${m.name}`, () => toggle(m));
  add('Account', 'Log Out', logOut);
  return all;
}

export function openPalette(context) {
  if (document.querySelector('dialog.palette')) return;
  const options = commands(context);
  const pick = ([value]) => {
    dialog.close();
    options[value].run();
  };
  const dialog = h(
    'dialog',
    {
      className: 'palette',
      'aria-label': 'Search Everything',
      onclose: () => dialog.remove(),
      // The backdrop belongs to the dialog itself. Anywhere else, typing goes on.
      onclick: (event) => (event.target === dialog ? dialog.close() : dialog.querySelector('input')?.focus()),
    },
    h(
      'div',
      { className: 'palette-body' },
      picker({ id: 'palette-search', label: 'Search Everything', options, values: [], single: true, placeholder: 'Search pages, settings and actions', onchange: pick }),
      h('p', { className: 'keys' }, h('kbd', {}, '↑'), h('kbd', {}, '↓'), ' Move ', h('kbd', {}, 'Enter'), ' Open ', h('kbd', {}, 'Esc'), ' Close'),
    ),
  );
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('input').focus();
}

/** Shows a setting on the open page: its tab, the list entry if one is meant, and where it is. */
export function reveal({ key, index, add }) {
  const found = document.querySelector(`main [data-setting="${key}"]`);
  if (!found) return;
  const tab = found.closest('fieldset[data-tab]')?.dataset.tab;
  if (tab) [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent === tab)?.click();
  if (add) return found.querySelector('.items > [data-key=add]').click();
  const entry = index !== undefined && found.querySelectorAll('.items')[0]?.children[index];
  if (entry) entry.querySelector('details').open = true;
  // A setting that is hidden because of another one is shown by its section.
  const target = entry || (found.hidden ? found.closest('fieldset') : found);
  target.querySelector(entry ? 'summary' : 'input, select, textarea, button:not(.help)')?.focus({ preventScroll: true });
  target.scrollIntoView({ block: entry ? 'start' : 'center' });
  target.classList.add('found');
  setTimeout(() => target.classList.remove('found'), 1600);
}
