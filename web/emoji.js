// Finds emoji: the server's own first, then the standard ones. emoji.json is made from the emojibase-data package.

let standard;
const load = () =>
  (standard ??= fetch('/emoji.json')
    .then((response) => response.json())
    .then((groups) => groups.flatMap(([group, list]) => list.map(([value, label, tags]) => ({ value, label, tags, emoji: value, group })))));

const own = (emojis) => emojis.map(({ value, name }) => ({ value, label: name, tags: '', emoji: value, group: 'This Server' }));
/** Copied emoji may lack the invisible mark that makes them colorful. */
const plain = (value) => value.replaceAll('\uFE0F', '');

export async function findEmoji(text, emojis) {
  const all = [...own(emojis), ...(await load())];
  if (!text) return all;
  const rank = ({ value, label, tags }) => {
    const name = label.toLowerCase();
    if (name.startsWith(text) || plain(value) === plain(text)) return 0;
    if (name.includes(text)) return 1;
    return ` ${tags}`.includes(` ${text}`) ? 2 : 3;
  };
  return all.filter((o) => rank(o) < 3).sort((a, b) => rank(a) - rank(b));
}

/** What is picked, also when it was typed as text before there was a list, such as :party:. */
export async function nameEmoji(values, emojis) {
  const all = [...own(emojis), ...(await load())];
  return values.flatMap((value) => {
    const found = all.find((o) => plain(o.value) === plain(value) || (o.group === 'This Server' && `:${o.label}:` === value));
    return found ? [{ ...found, value }] : [];
  });
}
