// Koi seen from above, drawn on a grid of small tiles: one pixel per tile on a tiny canvas, scaled up, then cut into tiles.
const canvas = document.querySelector<HTMLCanvasElement>('#pond')!;
const ctx = canvas.getContext('2d')!;
const JOINTS = 18;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const WHITE = rgb('#fffdf8'), RIM = rgb('#7890a8'), FIN = rgb('#8ea6bd'), SHADOW = rgb('#4f7394'), WATER = rgb('#7ea6c8'), DARK = rgb('#23262d');
// Patch colours drift between two tones from tile to tile.
const RED: Rgb[] = [rgb('#d3391b'), rgb('#ee6a2f')], ORANGE: Rgb[] = [rgb('#e8622a'), rgb('#f6a03c')], BLACK: Rgb[] = [rgb('#2b2e36'), rgb('#474b56')];
// Patches: [along the body, across it, half length, half width, colour]. Along: 0 nose, 0.74 where the tail starts. Across: -1 to 1.
type Koi = { base: Rgb[]; fin: Rgb; patches: [number, number, number, number, Rgb[]][] };
const PLAIN = [WHITE, rgb('#f3f1ec')];
const KOI: Koi[] = [
  { base: PLAIN, fin: FIN, patches: [[0.1, 0, 0.055, 0.62, RED], [0.31, -0.2, 0.085, 0.95, RED], [0.53, 0.15, 0.075, 1.1, RED]] }, // kohaku
  { base: PLAIN, fin: FIN, patches: [[0.05, 0.1, 0.09, 1.2, ORANGE], [0.33, 0.35, 0.1, 0.85, ORANGE], [0.55, -0.1, 0.08, 1.2, ORANGE], [0.24, -0.55, 0.022, 0.3, BLACK], [0.4, 0.15, 0.025, 0.32, BLACK], [0.5, -0.6, 0.02, 0.3, BLACK]] }, // sanke
  { base: [rgb('#dd9d22'), rgb('#f3c558')], fin: rgb('#d9b25e'), patches: [] }, // ogon
  { base: PLAIN, fin: FIN, patches: [[0.105, 0, 0.052, 0.58, RED]] }, // tancho
  { base: BLACK, fin: rgb('#79869a'), patches: [[0.09, 0.15, 0.07, 0.75, RED], [0.27, -0.55, 0.07, 0.6, PLAIN], [0.36, 0.45, 0.075, 0.6, RED], [0.52, -0.35, 0.06, 0.7, RED], [0.63, 0.2, 0.05, 0.9, PLAIN]] }, // showa
  { base: PLAIN, fin: FIN, patches: [[0.22, 0.25, 0.09, 0.8, RED], [0.4, -0.3, 0.09, 0.8, RED], [0.62, 0, 0.06, 1.2, RED]] }, // kohaku, zigzag
  { base: [rgb('#6f8dab'), rgb('#94aec7')], fin: rgb('#dd8560'), patches: [[0.03, 0, 0.13, 1.6, PLAIN], [0.34, 1, 0.17, 0.3, ORANGE], [0.34, -1, 0.17, 0.3, ORANGE]] }, // asagi
];
type Fish = { x: number; y: number; a: number; v: number; phase: number; seed: number; size: number; koi: Koi; spine: [number, number][] };

let W = 0, H = 0, cw = 7, ch = 8, cols = 0, rows = 0;
let tiny = new ImageData(1, 1), gaps: CanvasPattern;
const tinyCanvas = document.createElement('canvas'), tinyCtx = tinyCanvas.getContext('2d')!;
let fish: Fish[] = [];
let food: { x: number; y: number; t: number }[] = [];
let rings: { x: number; y: number; t: number }[] = [];
let calm: DOMRect[] = [];
const calmEls = [...document.querySelectorAll('[data-calm]')];
const pointer = { x: -1e4, y: -1e4, t: 0 };

