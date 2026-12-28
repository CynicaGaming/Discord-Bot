// The scene on the front page: the bot, cast from its own logo, with the icons of its modules floating around it.
// It looks at the pointer, blinks, and hops when it is clicked. The modules can be clicked too.
import { ACESFilmicToneMapping, Color, DirectionalLight, ExtrudeGeometry, Group, Mesh, MeshPhysicalMaterial, PerspectiveCamera, PMREMGenerator, PointLight, RoomEnvironment, Scene, SVGLoader, Vector2, Vector3, WebGLRenderer } from './three.js';
import { toRgb } from './backdrop.js';
import { MODULE_ICONS } from './icons.js';
import { isQuiet } from './motion.js';
import { colorOf } from './ui.js';

const BODY = 'M7 2.5h10a5.5 5.5 0 0 1 5.5 5.5v5a5.5 5.5 0 0 1-5.5 5.5h-4l-4.6 3.5c-.7.5-1.7 0-1.7-.9v-2.6A5.500 5.500 0 0 1 1.500 13V8A5.500 5.500 0 0 1 7 2.500z';
const loader = new SVGLoader();
const shapesOf = (d) => loader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="${d}"/></svg>`).paths.flatMap((p) => p.toShapes());
/** A path as a solid thing with soft edges, its middle at the origin. */
function solid(paths, material, { depth, bevel, z = 0 }) {
  const geometry = new ExtrudeGeometry(paths.flatMap(shapesOf), { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelOffset: -bevel * 0.7, bevelSegments: 4, curveSegments: 9 });
  geometry.translate(-12, -12, -depth / 2 + z);
  geometry.rotateX(Math.PI);
  geometry.computeVertexNormals();
  return new Mesh(geometry, material);
}

/** Lets the page draw a picture before going on. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

/** onpick(index) runs when a module is clicked, onhover(index or -1, x, y) when one is pointed at. Resolves to { focus(index), stop() } once it can be seen, or to null when the page was left before that. */
export async function startHero(canvas, features, { onpick, onhover }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 1, 300);
  camera.position.z = 74;
  const room = new PMREMGenerator(renderer);
  const surroundings = room.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = surroundings.texture;
  scene.environmentIntensity = 0.34;
  const sun = new DirectionalLight('#fff4dd', 1.9);
  sun.position.set(-18, 26, 34);
  const rim = new PointLight('#5fd0ff', 1400);
  rim.position.set(26, -14, -10);
  scene.add(sun, rim);

  const amber = new MeshPhysicalMaterial({ color: '#f29a12', roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.18 });
  const dark = new MeshPhysicalMaterial({ color: '#0d1c22', roughness: 0.2, clearcoat: 1 });
  const bot = new Group();
  bot.add(solid([BODY], amber, { depth: 4.2, bevel: 1.5 }));
  const eyes = new Group();
  for (const x of [-3.6, 3.6]) {
    const eye = solid(['M10.500 8.700a1.500 1.500 0 0 1 3 0v6.600a1.500 1.500 0 0 1-3 0z'], dark, { depth: 0.7, bevel: 0.35 });
    eye.position.x = x;
    eyes.add(eye);
  }
  eyes.position.set(0, 1.7, 3.5);
  bot.add(eyes);
  scene.add(bot);

  // The modules float around it on a tilted ring, each in the material of its color.
  const linear = (rgb) => new Color().setRGB(...rgb, 'srgb');
  const orbit = new Group();
  const things = [];
  for (const [i, m] of features.entries()) {
    // One at a time, so that nothing on the page stands still meanwhile.
    await breathe();
    if (!canvas.isConnected) return clear(), null;
    const { a, b = [], c = [] } = MODULE_ICONS[m.id] ?? MODULE_ICONS.dashboard;
    const rgb = toRgb(colorOf(m.look) ?? '#9fb3b8');
    const paint = (color, more) => new MeshPhysicalMaterial({ color, roughness: 0.36, clearcoat: 0.8, clearcoatRoughness: 0.25, ...more });
    const thing = new Group();
    // Deeper than on the page, because the light brightens it.
    const main = linear(rgb.map((v) => v ** 1.55));
    thing.add(solid(a, paint(main), { depth: 2.6, bevel: 0.8 }));
    if (b.length) thing.add(solid(b, paint(main.clone().multiplyScalar(0.42)), { depth: 1.6, bevel: 0.6, z: 1.7 }));
    if (c.length) thing.add(solid(c, paint(main.clone().lerp(new Color('#fff'), 0.8)), { depth: 0.8, bevel: 0.2, z: -2.4 }));
    thing.scale.setScalar(0.001);
    thing.userData = { index: i, angle: 0, size: 0.001, spin: 0, push: 0 };
    orbit.add(thing);
    things.push(thing);
  }
  scene.add(orbit);

  const look = new Vector2();
  let [hovered, chosen, hop, blink] = [-1, -1, 0, 2];
  let [frame, last, born] = [0, 0, 0];
  const seen = new Vector3();
  let pointer = null;

  function fit() {
    const [w, tall] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !tall) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(w, tall, false);
    camera.aspect = w / tall;
    // Everything stays in view, in a wide frame and in a tall one.
    camera.position.z = Math.max(80, 99 / camera.aspect);
    camera.updateProjectionMatrix();
  }
  const watch = new ResizeObserver(fit);

  function draw(now) {
    const t = now / 1000;
    const dt = Math.min(0.05, t - last || 0.016);
    last = t;
    born ||= t;
    const soft = (from, to, speed) => from + (to - from) * (1 - Math.exp(-speed * dt));
    // It looks where the pointer is, a little late, as if it weighs something.
    bot.rotation.y = soft(bot.rotation.y, look.x * 0.62, 5);
    bot.rotation.x = soft(bot.rotation.x, look.y * 0.4, 5);
    hop = Math.max(0, hop - dt * 1.5);
    const up = Math.sin(Math.min(1, 1 - hop) * Math.PI) * (hop > 0 ? 5 : 0);
    const appear = Math.min(1, (t - born) / 1.1);
    const grow = 1 - Math.exp(-6 * appear) * Math.cos(9 * appear);
    const squash = hop > 0 ? Math.sin((1 - hop) * Math.PI * 3) * 0.07 * hop : 0;
    bot.position.y = Math.sin(t * 1.1) * 0.7 + up;
    bot.rotation.z = Math.sin(t * 0.8) * 0.04 + Math.sin(hop * Math.PI * 2) * 0.16;
    bot.scale.set(1.08 * grow * (1 + squash), 1.08 * grow * (1 - squash), 1.08 * grow);
    eyes.position.x = soft(eyes.position.x, look.x * 0.9, 9);
    eyes.position.y = soft(eyes.position.y, 1.7 - look.y * 0.7, 9);
    blink -= dt;
    if (blink < -0.16) blink = 1.5 + Math.random() * 3.5;
    eyes.scale.y = blink < 0 ? Math.max(0.08, Math.abs(blink + 0.08) / 0.08) : 1;

    for (const thing of things) {
      const { userData: u } = thing;
      // One ring for all, every other one a little further in, so that nobody bumps into anybody.
      const isOuter = u.index % 2 === 0;
      const angle = (u.index / things.length) * Math.PI * 2 + t * 0.09;
      const [rx, ry] = isOuter ? [23.5, 17] : [20, 14.8];
      const isUp = u.index === hovered || u.index === chosen;
      u.push = soft(u.push, isUp ? 1 : 0, 8);
      thing.position.set(Math.cos(angle) * rx, Math.sin(angle) * ry + Math.sin(t * 0.9 + u.index) * 0.8, Math.sin(angle + 0.6) * 6 - 5 + u.push * 8);
      thing.rotation.y = Math.sin(t * 0.6 + u.index * 1.7) * 0.45 * (1 - u.push) + look.x * 0.3;
      thing.rotation.x = Math.cos(t * 0.5 + u.index) * 0.25 * (1 - u.push) + look.y * 0.2;
      const late = Math.min(1, Math.max(0, (t - born - 0.25 - u.index * 0.05) / 0.9));
      const size = late ? 1 - Math.exp(-6 * late) * Math.cos(8 * late) : 0.001;
      thing.scale.setScalar(Math.max(0.001, size * (0.245 + u.push * 0.1)));
    }
    renderer.render(scene, camera);
  }
  function tick(now) {
    frame = 0;
    // 60 pictures a second, also on faster screens.
    if (now - last * 1000 > 14) {
      if (pointer) point();
      draw(now);
    }
    if (!isQuiet()) frame = requestAnimationFrame(tick);
  }
  /** Only while it is on screen. */
  const sight = new IntersectionObserver((entries) => {
    const e = entries.at(-1);
    if (e.isIntersecting && !frame) frame = requestAnimationFrame(tick);
    if (!e.isIntersecting) (cancelAnimationFrame(frame), (frame = 0));
  });

  function under(e) {
    const box = canvas.getBoundingClientRect();
    // Everything is about round, so it is enough to know how far away the middle is.
    const isNear = (thing, size) => {
      const { x, y, z } = seen.copy(thing.position).project(camera);
      const reach = (size * box.height) / (2 * Math.tan((camera.fov * Math.PI) / 360) * (camera.position.z - thing.position.z));
      return z < 1 && Math.hypot(((x + 1) / 2) * box.width - (e.clientX - box.left), ((1 - y) / 2) * box.height - (e.clientY - box.top)) < reach;
    };
    return things.find((thing) => isNear(thing, 3.6)) ?? (isNear(bot, 11) ? bot : null);
  }
  const move = (e) => (pointer = e);
  /** Once for each picture, however often the pointer reports. */
  function point() {
    const e = pointer;
    pointer = null;
    const box = canvas.getBoundingClientRect();
    look.set(Math.max(-1, Math.min(1, (e.clientX - box.left - box.width / 2) / (innerWidth / 2))), Math.max(-1, Math.min(1, (e.clientY - box.top - box.height / 2) / (innerHeight / 2))));
    const part = e.target === canvas ? under(e) : null;
    const next = part?.userData.index ?? -1;
    canvas.style.cursor = part ? 'pointer' : '';
    if (next !== hovered) hovered = next;
    if (next >= 0) seen.copy(things[next].position).project(camera);
    onhover(next, ((seen.x + 1) / 2) * box.width, ((1 - seen.y) / 2) * box.height);
  }
  const click = (e) => {
    const part = under(e);
    if (part === bot) hop = 1;
    else if (part) onpick(part.userData.index);
  };
  let isOver = false;
  function stop() {
    if (isOver) return;
    isOver = true;
    cancelAnimationFrame(frame);
    frame = 0;
    removeEventListener('pointermove', move);
    watch.disconnect();
    sight.disconnect();
    clear();
  }
  /** Gives everything back to the graphics card. Browsers only allow a few scenes at once. */
  function clear() {
    scene.traverse((o) => (o.geometry?.dispose(), o.material?.dispose()));
    surroundings.dispose();
    room.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  fit();
  // The graphics card gets ready in the background.
  await renderer.compileAsync(scene, camera);
  if (!canvas.isConnected) return clear(), null;
  watch.observe(canvas);
  sight.observe(canvas);
  addEventListener('pointermove', move, { passive: true });
  canvas.addEventListener('click', click);
  if (isQuiet()) (draw(0), (born = -9), draw(3000));
  return { focus: (index) => ((chosen = index), (hop = 1)), stop };
}
