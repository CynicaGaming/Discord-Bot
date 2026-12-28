// The front page: a keyboard to try. Each key shows something its module might post.

import { blanks, key } from './key.js';
import { h } from './lib.js';
import { drawMessage } from './message.js';

export function drawLanding(brand, loginUrl) {
  const names = { 0: 'You' };
  const modules = brand.modules.filter((m) => m.look?.sample);
  const screen = h('div', { className: 'stage', 'aria-live': 'polite' });
  const keys = modules.map((module) => key(module, { tag: 'button', type: 'button', title: module.name, 'aria-label': module.name, onclick: () => show(module) }));

  function show(module) {
    keys.forEach((k, i) => k.setAttribute('aria-pressed', modules[i] === module));
    const { sample } = module.look;
    screen.replaceChildren(
      h('h2', {}, module.name),
      h('p', { className: 'about' }, module.description),
      drawMessage({ content: '', embed: null, image: null, ...sample }, names, brand.name),
    );
  }
  if (modules.length) show(modules.find((m) => m.id === 'reactionroles') ?? modules[0]);

  return h(
    'main',
    { className: 'landing' },
    h(
      'div',
      { className: 'pitch' },
      h('h1', {}, brand.tagline),
      h('div', { className: 'actions' }, h('a', { className: 'button large', href: loginUrl }, 'Log In With Discord'), h('a', { className: 'button plain large', href: brand.invite }, 'Add To A Server')),
    ),
    h('div', { className: 'demo' }, h('div', { className: 'case', role: 'group', 'aria-label': 'Modules' }, h('div', { className: 'plate' }, keys, blanks(keys.length, 4))), screen),
  );
}
