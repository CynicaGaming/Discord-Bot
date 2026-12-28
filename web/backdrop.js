// The backdrop: a slow tide of color with contour lines, drawn by the graphics card. It is made from noise, so it never repeats,
// takes the color of the page, and drifts the way you navigate.
import { isQuiet } from './motion.js';

const canvas = document.getElementById('map');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, pan, pointer, turn; uniform float ratio, light; uniform sampler2D field; uniform vec3 ground, accent, second;
out vec4 color;
// A direction for every crossing of a grid, looked up instead of calculated. They all turn slowly, by the same angle.
vec2 grad(vec2 i) { vec2 g = texelFetch(field, ivec2(i) & 255, 0).xy; return vec2(g.x * turn.x - g.y * turn.y, g.x * turn.y + g.y * turn.x); }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(dot(grad(i), f), dot(grad(i + vec2(1, 0)), f - vec2(1, 0)), u.x), mix(dot(grad(i + vec2(0, 1)), f - vec2(0, 1)), dot(grad(i + 1.), f - 1.), u.x), u.y);
}
void main() {
  vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / ratio, uv = gl_FragCoord.xy / size;
  vec2 p = (at + pan) / 460.;
  vec2 bend = vec2(noise(p * .7 + 3.1), noise(p * .7 + 17.7));
  float land = noise(p + bend * 1.1) + .32 * noise(p * 2.1 - bend);
  float tide = noise(p * .42 + bend * .6 + 40.);
  float near = exp(-dot(at - pointer, at - pointer) / 90000.);
  vec3 c = ground;
  c = mix(c, accent, smoothstep(-.25, .75, tide + (uv.y - .5) * .5) * mix(.16, .5, light));
  c = mix(c, second, smoothstep(-.1, .8, -tide + (uv.x - .5) * .5) * mix(.2, .42, light));
  c = mix(c, accent, near * mix(.05, .12, light));
  float steps = land * 6.5;
  float line = 1. - smoothstep(.35, 1.45, abs(fract(steps - .5) - .5) / max(fwidth(steps), .0025));
  float bold = 1. - step(.5, mod(floor(steps + .5), 3.));
  // Light lines on the dark look, dark lines on the light one.
  vec3 ink = mix(mix(accent, vec3(1.), .15), mix(accent, vec3(.02, .16, .22), .62), light);
  c = mix(c, ink, line * (mix(.05, .1, bold) * mix(1., 2.6, light) + near * .12));
  // A little grain, so that the slow gradient has no bands.
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 170.;
  color = vec4(c, 1.);
}`;
const spot = {};
let colors = null;
let goal = null;
let pan = [0, 0];
let drift = [0, 0];
let pointer = [-999, -999];
let aim = [-999, -999];
if (gl) {
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  for (const name of ['size', 'pan', 'pointer', 'turn', 'ratio', 'light', 'ground', 'accent', 'second']) spot[name] = gl.getUniformLocation(program, name);
  const field = new Float32Array(256 * 256 * 2);
  for (let i = 0; i < field.length; i += 2) {
    const angle = Math.random() * Math.PI * 2;
    field.set([Math.cos(angle), Math.sin(angle)], i);
  }
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, 256, 256, 0, gl.RG, gl.FLOAT, field);
  for (const kind of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, kind, gl.NEAREST);
  // The graphics card gave up. The page has a plain background then.
  canvas.addEventListener('webglcontextlost', () => { canvas.hidden = true; });
}
const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
/** Any CSS color as numbers from 0 to 1. */
export function toRgb(css) {
  pen.clearRect(0, 0, 1, 1);
  pen.fillStyle = css;
  pen.fillRect(0, 0, 1, 1);
  return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255);
}
/** More than this many pixels look the same here, and only cost. */
const MOST = 2_300_000;
/** Goes down on a device that can't keep up, so that the page stays quick. */
let detail = 1;
let pace = 8;
function draw(now) {
  const ratio = Math.min(devicePixelRatio, 1.5, Math.sqrt(MOST / (innerWidth * innerHeight))) * detail;
  const [w, h] = [Math.round(innerWidth * ratio), Math.round(innerHeight * ratio)];
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  gl.viewport(0, 0, w, h);
  gl.uniform2f(spot.size, w, h);
  gl.uniform2f(spot.pan, ...pan);
  gl.uniform2f(spot.pointer, ...pointer);
  gl.uniform2f(spot.turn, Math.cos((now / 1000) * 0.15), Math.sin((now / 1000) * 0.15));
  gl.uniform1f(spot.ratio, ratio);
  gl.uniform1f(spot.light, colors[9]);
  gl.uniform3f(spot.ground, ...colors.slice(0, 3));
  gl.uniform3f(spot.accent, ...colors.slice(3, 6));
  gl.uniform3f(spot.second, ...colors.slice(6, 9));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
let [last, seen] = [0, 0];
let isRunning = false;
const apart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
function tick(now) {
  if (isQuiet()) return void (isRunning = false);
  requestAnimationFrame(tick);
  const gap = now - seen;
  seen = now;
  // Single long ones are the page being busy, not a slow graphics card.
  if (gap < 100) pace += (gap - pace) * 0.04;
  if (pace > 21 && detail > 0.5) (detail -= 0.25), (pace = 12);
  // While it only drifts by itself, 60 pictures a second look the same as more. The slowest devices get 30.
  const isBusy = apart(pan, drift) > 1 || apart(pointer, aim) > 2 || apart(colors, goal) > 0.004;
  if (now - last < (detail <= 0.5 ? 30 : isBusy ? 0 : 14)) return;
  const passed = Math.min(0.1, (now - last) / 1000);
  last = now;
  const toward = (a, b, speed) => a.map((v, i) => v + (b[i] - v) * (1 - Math.exp(-speed * passed)));
  colors = toward(colors, goal, 8);
  pan = toward(pan, drift, 6);
  pointer = toward(pointer, aim, 10);
  draw(now);
}
/** Drifts by this many pixels. */
export function drive(dx, dy) {
  drift = [drift[0] + dx, drift[1] + dy];
  if (isQuiet()) repaint();
}
/** Reads the colors again, after the page or the look has changed. */
export function repaint() {
  const style = getComputedStyle(document.documentElement);
  const read = (name) => {
    canvas.style.color = `var(${name})`;
    return toRgb(getComputedStyle(canvas).color);
  };
  goal = [...read('--ground'), ...read('--accent'), ...read('--second'), style.colorScheme === 'light' ? 1 : 0];
  if (!gl) return;
  if (!colors || isQuiet()) {
    colors = goal;
    pan = drift;
    draw(20000);
  }
  if (!isRunning && !isQuiet()) (isRunning = true), requestAnimationFrame(tick);
}
addEventListener('resize', () => isQuiet() && repaint());
addEventListener('pointermove', (e) => {
  if (pointer[0] === -999) pointer = [e.clientX, e.clientY];
  aim = [e.clientX, e.clientY];
}, { passive: true });
