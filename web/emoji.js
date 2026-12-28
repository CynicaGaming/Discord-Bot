// Finds emoji: the server's own first, then the standard ones.

let standard;
const load = () =>
  (standard ??= fetch('/emoji.json')
    .then((response) => response.json())
    .then((list) => list.map(([value, label, tags]) => ({ value, label, tags, emoji: value, group: 'Standard' }))));

const own = (emojis) => emojis.map(({ value, name }) => ({ value, label: name, tags: '', emoji: value, group: 'This Server' }));

export async function findEmoji(text, emojis) {
  const all = [...own(emojis), ...(await load())];
  if (!text) return all;
  const rank = ({ label, tags }) => {
    const name = label.toLowerCase();
    if (name.startsWith(text)) return 0;
    if (name.includes(text)) return 1;
    return ` ${tags}`.includes(` ${text}`) ? 2 : 3;
  };
  return all.filter((o) => rank(o) < 3).sort((a, b) => rank(a) - rank(b));
}

export const nameEmoji = async (values, emojis) => [...own(emojis), ...(await load())].filter((o) => values.includes(o.value));