const TABLE = Float32Array.from({ length: 1024 }, (_, i) => { const n = Math.sin(i * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); });
const hash = (x: number, y: number) => TABLE[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) & 1023]; // whole numbers only
const noise = (x: number, y: number) => {
  const i = Math.floor(x), j = Math.floor(y), s = (t: number) => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function lay(f: Fish) { // straighten the body out behind the head
  f.spine = Array.from({ length: JOINTS }, (_, i) => [f.x - Math.cos(f.a) * i * (f.size / JOINTS), f.y - Math.sin(f.a) * i * (f.size / JOINTS)]);
}

function resize() {
  const small = innerWidth < 760, dpr = Math.min(devicePixelRatio, 2);
  const oldW = W, oldH = H;
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Whole device pixels per tile, so every tile is the same size at any display scaling.
  cw = Math.round((small ? 5 : 7) * dpr) / dpr; ch = Math.round((small ? 6 : 8) * dpr) / dpr;
  cols = tinyCanvas.width = Math.ceil(W / cw); rows = tinyCanvas.height = Math.ceil(H / ch);
  tiny = new ImageData(cols, rows);
  const cell = document.createElement('canvas'), c = cell.getContext('2d')!, line = Math.max(1, Math.round(dpr));
  cell.width = Math.round(cw * dpr); cell.height = Math.round(ch * dpr);
  c.fillStyle = 'rgb(0 0 0 / 0.5)'; c.fillRect(0, 0, line, cell.height); c.fillRect(line, 0, cell.width, line);
  gaps = ctx.createPattern(cell, 'repeat')!;
  nx = Math.ceil(W / (cw * STEP)) + 4; ny = Math.ceil(H / (ch * STEP)) + 4;
  high = new Float32Array(nx * ny); before = new Float32Array(nx * ny);
  if (!oldW || small !== oldW < 760) {
    const length = small ? 138 : Math.min(250, Math.max(200, W * 0.158));
    // The same fish carry on where they were on the last page.
    let saved: number[][] = [];
    try { saved = JSON.parse(sessionStorage.getItem('pond') ?? '[]'); } catch {}
    const start = [[0.5, 0.2, 3.1], [0.12, 0.3, 1.2], [0.82, 0.8, 1.75], [0.55, 0.68, -1.5], [0.16, 0.74, 2.9], [0.9, 0.24, 2.2], [0.34, 0.86, 0.4]];
    fish = KOI.slice(0, small ? 5 : 7).map((koi, i) => {
      const [x, y, a] = saved[i] ?? start[i];
      const f: Fish = { x: x * W, y: y * H, a, v: 40, phase: i * 2, seed: i * 17.3 + 4, size: length * (0.86 + hash(i, 3) * 0.28), koi, spine: [] };
      lay(f);
      return f;
    });
  } else for (const f of fish) { f.x *= W / oldW; f.y *= H / oldH; lay(f); }
}

const ring = (x: number, y: number, t: number, force: number) => { rings.push({ x, y, t }); splash(x, y, force); };
const readCalm = () => { calm = calmEls.map((e) => e.getBoundingClientRect()).filter((r) => r.bottom > 0 && r.top < H && r.width); };

function swim(f: Fish, dt: number, now: number) {
  const t = now / 1000;
  let turn = (noise(t * 0.22 + f.seed, f.seed) - 0.5) * 2.4, pace = 34 + noise(t * 0.3, f.seed) * 34;
  const toward = (x: number, y: number, k: number) => { turn += wrap(Math.atan2(y - f.y, x - f.x) - f.a) * k; };

  const m = f.size * 0.25;
  if (f.x < -m || f.x > W + m || f.y < -m || f.y > H + m) toward(W / 2, H / 2, 1.6);
  // Go around text instead of under it.
  const lx = f.x + Math.cos(f.a) * f.size * 0.35, ly = f.y + Math.sin(f.a) * f.size * 0.35;
  for (const r of calm) if (lx > r.left - 30 && lx < r.right + 30 && ly > r.top - 30 && ly < r.bottom + 30) toward(f.x * 2 - (r.left + r.right) / 2, f.y * 2 - (r.top + r.bottom) / 2, 0.9);

  const near = food.reduce<{ p: (typeof food)[0] | null; d: number }>((b, p) => { const d = Math.hypot(p.x - f.x, p.y - f.y); return d < b.d ? { p, d } : b; }, { p: null, d: 620 });
  if (near.p) {
    toward(near.p.x, near.p.y, 3.2); pace = 70 + Math.min(near.d, 260) * 0.55;
    if (near.d < 16) { food.splice(food.indexOf(near.p), 1); ring(f.x, f.y, now, 3); }
  } else if (now - pointer.t < 500) {
    const d = Math.hypot(pointer.x - f.x, pointer.y - f.y);
    if (d < 110) { toward(f.x * 2 - pointer.x, f.y * 2 - pointer.y, 2.4); pace = 150; }
  }

  f.v += (pace - f.v) * Math.min(1, dt * 2);
  f.a += Math.max(-2.2, Math.min(2.2, turn)) * dt;
  f.phase += dt * (2 + f.v * 0.05);
  // The nose pushes water ahead of it and the tail stirs it from side to side.
  splash(f.x, f.y, f.v * 0.012); splash(...f.spine[JOINTS - 2], Math.sin(f.phase - 4) * f.v * 0.016);
  f.x += Math.cos(f.a) * f.v * dt; f.y += Math.sin(f.a) * f.v * dt;
  // Each joint is pulled along by the one in front.
  const gap = f.size / JOINTS;
  f.spine[0] = [f.x, f.y];
  for (let i = 1; i < JOINTS; i++) {
    const [px, py] = f.spine[i - 1], dx = f.spine[i][0] - px, dy = f.spine[i][1] - py, d = Math.hypot(dx, dy) || 1;
    f.spine[i] = [px + (dx / d) * gap, py + (dy / d) * gap];
  }
}

function put(gx: number, gy: number, [r, g, b]: Rgb, a: number) {
  if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return;
  // Fade out towards text.
  const px = (gx + 0.5) * cw, py = (gy + 0.5) * ch;
  let near = 1;
  for (const c of calm) {
    const dx = Math.max(c.left - px, px - c.right, 0), dy = Math.max(c.top - py, py - c.bottom, 0);
    if (dx < 40 && dy < 40) near = Math.min(near, 0.1 + Math.sqrt(dx * dx + dy * dy) / 40);
  }
  a *= near;
  const i = (gy * cols + gx) * 4, D = tiny.data, under = (D[i + 3] / 255) * (1 - a), all = a + under;
  if (all <= 0) return;
  D[i] = (r * a + D[i] * under) / all; D[i + 1] = (g * a + D[i + 1] * under) / all; D[i + 2] = (b * a + D[i + 2] * under) / all; D[i + 3] = all * 255;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
// Half width of the body from nose to tail: blunt head, full shoulders, narrow wrist.
const OUTLINE = [[0, 0.4], [0.035, 0.66], [0.09, 0.82], [0.16, 0.92], [0.27, 1], [0.4, 0.93], [0.53, 0.7], [0.65, 0.38], [0.74, 0.2], [1, 0.2]];
function girth(s: number) {
  const i = OUTLINE.findIndex(([at]) => at >= s) || 1, [a, w] = OUTLINE[i - 1], [b, z] = OUTLINE[i];
  return w + ((z - w) * (s - a)) / (b - a);
}

function skin(f: Fish, s: number, v: number): Rgb {
  const wobble = (noise(s * 15 + f.seed, v * 1.6 + f.seed) - 0.5) * 1.1, tone = noise(s * 13 + f.seed, v * 1.9 + 5);
  let [a, b] = f.koi.base;
  for (const [ps, pv, ls, lv, ink] of f.koi.patches) if (((s - ps) / ls) ** 2 + ((v - pv) / lv) ** 2 < 1 + wobble) [a, b] = ink;
  return mix(a, b, tone);
}

type Tile = [number, number, Rgb, number];
type Drawn = { tiles: Tile[]; eyes: [number, number][]; whiskers: [number, number, number, number][] };
function shape(f: Fish): Drawn {
  const half = f.size * 0.125, wrist = 0.74, tiles: Tile[] = [];
  const pts = f.spine.map(([x, y], i) => {
    const [ax, ay] = f.spine[Math.max(0, i - 1)], [bx, by] = f.spine[Math.min(JOINTS - 1, i + 1)], l = Math.hypot(bx - ax, by - ay) || 1;
    const k = i / (JOINTS - 1), sway = Math.sin(f.phase - k * 4.2) * f.size * 0.055 * k * k;
    return [x - ((by - ay) / l) * sway, y + ((bx - ax) / l) * sway];
  });
  // A point on the body, and the direction from there towards the tail.
  const at = (s: number) => {
    const j = Math.min(JOINTS - 2, Math.floor(s * (JOINTS - 1))), u = s * (JOINTS - 1) - j, [ax, ay] = pts[j], [bx, by] = pts[j + 1], l = Math.hypot(bx - ax, by - ay) || 1;
    return { x: ax + (bx - ax) * u, y: ay + (by - ay) * u, dx: (bx - ax) / l, dy: (by - ay) / l };
  };
  // Side fins: fans hinged on the flank, front pair and small rear pair, paddling with the stroke.
  const fins = [[0.2, 1.35, 0.95], [0.47, 0.75, 0.7]].flatMap(([s, reach, open]) => [-1, 1].map((side) => {
    const p = at(s), w = girth(s) * half * 0.8;
    return { x: p.x - p.dy * side * w, y: p.y + p.dx * side * w, a: Math.atan2(p.dy, p.dx) + side * (open + Math.sin(f.phase * 0.6 + side) * 0.16), reach: reach * half };
  }));

  const pad = half * 1.75, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.max(-4, Math.floor((Math.min(...xs) - pad) / cw)), x1 = Math.min(cols + 4, Math.ceil((Math.max(...xs) + pad) / cw));
  const y0 = Math.max(-4, Math.floor((Math.min(...ys) - pad) / ch)), y1 = Math.min(rows + 4, Math.ceil((Math.max(...ys) + pad) / ch));
  const reach2 = (pad + f.size / 8) ** 2;
  for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
    const px = (gx + 0.5) * cw, py = (gy + 0.5) * ch;
    if (!pts.some(([x, y], i) => i % 3 === 0 && (x - px) ** 2 + (y - py) ** 2 < reach2)) continue; // open water
    let best = 1e9, s = 0, d = 0, light = 0;
    for (let i = 0; i < JOINTS - 1; i++) {
      const [ax, ay] = pts[i], vx = pts[i + 1][0] - ax, vy = pts[i + 1][1] - ay, l2 = vx * vx + vy * vy || 1;
      const u = clamp(((px - ax) * vx + (py - ay) * vy) / l2), ex = px - ax - vx * u, ey = py - ay - vy * u, q = ex * ex + ey * ey;
      if (q < best) { best = q; s = (i + u) / (JOINTS - 1); d = Math.sign(vx * ey - vy * ex) * Math.sqrt(q); light = (ex * 0.55 - ey * 0.835) / half; }
    }
    if (best > pad * pad) continue;
    const away = Math.abs(d);

    for (const n of fins) {
      const fx = px - n.x, fy = py - n.y, r = Math.sqrt(fx * fx + fy * fy);
      if (r > n.reach + cw) continue;
      const t = wrap(Math.atan2(fy, fx) - n.a);
      const inside = Math.min(n.reach * (1 - t * t * 0.7) - r, (0.52 - Math.abs(t)) * r + cw * 0.4) / cw + 0.5;
      if (inside > 0) tiles.push([gx, gy, mix(f.koi.fin, WHITE, 0.15 + (0.45 * r) / n.reach), clamp(inside) * (Math.cos(t * 16) > 0 ? 0.92 : 0.66)]);
    }
    if (s > wrist - 0.03 && s < 0.999) { // tail: two lobes with a notch between them
      const k = (s - wrist) / (1 - wrist), outer = half * (0.2 + 1.02 * Math.pow(Math.max(0, k), 1.15)), notch = (0.42 + (0.62 * away) / (half * 0.95) - k) * f.size * (1 - wrist);
      const inside = Math.min(outer - away, notch) / cw + 0.5;
      if (inside > 0) tiles.push([gx, gy, mix(k < 0.14 ? skin(f, wrist, 0) : f.koi.fin, WHITE, k * 0.45), clamp(inside) * (Math.cos((away / outer) * 11) > -0.2 ? 0.94 : 0.68)]);
    }
    if (s < wrist + 0.03) {
      const w = girth(s) * half, inside = (w - away) / cw + 0.5, v = d / w;
      if (inside > 0) {
        let c = skin(f, s, v);
        c = mix(c, RIM, clamp((Math.abs(v) - 0.55) * 1.1) * (light > 0 ? 0.45 : 1)); // the flanks turn away from the light
        c = mix(c, WHITE, clamp(light) * 0.14);
        if (s > 0.18) c = mix(c, RIM, (gx + gy) % 2 ? 0.1 : 0); // scales
        if (s > 0.155 && s < 0.185 && Math.abs(v) > 0.3) c = mix(c, RIM, 0.5); // gill cover
        if (s > 0.29 && s < 0.56) c = mix(c, DARK, clamp(1.15 - Math.abs(d - Math.sin(f.phase) * 2) / (cw * 0.62)) * 0.26); // back fin
        tiles.push([gx, gy, c, clamp(inside)]);
      }
    }
  }
  const eyes: Drawn['eyes'] = [], whiskers: Drawn['whiskers'] = [], e = at(0.075), n = at(0);
  for (const side of [-1, 1]) {
    const w = girth(0.075) * half * 0.76;
    eyes.push([Math.floor((e.x - e.dy * side * w) / cw), Math.floor((e.y + e.dx * side * w) / ch)]);
    const a = Math.atan2(-n.dy, -n.dx) - side * (0.62 + Math.sin(f.phase * 0.5) * 0.08), c = Math.cos(a), z = Math.sin(a);
    for (const r of [half * 0.5, half * 0.8, half * 1.1]) whiskers.push([n.x + c * r, n.y + z * r, n.x + c * (r + half * 0.17), n.y + z * (r + half * 0.17)]);
  }
  return { tiles, eyes, whiskers };
}

function paint(now: number) {
  readCalm();
  tiny.data.fill(0);
  rings = rings.filter((r) => now - r.t < 2600);
  for (const r of rings) for (const lag of [0, 380]) {
    const k = (now - r.t - lag) / 2200, R = 8 + k * 210;
    if (k <= 0 || k >= 1) continue;
    for (let a = 0, n = Math.ceil((R * 6.283) / cw); a < n; a++) put(Math.floor((r.x + Math.cos((a / n) * 6.283) * R) / cw), Math.floor((r.y + Math.sin((a / n) * 6.283) * R) / ch), WATER, (1 - k) * 0.45);
  }
  const drawn = fish.map(shape);
  for (const { tiles } of drawn) for (const [x, y, , a] of tiles) put(x + 2, y + 3, SHADOW, a * 0.12);
  for (const { tiles, eyes } of drawn) {
    for (const t of tiles) put(...t);
    for (const [x, y] of eyes) put(x, y, DARK, 1);
  }
  drawLotus(now);
  for (const p of food) put(Math.floor(p.x / cw), Math.floor(p.y / ch), ORANGE[0], 1);
  tinyCtx.putImageData(tiny, 0, 0);

  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tinyCanvas, 0, 0, cols * cw, rows * ch);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = gaps; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgb(62 84 106 / 0.6)'; ctx.fillStyle = '#fff'; ctx.lineWidth = 1;
  const clear = (x: number, y: number) => !calm.some((r) => x > r.left - 12 && x < r.right + 12 && y > r.top - 12 && y < r.bottom + 12);
  ctx.beginPath();
  for (const { whiskers } of drawn) for (const [a, b, c, d] of whiskers) if (clear(a, b)) { ctx.moveTo(a, b); ctx.lineTo(c, d); }
  ctx.stroke();
  for (const { eyes } of drawn) for (const [x, y] of eyes) if (clear(x * cw, y * ch)) ctx.fillRect((x + 0.5) * cw - 0.5, (y + 0.5) * ch - 0.5, 1.5, 1.5);
  ctx.globalCompositeOperation = 'destination-over'; // under the koi
  drawGrid(now);
  ctx.globalCompositeOperation = 'source-over';
}

