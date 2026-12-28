// Light or dark, and a server's own colors. Everything else on the page is mixed from the few in style.css.
import { repaint } from './backdrop.js';
import { isQuiet, setMotion } from './motion.js';

const { dataset, style } = document.documentElement;
/** What this visitor picked, or their system does. Set by look.js. */
let isLight = 'light' in dataset;
let own = false;

/** How bright a color looks, from 0 to 1. */
function brightness(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Above this, black text is easier to read than white. */
const LIGHT = 0.18;

/** The colors in a server's settings, or null while it uses the standard ones. */
export const themeOf = ({ colors, accent, background }) => (colors ? { accent, background } : null);

/** Uses a server's colors, or the standard ones for null, where `accent` stands in for the usual accent. */
export function applyTheme(theme, accent) {
  for (const name of ['--accent', '--on-accent', '--ground']) style.removeProperty(name);
  own = !!theme;
  if (theme) {
    style.setProperty('--accent', theme.accent);
    style.setProperty('--on-accent', brightness(theme.accent) > LIGHT ? '#10161a' : '#ffffff');
    style.setProperty('--ground', theme.background);
  } else if (accent) style.setProperty('--accent', accent);
  if (theme ? brightness(theme.background) > LIGHT : isLight) dataset.light = '';
  else delete dataset.light;
  repaint();
}

/** Whether the look can be switched: a server's own colors decide it by themselves. */
export const isOwn = () => own;
export const isLightNow = () => 'light' in dataset;
/** Switches between light and dark, and remembers it in this browser. */
export function switchLook() {
  isLight = !isLight;
  try {
    localStorage.setItem('look', isLight ? 'light' : 'dark');
  } catch {
    // Not remembered, then.
  }
  if (isLight) dataset.light = '';
  else delete dataset.light;
  repaint();
}
/** Turns everything that moves on or off, the background too. */
export function switchMotion(on = isQuiet()) {
  setMotion(on);
  repaint();
  // The same switch in Settings, when that is open.
  const box = document.getElementById('animations');
  if (box) box.checked = on;
}
