// Draws Discord messages for previews.

import { h } from './lib.js';

/** Draws a message as Discord would. `names` maps ids of people, roles and channels to their names. */
export function drawMessage({ content, embed, image, buttons = [] }, names, botName) {
  const picture = image && h('img', { src: image, alt: 'Image card', className: 'card' });
  const box = embed && h('div', { className: 'embed' }, embed.title && h('strong', {}, ...format(embed.title, names)), h('p', {}, ...format(embed.description ?? '', names)), drawFields(embed.fields, names), picture);
  if (box) box.style.borderColor = `#${embed.color.toString(16).padStart(6, '0')}`;
  return h(
    'div',
    { className: 'message' },
    h('span', { className: 'picture', 'aria-hidden': 'true' }, botName[0]),
    h('div', {}, h('div', { className: 'author' }, botName, h('span', {}, 'APP')), content && h('p', {}, ...format(content, names)), box, !box && picture, buttons.length > 0 && drawButtons(buttons)),
  );
}

const drawFields = (fields, names) =>
  fields?.length > 0 &&
  h('dl', {}, fields.map((f) => h('div', {}, h('dt', {}, f.name), h('dd', {}, ...format(f.value, names)))));

// Discord's numbers for button styles. 0 is a menu.
const styles = ['menu', 'blue', 'gray', 'green', 'red'];

const drawButtons = (buttons) =>
  h('div', { className: 'buttons' }, buttons.map(({ label, emoji, style }) => h('span', { className: styles[style] }, emoji && `${emoji} `, label)));

/** The parts of Discord's formatting people use in greetings. */
function format(text, names) {
  const pattern = /<(@&?|#)!?(\d+)>|\*\*([^]+?)\*\*|\*([^*]+?)\*|__([^]+?)__|~~([^]+?)~~|`([^`]+)`|^-# (.+)$/gm;
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(end, match.index));
    end = match.index + match[0].length;
    const [, sigil, id, bold, italic, underline, strike, code, small] = match;
    if (id) parts.push(h('span', { className: 'mention' }, sigil[0] + (names[id] ?? 'unknown')));
    else if (code) parts.push(h('code', {}, code));
    else {
      const [tag, inner] = bold ? ['strong', bold] : italic ? ['em', italic] : underline ? ['u', underline] : strike ? ['s', strike] : ['small', small];
      parts.push(h(tag, {}, ...format(inner, names)));
    }
  }
  return [...parts, text.slice(end)].filter((part) => part !== '');
}