// The water itself: a height map of waves. Koi and taps push it, and the grid lines are drawn bent by its slope.
const STEP = 2; // tiles between points of the height map; a grid line runs along every second point
let nx = 0, ny = 0, high = new Float32Array(0), before = new Float32Array(0);
const MOUND = [0, 1, 2, 3, 4].map((d) => Math.exp((-d * d) / 5));
function splash(x: number, y: number, force: number) {
  const i = Math.round(x / (cw * STEP)) + 1, j = Math.round(y / (ch * STEP)) + 1;
  // A soft mound rather than a spike, so the lines swell instead of kinking.
  for (let b = Math.max(1, j - 4); b <= Math.min(ny - 2, j + 4); b++) for (let a = Math.max(1, i - 4); a <= Math.min(nx - 2, i + 4); a++) high[b * nx + a] += force * MOUND[Math.abs(a - i)] * MOUND[Math.abs(b - j)];
}
function ripple() {
  for (let j = 1; j < ny - 1; j++) for (let k = j * nx + 1, end = k + nx - 2; k < end; k++) {
    const h = high[k];
    before[k] = (h + (h - before[k]) * 0.965 + (high[k - 1] + high[k + 1] + high[k - nx] + high[k + nx] - 4 * h) * 0.13) * 0.992;
  }
  [high, before] = [before, high];
}
const bend = (slope: number) => (11 * slope) / (2 + Math.abs(slope));
function drawGrid(now: number) {
  const swayX = Float32Array.from({ length: ny }, (_, j) => Math.sin((j * ch * STEP) / 120 + now / 1700) * 2), swayY = Float32Array.from({ length: nx }, (_, i) => Math.sin((i * cw * STEP) / 150 + now / 2100) * 2);
  const point = (i: number, j: number, start: boolean) => {
    const k = j * nx + i, x = (i - 1) * cw * STEP, y = (j - 1) * ch * STEP;
    const px = x + bend(high[k + 1] - high[k - 1]) + swayX[j], py = y + bend(high[k + nx] - high[k - nx]) + swayY[i];
    if (start) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  };
  ctx.beginPath();
  for (let i = 1; i < nx - 1; i += 2) for (let j = 1; j < ny - 1; j++) point(i, j, j === 1);
  for (let j = 1; j < ny - 1; j += 2) for (let i = 1; i < nx - 1; i++) point(i, j, i === 1);
  ctx.strokeStyle = 'rgb(40 95 145 / 0.17)'; ctx.lineWidth = 1; ctx.stroke();
}

