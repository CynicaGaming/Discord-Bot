// One place for how things move: a damped spring, so what slides in goes a touch too far and settles.
import { rectOf } from './dom.js';

const { dataset } = document.documentElement;
/** Whether nothing should move: picked in this browser, or else the device's own setting. look.js reads both at the start. */
export const isQuiet = () => 'still' in dataset;
/** Turns the animations on or off, and remembers it in this browser. */
export function setMotion(on) {
  try {
    localStorage.setItem('motion', on ? 'on' : 'off');
  } catch {
    // Not remembered, then.
  }
  dataset.still = '';
  if (on) delete dataset.still;
}

/** The path of a damped spring as an easing for CSS. damping: 1 never overshoots, 0.7 by about 5%, 0.58 by about 11%. */
function spring(damping) {
  const speed = 6.2 / damping;
  const wave = speed * Math.sqrt(1 - damping ** 2);
  const at = (t) => 1 - Math.exp(-damping * speed * t) * (Math.cos(wave * t) + ((damping * speed) / wave) * Math.sin(wave * t));
  return `linear(${Array.from({ length: 41 }, (_, i) => (i === 40 ? 1 : at(i / 40).toFixed(4))).join(', ')})`;
}
export const SPRING = { soft: [spring(0.8), 280], slide: [spring(0.7), 320], pop: [spring(0.58), 360] };
document.documentElement.style.setProperty('--spring', SPRING.slide[0]);
document.documentElement.style.setProperty('--pop', SPRING.pop[0]);

/** Fades and slides an element in, from x and y pixels away. */
export function enter(element, { x = 0, y = 0, scale = 1, delay = 0, kind = 'slide', fade = true } = {}) {
  if (!element || isQuiet()) return;
  if (fade) element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 110, delay, easing: 'ease-out', fill: 'backwards' });
  const [easing, duration] = SPRING[kind];
  return element.animate([{ transform: `translate(${x}px, ${y}px) scale(${scale})` }, { transform: 'none' }], { duration, delay, easing, fill: 'backwards' });
}
/** Leaves faster than it came, and never blocks: it is out of reach from the start. */
export function exit(element, { x = 0, y = 0, scale = 1, duration = 80 } = {}) {
  element.inert = true;
  if (isQuiet()) return Promise.resolve();
  const to = `translate(${x}px, ${y}px) scale(${scale})`;
  const { finished } = element.animate([{}, { opacity: 0, transform: to }], { duration, easing: 'ease-in', fill: 'forwards' });
  // A busy device may draw late. What follows doesn't wait for that.
  return Promise.race([finished.catch(() => {}), new Promise((resolve) => setTimeout(resolve, duration + 40))]);
}
/** One after another, but so close that nobody waits for the last. */
export const stagger = (elements, from) => [...elements].slice(0, 14).forEach((element, i) => enter(element, { ...from, delay: (from.delay ?? 0) + Math.min(i, 6) * 12 }));

/** Moves an element from where it was to where it is now. */
export function flip(element, before, kind = 'slide') {
  if (isQuiet() || !before) return;
  const now = rectOf(element);
  if (!now.width) return;
  const [easing, duration] = SPRING[kind];
  element.animate([{ transform: `translate(${before.left - now.left}px, ${before.top - now.top}px) scale(${before.width / now.width}, ${before.height / now.height})` }, { transform: 'none' }], { duration, easing });
}

/**
 * A spring for what CSS can't animate, such as the outline of the bar. It keeps its speed when its goal changes halfway.
 * draw(values, speeds) runs on every frame until all of them rest.
 */
export function springs(start, draw, { stiffness = 560, damping = 34 } = {}) {
  let [at, goal, speed] = [[...start], [...start], start.map(() => 0)];
  let [frame, last] = [0, 0];
  function tick(now) {
    // In small steps, so that a slow frame doesn't make it explode.
    let left = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    for (; left > 0; left -= 0.004) at = at.map((v, i) => v + (speed[i] += ((goal[i] - v) * stiffness - speed[i] * damping) * 0.004) * 0.004);
    const rests = at.every((v, i) => Math.abs(goal[i] - v) < 0.05 && Math.abs(speed[i]) < 0.5);
    if (rests) (at = [...goal]), (speed = speed.map(() => 0));
    frame = rests ? 0 : requestAnimationFrame(tick);
    draw(at, speed);
  }
  return {
    to(next, isInstant = isQuiet()) {
      goal = next;
      if (isInstant) (at = [...next]), (speed = next.map(() => 0));
      if (!frame) (last = performance.now()), (frame = requestAnimationFrame(tick));
    },
  };
}

/** One highlight that slides to whatever is picked, instead of one that jumps. Returns a function that moves it. */
export function glide(box, className = 'thumb') {
  const thumb = document.createElement('i');
  thumb.className = className;
  thumb.hidden = true;
  let target = null;
  const place = () => {
    if (!target?.offsetWidth) return;
    Object.assign(thumb.style, { translate: `${target.offsetLeft}px ${target.offsetTop}px`, width: `${target.offsetWidth}px`, height: `${target.offsetHeight}px` });
  };
  const watch = new ResizeObserver(() => {
    thumb.classList.add('still');
    place();
    requestAnimationFrame(() => thumb.classList.remove('still'));
  });
  watch.observe(box);
  box.prepend(thumb);
  return (next) => {
    const isNew = thumb.hidden;
    target = next;
    thumb.hidden = !next;
    if (isNew) thumb.classList.add('still');
    place();
    if (isNew) requestAnimationFrame(() => thumb.classList.remove('still'));
  };
}
