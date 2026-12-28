// A server's own colors. Everything else on the page is mixed from the two in style.css.

/** How bright a color looks, from 0 to 1. */
function brightness(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Above this, black text is easier to read than white. */
const LIGHT = 0.18;

/** Uses these colors, or the standard ones for null. */
export function applyTheme(theme) {
  const { dataset, style } = document.documentElement;
  for (const name of ['--accent', '--on-accent', '--ground']) style.removeProperty(name);
  delete dataset.light;
  if (!theme) return;
  style.setProperty('--accent', theme.accent);
  style.setProperty('--on-accent', brightness(theme.accent) > LIGHT ? '#14100a' : '#ffffff');
  style.setProperty('--ground', theme.background);
  if (brightness(theme.background) > LIGHT) dataset.light = '';
}
