// Colors as hue (0 to 360), saturation and value (0 to 1), which is how people pick them.

export function toHex(hue, saturation, value) {
  const channel = (n) => {
    const k = (n + hue / 60) % 6;
    return Math.round(255 * (value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return `#${[5, 3, 1].map((n) => channel(n).toString(16).padStart(2, '0')).join('')}`;
}

export function toHsv(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const value = Math.max(r, g, b);
  const range = value - Math.min(r, g, b);
  const sector = !range ? 0 : value === r ? ((g - b) / range + 6) % 6 : value === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { hue: sector * 60, saturation: value ? range / value : 0, value };
}

/** What someone typed as #rrggbb, or null: with or without the #, and short like #abc. */
export function readHex(text) {
  const [, short, long] = /^#?(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(text.trim()) ?? [];
  if (short) return `#${[...short].map((c) => c + c).join('')}`.toLowerCase();
  return long ? `#${long}`.toLowerCase() : null;
}
