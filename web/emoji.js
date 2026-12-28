// Finds emoji: the server's own first, then the standard ones Discord has. emoji.json is made from emojibase-data.

import { emojiIcon, h } from './lib.js';

const TONES = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'];
/** The skin tone new picks get: 0 for none, or a position in TONES counted from 1. The same for every field. */
let tone = 0;

let standard;
const load = () =>
  (standard ??= fetch('/emoji.json')
    .then((response) => response.json())
    .then((groups) => groups.flatMap(([group, list]) => list.map(([value, label, tags, tones]) => ({ value, label, tags, tones, emoji: value, group })))));

const own = (emojis) => emojis.map(({ value, name }) => ({ value, label: name, tags: '', emoji: value, group: 'This Server' }));
const inTone = (option, n) => (n && option.tones ? { ...option, value: option.tones[n - 1], emoji: option.tones[n - 1], label: `${option.label}, ${TONES[n - 1]} skin tone` } : option);

/** Copied emoji may lack the invisible mark that makes them colorful. */
const plain = (value) => value.replaceAll('\uFE0F', '');
/** The emoji written like this, in any skin tone. */
function exactly(value, all) {
  for (const option of all) {
    if (plain(option.value) === plain(value)) return option;
    const n = option.tones?.findIndex((toned) => plain(toned) === plain(value)) ?? -1;
    if (n >= 0) return inTone(option, n + 1);
  }
}

export async function findEmoji(text, emojis) {
  const all = [...own(emojis), ...(await load())];
  const pasted = text && exactly(text, all);
  if (pasted) return [pasted];
  const rank = ({ label, tags }) => {
    const name = label.toLowerCase();
    if (name.startsWith(text)) return 0;
    if (name.includes(text)) return 1;
    return ` ${tags}`.includes(` ${text}`) ? 2 : 3;
  };
  const found = text ? all.filter((o) => rank(o) < 3).sort((a, b) => rank(a) - rank(b)) : all;
  return found.map((option) => inTone(option, tone));
}

/** What is picked, also when it was typed as text before there was a list, such as :party:. */
export async function nameEmoji(values, emojis) {
  const all = [...own(emojis), ...(await load())];
  return values.flatMap((value) => {
    const found = exactly(value, all) ?? all.find((o) => o.group === 'This Server' && `:${o.label}:` === value);
    return found ? [{ ...found, value }] : [];
  });
}

/** Goes to the next skin tone with every click. `refresh` shows the list again. */
export function toneButton(refresh) {
  const button = h('button', { type: 'button', className: 'tone', onmousedown: (e) => e.preventDefault(), onclick: () => ((tone = (tone + 1) % 6), draw(), refresh()) });
  const draw = () => {
    button.replaceChildren(emojiIcon(['👋', '👋🏻', '👋🏼', '👋🏽', '👋🏾', '👋🏿'][tone]));
    button.title = `Skin Tone: ${tone ? TONES[tone - 1] : 'default'}`;
    button.setAttribute('aria-label', button.title);
  };
  draw();
  return button;
}