// Lotus leaves, some in flower: [across, down, radius, turn, flower radius]
const LEAF = [rgb('#4f8f63'), rgb('#74ad78')], VEIN = rgb('#a5cf9c'), PETAL = [rgb('#fff3f5'), rgb('#ee8fae')], POLLEN = rgb('#f0b93a');
const LOTUS = [[0.035, 0.6, 60, 0.4, 0], [0.095, 0.69, 38, 2.4, 33], [0.965, 0.42, 58, 3.4, 36], [0.915, 0.53, 34, 5.2, 0], [0.63, 0.97, 44, 4.1, 0]];
const LOTUS_SMALL = [[0.02, 0.66, 44, 0.4, 26], [0.98, 0.22, 38, 3.4, 0], [0.1, 0.95, 30, 5, 0]];
function drawLotus(now: number) {
  (W < 760 ? LOTUS_SMALL : LOTUS).forEach(([u, v, r, turn, bloom], n) => {
    const x = u * W + Math.sin(now / 4300 + n * 2) * 5, y = v * H + Math.cos(now / 5200 + n) * 5, a = turn + Math.sin(now / 8000 + n) * 0.14;
    const cells = (R: number, each: (gx: number, gy: number, d: number, t: number, lit: number) => void) => {
      for (let gy = Math.floor((y - R) / ch) - 1; gy <= (y + R) / ch + 1; gy++) for (let gx = Math.floor((x - R) / cw) - 1; gx <= (x + R) / cw + 1; gx++) {
        const dx = (gx + 0.5) * cw - x, dy = (gy + 0.5) * ch - y;
        each(gx, gy, Math.sqrt(dx * dx + dy * dy), wrap(Math.atan2(dy, dx) - a), (dx * 0.55 - dy * 0.835) / R);
      }
    };
    const cover = (d: number, t: number) => clamp(Math.min((r * (1 + 0.035 * Math.sin(t * 6)) - d) / cw + 0.5, ((Math.abs(t) - 0.2) * d) / cw + 0.5));
    cells(r, (gx, gy, d, t) => put(gx + 2, gy + 4, SHADOW, cover(d, t) * 0.2));
    cells(r, (gx, gy, d, t, lit) => {
      let c = mix(LEAF[0], LEAF[1], clamp(0.35 + lit * 0.45 + (noise(gx * 0.4, gy * 0.4 + n) - 0.5) * 0.5));
      if (Math.abs(Math.sin(t * 4.5)) * d < cw * 1.5 && d > r * 0.14) c = mix(c, VEIN, 0.5);
      if (d > r * 0.86) c = mix(c, VEIN, 0.45);
      put(gx, gy, c, cover(d, t));
    });
    if (!bloom) return;
    cells(bloom, (gx, gy, d, t) => {
      const wave = Math.abs(Math.cos(t * 4)), inner = Math.abs(Math.sin(t * 4)), outer = bloom * (0.66 + 0.34 * wave), core = bloom * (0.4 + 0.24 * inner);
      if (d < bloom * 0.2) put(gx, gy, POLLEN, 1);
      else if (d < core) put(gx, gy, mix(PETAL[0], PETAL[1], clamp((d / core) * 0.55 - 0.1) + (inner < 0.3 ? 0.25 : 0)), 1);
      else put(gx, gy, mix(PETAL[0], PETAL[1], clamp(0.3 + ((d - core) / (outer - core)) * 0.6) + (wave < 0.3 ? 0.1 : 0)), clamp((outer - d) / cw + 0.5));
    });
  });
}

