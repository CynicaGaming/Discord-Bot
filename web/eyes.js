// The bot in the logo is awake: its eyes follow the pointer a little, and it blinks whenever it feels like it.
import { isQuiet, springs } from './motion.js';

const eyes = () => [...document.querySelectorAll('.logo .eyes')].filter((e) => e.isConnected);
const gaze = springs([0, 0], ([x, y]) => eyes().forEach((e) => (e.style.translate = `${(x / 100).toFixed(3)}px ${(y / 100).toFixed(3)}px`)), { stiffness: 150, damping: 17 });
/** Toward this point. Close by it looks straight ahead, and it never looks further than the edge of its face. */
function look(x, y) {
  const at = eyes().map((e) => e.ownerSVGElement.getBoundingClientRect()).find((r) => r.width);
  if (!at) return;
  const [dx, dy] = [x - (at.left + at.width / 2), y - (at.top + at.height * 0.42)];
  const far = Math.hypot(dx, dy) || 1;
  const reach = Math.min(1, far / 160) * 100;
  gaze.to([(dx / far) * reach * 1.9, (dy / far) * reach * 1.3]);
}
let waiting = 0;
addEventListener('pointermove', (e) => {
  if (isQuiet() || waiting) return;
  waiting = requestAnimationFrame(() => ((waiting = 0), look(e.clientX, e.clientY)));
}, { passive: true });
document.documentElement.addEventListener('pointerleave', () => gaze.to([0, 0]));

function blink() {
  if (!isQuiet() && !document.hidden) {
    // Now and then twice in a row.
    const times = Math.random() < 0.22 ? 2 : 1;
    // The bot in the logo always, others whenever they feel like it. Between blinks nothing has to be drawn.
    for (const e of document.querySelectorAll('.face .eyes')) if (e.closest('.logo') || Math.random() < 0.4) e.animate([{ transform: 'none' }, { transform: 'scaleY(0.08)', offset: 0.45 }, { transform: 'none' }], { duration: 170, iterations: times, easing: 'ease-in-out' });
  }
  setTimeout(blink, 1400 + Math.random() * 5200);
}
setTimeout(blink, 1800);