let raf = 0, last = 0;
function frame(now: number) {
  raf = requestAnimationFrame(frame);
  if (now - last < 30) return; // the fish move tile by tile, so 30 a second is plenty
  const dt = Math.min((now - last) / 1000, 0.08);
  last = now;
  food = food.filter((p) => now - p.t < 12000);
  fish.forEach((f) => swim(f, dt, now));
  ripple();
  paint(now);
}

const button = document.querySelector<HTMLButtonElement>('#pause')!;
let paused = still;
try { const saved = localStorage.getItem('koi'); if (saved) paused = saved === 'paused'; } catch {}
function run() {
  cancelAnimationFrame(raf); raf = 0;
  button.textContent = paused ? 'let koi swim' : 'pause koi';
  if (paused) paint(performance.now()); else { last = performance.now(); raf = requestAnimationFrame(frame); }
}
button.addEventListener('click', () => { paused = !paused; try { localStorage.setItem('koi', paused ? 'paused' : 'swimming'); } catch {} run(); });

addEventListener('resize', () => { resize(); if (paused) paint(performance.now()); });
addEventListener('scroll', () => { if (paused) paint(performance.now()); }, { passive: true });
addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = performance.now(); } }, { passive: true });
// Clicking open water drops food.
addEventListener('click', (e) => {
  if (paused || (e.target as Element).closest('a, button, input, textarea, label, img, .panel, .duo, .glass, p, h1, h2, h3, dl, li')) return;
  const now = performance.now();
  ring(e.clientX, e.clientY, now, 9);
  for (let i = 0; i < 5; i++) food.push({ x: e.clientX + (Math.random() - 0.5) * 90, y: e.clientY + (Math.random() - 0.5) * 70, t: now });
});
addEventListener('pagehide', () => { try { sessionStorage.setItem('pond', JSON.stringify(fish.map((f) => [f.x / W, f.y / H, f.a]))); } catch {} });

// Typing sends a ripple out from the box, and the koi make room.
document.querySelector('textarea')?.addEventListener('input', (e) => {
  const b = (e.target as Element).getBoundingClientRect(), now = performance.now();
  pointer.x = b.x + b.width / 2; pointer.y = b.y + b.height / 2; pointer.t = now;
  if (!rings.length || now - rings[rings.length - 1].t > 900) ring(pointer.x, pointer.y, now, 9);
});

resize();
run();
