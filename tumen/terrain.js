/* Tümen — the battlefield: terrain kinds, the map presets, map generation and paths across it.
   Plain JS with no DOM access, so it runs in the browser and in a JS shell for tests.
   Distances are in metres. The field is a square W metres across, north up; the player deploys in the south. */
(function (root) {
  'use strict';
  const TM = (root.TM = root.TM || {});

  // ---------------------------------------------------------------- terrain kinds
  // foot / horse: speed multipliers; tire: fatigue multiplier; cover: share of arrows stopped by what grows there;
  // tall: how far it stands above the ground for sight (a forest canopy blocks the view); footing: melee modifier for
  // whoever stands in it (bad footing in water and mud, as in Medieval II)
  const K = { GRASS: 0, FOREST: 1, WATER: 2, FORD: 3, MARSH: 4, ROCK: 5, ROAD: 6, BRIDGE: 7, MUD: 8, SCRUB: 9, SAND: 10 };
  const KINDS = [
    { name: 'Grassland', pass: true, foot: 1, horse: 1, tire: 1, cover: 0, tall: 0, footing: 0 },
    { name: 'Forest', pass: true, foot: 0.72, horse: 0.48, tire: 1.3, cover: 0.45, tall: 13, footing: 0 },
    { name: 'Deep water', pass: false, foot: 0, horse: 0, tire: 1, cover: 0, tall: 0, footing: 0 },
    { name: 'Ford', pass: true, foot: 0.5, horse: 0.62, tire: 1.6, cover: 0, tall: 0, footing: -2 },
    { name: 'Marsh', pass: true, foot: 0.56, horse: 0.42, tire: 1.7, cover: 0, tall: 0, footing: -2 },
    { name: 'Cliffs', pass: false, foot: 0, horse: 0, tire: 1, cover: 0, tall: 0, footing: 0 },
    { name: 'Road', pass: true, foot: 1.12, horse: 1.1, tire: 0.9, cover: 0, tall: 0, footing: 0 },
    { name: 'Bridge', pass: true, foot: 1, horse: 1, tire: 1, cover: 0, tall: 0, footing: 0 },
    { name: 'Ploughed mud', pass: true, foot: 0.62, horse: 0.5, tire: 1.7, cover: 0, tall: 0, footing: -1 },
    { name: 'Scrub', pass: true, foot: 0.9, horse: 0.86, tire: 1.05, cover: 0.12, tall: 2, footing: 0 },
    { name: 'Sand', pass: true, foot: 0.86, horse: 0.82, tire: 1.2, cover: 0, tall: 0, footing: 0 },
  ];
  const NK = KINDS.length;
  const PASS = new Uint8Array(NK), FOOT = new Float32Array(NK), HORSE = new Float32Array(NK), TIRE = new Float32Array(NK);
  const COVER = new Float32Array(NK), TALL = new Float32Array(NK), FOOTING = new Float32Array(NK);
  KINDS.forEach((k, i) => { PASS[i] = k.pass ? 1 : 0; FOOT[i] = k.foot; HORSE[i] = k.horse; TIRE[i] = k.tire; COVER[i] = k.cover; TALL[i] = k.tall; FOOTING[i] = k.footing; });
  TM.K = K; TM.KINDS = KINDS;
  TM.KT = { PASS, FOOT, HORSE, TIRE, COVER, TALL, FOOTING };

  // ---------------------------------------------------------------- randomness and noise
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  TM.rng = rng;
  function hash2(s, x, y) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 0x27d4eb2d);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  // value noise in [-1, 1]
  function vnoise(s, x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash2(s, xi, yi), b = hash2(s, xi + 1, yi), c = hash2(s, xi, yi + 1), d = hash2(s, xi + 1, yi + 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  }
  function fbm(s, x, y, oct) {
    let sum = 0, amp = 1, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) { sum += amp * vnoise(s + o * 1013, x * f, y * f); norm += amp; amp *= 0.5; f *= 2.03; }
    return sum / norm;
  }
  TM.noise = { hash2, vnoise, fbm };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // ---------------------------------------------------------------- the field
  function Field(W, res) {
    this.W = W; this.H = W;
    this.nx = res; this.ny = res;
    this.cs = W / res;
    this.h = new Float32Array(res * res);
    this.k = new Uint8Array(res * res);
    this.zones = [];
  }
  TM.Field = Field;
  const FP = Field.prototype;
  FP.ci = function (x, y) {
    let cx = (x / this.cs) | 0, cy = (y / this.cs) | 0;
    if (cx < 0) cx = 0; else if (cx >= this.nx) cx = this.nx - 1;
    if (cy < 0) cy = 0; else if (cy >= this.ny) cy = this.ny - 1;
    return cy * this.nx + cx;
  };
  FP.kindAt = function (x, y) { return this.k[this.ci(x, y)]; };
  FP.passAt = function (x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H && PASS[this.k[this.ci(x, y)]] === 1; };
  FP.heightAt = function (x, y) {
    const nx = this.nx, ny = this.ny;
    let fx = x / this.cs - 0.5, fy = y / this.cs - 0.5;
    fx = clamp(fx, 0, nx - 1.001); fy = clamp(fy, 0, ny - 1.001);
    const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, i = y0 * nx + x0, h = this.h;
    return (h[i] * (1 - tx) + h[i + 1] * tx) * (1 - ty) + (h[i + nx] * (1 - tx) + h[i + nx + 1] * tx) * ty;
  };
  FP.inZone = function (side, x, y, pad) {
    const z = this.zones[side]; pad = pad || 0;
    return x >= z.x0 + pad && x <= z.x1 - pad && y >= z.y0 + pad && y <= z.y1 - pad;
  };
  FP.clampToZone = function (side, x, y, pad) {
    const z = this.zones[side]; pad = pad || 0;
    return [clamp(x, z.x0 + pad, z.x1 - pad), clamp(y, z.y0 + pad, z.y1 - pad)];
  };

  // ---------------------------------------------------------------- navigation grid and paths
  // A coarse grid (2 x 2 terrain cells a node) with a walking cost per node for foot and for horse.
  FP.buildNav = function () {
    const f = 2, nx = Math.ceil(this.nx / f), ny = Math.ceil(this.ny / f), N = nx * ny;
    const nav = (this.nav = { f, nx, ny, cs: this.cs * f, foot: new Float32Array(N), horse: new Float32Array(N) });
    for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) {
      let n = 0, pass = 0, special = false, sf = 0, sh = 0;
      for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
        const cx = gx * f + dx, cy = gy * f + dy;
        if (cx >= this.nx || cy >= this.ny) continue;
        const k = this.k[cy * this.nx + cx]; n++;
        if (k === K.BRIDGE || k === K.FORD) special = true;
        if (PASS[k]) { pass++; sf += 1 / FOOT[k]; sh += 1 / HORSE[k]; }
      }
      const i = gy * nx + gx;
      if (pass === 0 || (pass * 2 < n && !special)) { nav.foot[i] = Infinity; nav.horse[i] = Infinity; }
      else { nav.foot[i] = sf / pass; nav.horse[i] = sh / pass; }
    }
    const S = N;
    this._as = { g: new Float32Array(S), from: new Int32Array(S), stamp: new Int32Array(S), closed: new Int32Array(S), heap: new Int32Array(S), hf: new Float32Array(S), run: 0 };
  };
  FP.navIndex = function (x, y) {
    const nav = this.nav;
    const gx = clamp((x / nav.cs) | 0, 0, nav.nx - 1), gy = clamp((y / nav.cs) | 0, 0, nav.ny - 1);
    return gy * nav.nx + gx;
  };
  FP.navOpen = function (x, y) { return this.nav.foot[this.navIndex(x, y)] !== Infinity; };
  // a straight walk that never sets foot on water or cliff, checked cell by cell on the fine terrain grid
  FP.lineClear = function (x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / (this.cs * 0.6));
    for (let s = 0; s <= n; s++) {
      const t = n ? s / n : 0;
      if (!PASS[this.k[this.ci(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)]]) return false;
    }
    return true;
  };
  // the dry spot of a coarse node nearest its middle (a node may be half river, half bridge)
  FP.navPoint = function (n) {
    const nav = this.nav, f = nav.f, gx = n % nav.nx, gy = (n / nav.nx) | 0;
    const cx = (gx + 0.5) * nav.cs, cy = (gy + 0.5) * nav.cs;
    let best = null, bd = Infinity;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
      const tx = gx * f + dx, ty = gy * f + dy;
      if (tx >= this.nx || ty >= this.ny || !PASS[this.k[ty * this.nx + tx]]) continue;
      const px = (tx + 0.5) * this.cs, py = (ty + 0.5) * this.cs, d2 = (px - cx) * (px - cx) + (py - cy) * (py - cy);
      if (d2 < bd) { bd = d2; best = [px, py]; }
    }
    return best || [cx, cy];
  };
  FP.nearestOpen = function (x, y) {
    const nav = this.nav;
    if (this.navOpen(x, y) && this.passAt(x, y)) return [x, y];
    const gx0 = (x / nav.cs) | 0, gy0 = (y / nav.cs) | 0;
    for (let r = 1; r < 60; r++) {
      let best = null, bd = Infinity;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const gx = gx0 + dx, gy = gy0 + dy;
        if (gx < 0 || gy < 0 || gx >= nav.nx || gy >= nav.ny) continue;
        if (nav.foot[gy * nav.nx + gx] === Infinity) continue;
        const px = (gx + 0.5) * nav.cs, py = (gy + 0.5) * nav.cs;
        if (!this.passAt(px, py)) continue;
        const d = (px - x) * (px - x) + (py - y) * (py - y);
        if (d < bd) { bd = d; best = [px, py]; }
      }
      if (best) return best;
    }
    return [x, y];
  };
  // A* over the coarse grid, then the path pulled tight. Returns waypoints after the start, or null.
  FP.findPath = function (x0, y0, x1, y1, mounted) {
    const nav = this.nav, cost = mounted ? nav.horse : nav.foot, nx = nav.nx, ny = nav.ny;
    const goal = this.nearestOpen(x1, y1);
    x1 = goal[0]; y1 = goal[1];
    if (this.lineClear(x0, y0, x1, y1)) return [[x1, y1]];
    let st = this.navIndex(x0, y0);
    if (cost[st] === Infinity) { const o = this.nearestOpen(x0, y0); st = this.navIndex(o[0], o[1]); }
    const gi = this.navIndex(x1, y1), gx = gi % nx, gy = (gi / nx) | 0;
    const A = this._as; A.run++;
    const run = A.run, g = A.g, from = A.from, stamp = A.stamp, closed = A.closed, heap = A.heap, hf = A.hf;
    let hn = 0;
    const push = (n, f) => {
      let i = hn++;
      while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; heap[i] = heap[p]; hf[i] = hf[p]; i = p; }
      heap[i] = n; hf[i] = f;
    };
    const pop = () => {
      const top = heap[0], ln = heap[--hn], lf = hf[hn];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= hn) break;
        if (c + 1 < hn && hf[c + 1] < hf[c]) c++;
        if (hf[c] >= lf) break;
        heap[i] = heap[c]; hf[i] = hf[c]; i = c;
      }
      heap[i] = ln; hf[i] = lf;
      return top;
    };
    const hmin = 0.85;
    const heur = (n) => { const dx = Math.abs((n % nx) - gx), dy = Math.abs(((n / nx) | 0) - gy); return hmin * (Math.max(dx, dy) + 0.4142 * Math.min(dx, dy)); };
    stamp[st] = run; g[st] = 0; from[st] = -1; push(st, heur(st));
    let found = false, iter = 0;
    while (hn > 0 && iter++ < 120000) {
      const n = pop();
      if (closed[n] === run) continue;
      closed[n] = run;
      if (n === gi) { found = true; break; }
      const cx = n % nx, cy = (n / nx) | 0, gn = g[n];
      for (let d = 0; d < 8; d++) {
        const dx = d < 3 ? d - 1 : d < 5 ? (d === 3 ? -1 : 1) : d - 6, dy = d < 3 ? -1 : d < 5 ? 0 : 1;
        const ex = cx + dx, ey = cy + dy;
        if (ex < 0 || ey < 0 || ex >= nx || ey >= ny) continue;
        const m = ey * nx + ex, c = cost[m];
        if (c === Infinity || closed[m] === run) continue;
        if (dx && dy && (cost[cy * nx + ex] === Infinity || cost[ey * nx + cx] === Infinity)) continue; // no corner cutting
        const ng = gn + (dx && dy ? 1.4142 : 1) * (c + cost[n]) * 0.5;
        if (stamp[m] !== run || ng < g[m]) { stamp[m] = run; g[m] = ng; from[m] = n; push(m, ng + heur(m)); }
      }
    }
    if (!found) return null;
    const pts = [];
    for (let n = gi; n !== -1; n = from[n]) pts.push(this.navPoint(n));
    pts.reverse();
    pts[pts.length - 1] = [x1, y1];
    // pull the string: from each kept point jump to the farthest point still in a clear straight line
    const out = [];
    let cx = x0, cy = y0, i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.lineClear(cx, cy, pts[j][0], pts[j][1])) j = Math.max(i + 1, j - Math.max(1, ((j - i) / 3) | 0));
      out.push(pts[j]); cx = pts[j][0]; cy = pts[j][1]; i = j;
    }
    if (!out.length) out.push([x1, y1]);
    return out;
  };

  // ---------------------------------------------------------------- generation helpers
  function Gen(F, seed) {
    this.F = F; this.seed = seed | 0; this.r = rng(seed);
    this.salt = 1;
  }
  const GP = Gen.prototype;
  GP.s = function () { return (this.seed * 31 + 7919 * this.salt++) | 0; };
  GP.rand = function (a, b) { return a + (b - a) * this.r(); };
  GP.each = function (fn) {
    const F = this.F, nx = F.nx, ny = F.ny, cs = F.cs, W = F.W;
    for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
      const x = (cx + 0.5) * cs, y = (cy + 0.5) * cs;
      fn(cy * nx + cx, x / W, y / W, x, y);
    }
  };
  // noise sampled in map-relative units, so features keep their share of the field at any size
  GP.noise = function (freq, oct) { const s = this.s(); return (u, v) => fbm(s, u * freq, v * freq, oct || 4); };
  GP.heights = function (fn) { const h = this.F.h; this.each((i, u, v, x, y) => { h[i] += fn(u, v, x, y); }); };
  GP.hill = function (x0, y0, r, height) {
    const F = this.F, h = F.h;
    this.box(x0, y0, r, (i, x, y) => { const d = Math.hypot(x - x0, y - y0) / r; if (d < 1) h[i] += height * (0.5 + 0.5 * Math.cos(Math.PI * d)); });
  };
  GP.box = function (x0, y0, r, fn) {
    const F = this.F, cs = F.cs;
    const ax = clamp(((x0 - r) / cs) | 0, 0, F.nx - 1), bx = clamp(((x0 + r) / cs) | 0, 0, F.nx - 1);
    const ay = clamp(((y0 - r) / cs) | 0, 0, F.ny - 1), by = clamp(((y0 + r) / cs) | 0, 0, F.ny - 1);
    for (let cy = ay; cy <= by; cy++) for (let cx = ax; cx <= bx; cx++) fn(cy * F.nx + cx, (cx + 0.5) * cs, (cy + 0.5) * cs);
  };
  GP.paint = function (kind, test, onlyOn) {
    const k = this.F.k;
    this.each((i, u, v, x, y) => { if ((onlyOn ? onlyOn.indexOf(k[i]) >= 0 : k[i] === K.GRASS || k[i] === K.SCRUB) && test(u, v, x, y, i)) k[i] = kind; });
  };
  // a wandering line from (x0, y0) to (x1, y1): sideways swings of up to amp metres
  GP.meander = function (x0, y0, x1, y1, amp, waves) {
    const n = 160, pts = [], dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), px = -dy / L, py = dx / L;
    const ph = this.rand(0, Math.PI * 2), s = this.s();
    for (let i = 0; i <= n; i++) {
      const t = i / n, env = Math.sin(Math.PI * t) * 0.35 + 0.65;
      const off = amp * env * (0.65 * Math.sin(ph + t * waves * Math.PI * 2) + 0.35 * fbm(s, t * 6, 0.5, 3));
      pts.push([x0 + dx * t + px * off, y0 + dy * t + py * off]);
    }
    return pts;
  };
  // distance from every nearby cell to a polyline, min-merged into dist
  GP.distTo = function (pts, reach, dist) {
    const F = this.F;
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, ay] = pts[s], [bx, by] = pts[s + 1];
      const mx = (ax + bx) / 2, my = (ay + by) / 2, half = Math.hypot(bx - ax, by - ay) / 2 + reach;
      const vx = bx - ax, vy = by - ay, vv = vx * vx + vy * vy || 1;
      this.box(mx, my, half, (i, x, y) => {
        const t = clamp(((x - ax) * vx + (y - ay) * vy) / vv, 0, 1);
        const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
        if (d < dist[i]) dist[i] = d;
      });
    }
    return dist;
  };
  GP.dist = function () { const d = new Float32Array(this.F.k.length); d.fill(1e9); return d; };
  // a river: deep water width w, banks sloping down over bank metres
  GP.river = function (pts, w, kind) {
    const F = this.F, d = this.distTo(pts, w / 2 + 40, this.dist());
    for (let i = 0; i < d.length; i++) {
      const e = d[i] - w / 2;
      if (e < 0) { if (F.k[i] !== K.BRIDGE) F.k[i] = kind === undefined ? K.WATER : kind; F.h[i] -= 4; }
      else if (e < 40) F.h[i] -= 4 * Math.pow(1 - e / 40, 2);
    }
    return { pts, w, d };
  };
  GP.pointAt = function (pts, frac) {
    let total = 0; const seg = [];
    for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); seg.push(l); total += l; }
    let want = total * frac;
    for (let i = 0; i < seg.length; i++) {
      if (want <= seg[i]) {
        const t = want / seg[i], a = pts[i], b = pts[i + 1], L = seg[i] || 1;
        return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, tx: (b[0] - a[0]) / L, ty: (b[1] - a[1]) / L };
      }
      want -= seg[i];
    }
    const a = pts[pts.length - 2], b = pts[pts.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { x: b[0], y: b[1], tx: (b[0] - a[0]) / L, ty: (b[1] - a[1]) / L };
  };
  GP.ford = function (riv, frac, half) {
    const p = this.pointAt(riv.pts, frac), F = this.F;
    this.box(p.x, p.y, half + riv.w, (i, x, y) => {
      const along = (x - p.x) * p.tx + (y - p.y) * p.ty;
      if (Math.abs(along) < half && riv.d[i] < riv.w / 2 + 3 && F.k[i] === K.WATER) { F.k[i] = K.FORD; F.h[i] += 2.5; }
    });
    return p;
  };
  GP.bridge = function (riv, frac, width) {
    const p = this.pointAt(riv.pts, frac), F = this.F, L = riv.w / 2 + 6;
    this.box(p.x, p.y, L + width, (i, x, y) => {
      const along = (x - p.x) * p.tx + (y - p.y) * p.ty, across = (x - p.x) * -p.ty + (y - p.y) * p.tx;
      if (Math.abs(along) < width / 2 && Math.abs(across) < L) {
        if (F.k[i] === K.WATER || F.k[i] === K.FORD) F.k[i] = K.BRIDGE; else F.k[i] = K.ROAD;
      }
    });
    return p;
  };
  GP.road = function (pts, w) {
    const F = this.F, d = this.distTo(pts, w, this.dist());
    for (let i = 0; i < d.length; i++) if (d[i] < w / 2) {
      const k = F.k[i];
      if (k !== K.WATER && k !== K.ROCK && k !== K.BRIDGE && k !== K.FORD) F.k[i] = K.ROAD;
    }
  };
  GP.clear = function (pts, w, kind) {
    const F = this.F, d = this.distTo(pts, w, this.dist());
    for (let i = 0; i < d.length; i++) if (d[i] < w / 2 && (F.k[i] === K.FOREST || F.k[i] === K.SCRUB || F.k[i] === K.ROCK)) F.k[i] = kind === undefined ? K.GRASS : kind;
  };
  GP.lake = function (x0, y0, r, shore, shoreKind) {
    const F = this.F, s = this.s();
    this.box(x0, y0, r * 1.4 + shore, (i, x, y) => {
      const a = Math.atan2(y - y0, x - x0), rr = r * (1 + 0.28 * fbm(s, Math.cos(a) * 1.6 + 3, Math.sin(a) * 1.6 + 3, 3));
      const d = Math.hypot(x - x0, y - y0);
      if (d < rr) { F.k[i] = K.WATER; F.h[i] -= 3 + 3 * (1 - d / rr); }
      else if (d < rr + shore && F.k[i] !== K.WATER && F.k[i] !== K.ROCK) { F.k[i] = shoreKind; F.h[i] -= 1.5 * (1 - (d - rr) / shore); }
    });
  };

  // ---------------------------------------------------------------- the presets
  // Each map borrows its idea from a well-loved real-time strategy map or a famous medieval battlefield.
  const PRESETS = [
    {
      id: 'steppe', name: 'Open Steppe', after: "after Age of Empires II's Arabia and Mongolia",
      desc: 'Rolling grass with low rises, a few copses and scrub. Wide open ground for horsemen to ride round a flank.',
      build(g, W) {
        const n1 = g.noise(3, 4), n2 = g.noise(9, 3);
        g.heights((u, v) => 16 * n1(u, v) + 5 * n2(u, v));
        const hills = 2 + ((g.r() * 3) | 0);
        for (let i = 0; i < hills; i++) g.hill(g.rand(0.12, 0.88) * W, g.rand(0.12, 0.88) * W, g.rand(0.06, 0.13) * W, g.rand(8, 20));
        const fo = g.noise(7, 4), sc = g.noise(11, 3);
        g.paint(K.FOREST, (u, v) => fo(u, v) > 0.4);
        g.paint(K.SCRUB, (u, v) => sc(u, v) > 0.3);
        if (g.r() < 0.6) { // a shallow creek anyone can wade
          const y = (g.mid + g.rand(-0.2, 0.2) * g.span) * W;
          g.river(g.meander(0, y, W, y + g.rand(-0.15, 0.15) * g.span * W, 0.12 * g.span * W, 2.5), Math.max(7, W * 0.004), K.FORD);
        }
      },
    },
    {
      id: 'forest', name: 'Black Forest', after: "after Age of Empires II's Black Forest",
      desc: 'Deep woods split by three lanes and a central clearing. Horse is slow among the trees and ambushes wait in the green.',
      build(g, W) {
        const n1 = g.noise(3, 4);
        g.heights((u, v) => 10 * n1(u, v));
        const fo = g.noise(5, 4);
        g.paint(K.FOREST, (u, v) => fo(u, v) > -0.5);
        const lw = Math.max(46, W * 0.035);
        [0.2, 0.5, 0.8].forEach((fx, i) => {
          const x0 = (fx + g.rand(-0.04, 0.04)) * W, x1 = (fx + g.rand(-0.06, 0.06)) * W;
          const lane = g.meander(x0, 0, x1, W, 0.05 * W, 1.5);
          g.clear(lane, lw * (i === 1 ? 1.25 : 1));
          if (i === 1) g.road(lane, 7);
        });
        g.box(W / 2, W / 2, W * 0.13, (i, x, y) => { if (Math.hypot(x - W / 2, y - W / 2) < W * (0.1 + 0.02 * fo(x / W, y / W)) && g.F.k[i] === K.FOREST) g.F.k[i] = K.GRASS; });
        const glades = 6 + ((g.r() * 5) | 0);
        for (let i = 0; i < glades; i++) {
          const x0 = g.rand(0.08, 0.92) * W, y0 = g.rand(g.lo, g.hi) * W, r = g.rand(0.025, 0.055) * W;
          g.box(x0, y0, r, (k, x, y) => { if (Math.hypot(x - x0, y - y0) < r && g.F.k[k] === K.FOREST) g.F.k[k] = K.SCRUB; });
        }
      },
    },
    {
      id: 'river', name: 'River Crossing', after: "after Age of Empires II's Highland and the bridge at Stirling",
      desc: 'A deep river cuts the field in two. Two fords and one stone bridge: whoever holds the crossings holds the day.',
      build(g, W) {
        const n1 = g.noise(3, 4);
        g.heights((u, v) => 12 * n1(u, v) + 16 * Math.abs(v - g.mid));
        const rw = clamp(W * 0.012, 18, 42);
        const y0 = (g.mid + g.rand(-0.08, 0.08) * g.span) * W, y1 = (g.mid + g.rand(-0.08, 0.08) * g.span) * W;
        const riv = g.river(g.meander(0, y0, W, y1, 0.18 * g.span * W, g.rand(1.8, 2.8)), rw);
        const half = Math.max(24, rw * 1.6);
        g.ford(riv, g.rand(0.14, 0.24), half);
        g.ford(riv, g.rand(0.76, 0.86), half);
        const b = g.bridge(riv, g.rand(0.42, 0.58), 9);
        const road = g.meander(b.x + g.rand(-0.06, 0.06) * W, 0, b.x, b.y - rw, 0.02 * W, 1).concat(g.meander(b.x, b.y + rw, b.x + g.rand(-0.06, 0.06) * W, W, 0.02 * W, 1));
        g.road(road, 7);
        const ma = g.noise(9, 3), fo = g.noise(6, 4);
        g.paint(K.MARSH, (u, v, x, y, i) => riv.d[i] < rw / 2 + 30 && ma(u, v) > 0.15);
        g.paint(K.FOREST, (u, v) => fo(u, v) > 0.33);
      },
    },
    {
      id: 'pass', name: 'Mountain Pass', after: "after Age of Empires II's Mountain Pass and Thermopylae",
      desc: 'A wall of mountains with one broad pass and a narrow goat track. A few good men can hold the gap against many.',
      build(g, W) {
        const n1 = g.noise(3, 4), rid = g.noise(7, 4), wig = g.s(), side = g.r() < 0.5 ? -1 : 1;
        g.heights((u, v) => 16 * n1(u, v));
        const hw = clamp(W * 0.075, 60, 230), gw = clamp(W * 0.011, 11, 28), ph = g.rand(0, 6);
        const passX = (v) => 0.5 * W + 0.05 * W * Math.sin(ph + v * 7) + 0.02 * W * fbm(wig, v * 4, 1, 2);
        const gorgeX = (v) => 0.5 * W + side * 0.3 * W + 0.035 * W * Math.sin(ph * 2 + v * 11);
        const F = g.F;
        g.each((i, u, v, x) => {
          const band = smooth(g.lo - 0.01, g.lo + 0.18 * g.span, v) * (1 - smooth(g.hi - 0.18 * g.span, g.hi + 0.01, v));
          if (band <= 0) return;
          const r = 0.5 + 0.5 * (1 - Math.abs(rid(u, v)));
          const dp = (Math.abs(x - passX(v)) - hw) / (0.06 * W), dg = (Math.abs(x - gorgeX(v)) - gw) / (0.012 * W);
          const m = band * clamp(dp, 0, 1) * clamp(dg, 0, 1) * (0.75 + 0.5 * r);
          F.h[i] += 85 * m * r;
          if (m > 0.52) F.k[i] = K.ROCK;
          else if (m > 0.25 && F.k[i] === K.GRASS) F.k[i] = K.SCRUB;
        });
        g.road(g.meander(passX(0.0), 0, passX(1), W, 0.01 * W, 1).map((p) => [passX(p[1] / W), p[1]]), 6);
        const fo = g.noise(8, 4);
        g.paint(K.FOREST, (u, v) => fo(u, v) > 0.38);
      },
    },
    {
      id: 'highlands', name: 'Highlands', after: "after Age of Empires II's Acropolis and the hill at Hastings",
      desc: 'Steep hills and wooded crests round one great central height. High ground lends reach to archers and weight to a charge.',
      build(g, W) {
        const n1 = g.noise(2.2, 5);
        g.heights((u, v) => 22 * n1(u, v));
        g.hill(W * (0.5 + g.rand(-0.06, 0.06)), W * (g.mid + g.rand(-0.1, 0.1) * g.span), Math.min(W * 0.17, g.span * W * 0.55), 42);
        for (let i = 0; i < 3; i++) g.hill(g.rand(0.12, 0.88) * W, g.rand(g.lo, g.hi) * W, Math.min(g.rand(0.07, 0.11) * W, g.span * W * 0.4), g.rand(18, 32));
        const fo = g.noise(6, 4), sc = g.noise(10, 3), h = g.F.h;
        g.paint(K.FOREST, (u, v, x, y, i) => fo(u, v) > 0.12 && h[i] > 6);
        g.paint(K.SCRUB, (u, v) => sc(u, v) > 0.25);
      },
    },
    {
      id: 'agincourt', name: 'Muddy Field', after: 'after the field of Agincourt',
      desc: 'Fresh-ploughed fields between two great woods that pinch the field to a funnel. Mud tires the heavily armoured.',
      build(g, W) {
        const n1 = g.noise(3, 4), ed = g.noise(6, 3), mu = g.noise(4, 3);
        g.heights((u, v) => 5 * n1(u, v) - 3 * clamp(1 - Math.abs(v - g.mid) / (g.span / 2), 0, 1));
        const cx = W * (0.5 + g.rand(-0.03, 0.03));
        g.paint(K.FOREST, (u, v, x) => {
          if (v < g.lo || v > g.hi) return false;
          const t = (v - g.mid) / (g.span / 2);
          const hw = W * (0.15 + 0.15 * t * t); // 0.15 W at the waist, 0.3 W at the ends
          return Math.abs(x - cx) > hw + 0.035 * W * ed(u, v);
        });
        g.paint(K.MUD, (u, v, x) => Math.abs(v - g.mid) < g.span * 0.35 && Math.abs(x - cx) < W * 0.2 && mu(u, v) > -0.35);
        g.road(g.meander(cx + g.rand(-0.05, 0.05) * W, 0, cx + g.rand(-0.05, 0.05) * W, W, 0.015 * W, 1), 6);
        const fo = g.noise(9, 3);
        g.paint(K.FOREST, (u, v) => (v < g.lo || v > g.hi) && fo(u, v) > 0.45);
      },
    },
    {
      id: 'lakes', name: 'Lakeland', after: "after Age of Empires II's Four Lakes and Alpine Lakes",
      desc: 'Lakes break the middle of the field into a few land bridges between them. Choose your lane and hold its mouth.',
      build(g, W) {
        const n1 = g.noise(3, 4);
        g.heights((u, v) => 10 * n1(u, v));
        const n = 3 + ((g.r() * 3) | 0), gap = Math.max(60, W * 0.06), sp = W / n;
        for (let i = 0; i < n; i++) {
          const x = (i + 0.5) * sp + g.rand(-0.15, 0.15) * sp, y = (g.mid + g.rand(-0.22, 0.22) * g.span) * W;
          const r = Math.min(g.rand(0.06, 0.1) * W, (sp - gap) / 2 / 1.25, g.span * W * 0.32);
          g.lake(x, y, r, 12, g.r() < 0.5 ? K.MARSH : K.SAND);
        }
        const fo = g.noise(7, 4), sc = g.noise(11, 3);
        g.paint(K.FOREST, (u, v) => fo(u, v) > 0.36);
        g.paint(K.SCRUB, (u, v) => sc(u, v) > 0.3);
      },
    },
    {
      id: 'marsh', name: 'Fenland', after: "after Age of Empires II's Marsh and Bog Islands",
      desc: 'Flat fens of reed and bog cut by shallow streams, with a raised causeway across. Firm ground is worth fighting for.',
      build(g, W) {
        const n1 = g.noise(3, 3), ma = g.noise(5, 4), fi = g.noise(8, 3);
        g.heights((u, v) => 3 * n1(u, v));
        g.paint(K.MARSH, (u, v) => ma(u, v) > -0.08 + 0.9 * Math.max(0, Math.abs(v - g.mid) - 0.45 * g.span));
        [-0.2, 0.2].forEach((fy) => { const y = (g.mid + (fy + g.rand(-0.08, 0.08)) * g.span) * W; g.river(g.meander(0, y, W, y + g.rand(-0.12, 0.12) * g.span * W, 0.1 * g.span * W, 3), Math.max(8, W * 0.005), K.FORD); });
        const ponds = 4 + ((g.r() * 3) | 0);
        for (let i = 0; i < ponds; i++) g.lake(g.rand(0.1, 0.9) * W, g.rand(g.lo + 0.1 * g.span, g.hi - 0.1 * g.span) * W, Math.min(g.rand(0.018, 0.035) * W, g.span * W * 0.12), 10, K.MARSH);
        const cx = W * g.rand(0.35, 0.65);
        g.road(g.meander(cx, 0, cx + g.rand(-0.1, 0.1) * W, W, 0.02 * W, 1.2), 8);
        g.paint(K.FOREST, (u, v) => fi(u, v) > 0.4);
        g.paint(K.SCRUB, (u, v) => fi(u, v) > 0.2);
      },
    },
  ];
  TM.MAPS = PRESETS;

  // keep the deployment grounds usable: no cliffs or deep water in them, thinner woods
  function settleZones(g, F) {
    const thin = g.noise(13, 2);
    F.zones.forEach((z) => {
      g.each((i, u, v, x, y) => {
        if (x < z.x0 || x > z.x1 || y < z.y0 || y > z.y1) return;
        const k = F.k[i];
        if (k === K.ROCK || k === K.WATER) { F.k[i] = K.GRASS; F.h[i] = Math.max(F.h[i], 0); }
        else if (k === K.FOREST && thin(u, v) < 0.25) F.k[i] = K.SCRUB;
        else if (k === K.MARSH && thin(u, v) < 0.1) F.k[i] = K.GRASS;
      });
    });
  }
  // make sure the two armies can reach each other: if not, cut a ford or a path straight across
  function connect(g, F) {
    F.buildNav();
    const nav = F.nav, a = F.navIndex((F.zones[0].x0 + F.zones[0].x1) / 2, (F.zones[0].y0 + F.zones[0].y1) / 2);
    const seen = new Uint8Array(nav.foot.length), q = [a];
    seen[a] = 1;
    while (q.length) {
      const n = q.pop(), x = n % nav.nx, y = (n / nav.nx) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ex = x + dx, ey = y + dy;
        if (ex < 0 || ey < 0 || ex >= nav.nx || ey >= nav.ny) continue;
        const m = ey * nav.nx + ex;
        if (!seen[m] && nav.foot[m] !== Infinity) { seen[m] = 1; q.push(m); }
      }
    }
    const b = F.navIndex((F.zones[1].x0 + F.zones[1].x1) / 2, (F.zones[1].y0 + F.zones[1].y1) / 2);
    if (seen[b]) return;
    const x = F.W * 0.5;
    const pts = [[x, 0], [x, F.H]];
    const d = g.distTo(pts, 40, g.dist());
    for (let i = 0; i < d.length; i++) if (d[i] < 30) { if (F.k[i] === K.ROCK) F.k[i] = K.SCRUB; else if (F.k[i] === K.WATER) F.k[i] = K.FORD; }
    F.buildNav();
  }

  // One army's ground raised into a long ridge along the front of its deployment zone: a gentle back slope behind it,
  // and a forward slope falling about halfway across the gap towards the enemy.
  function raiseGround(g, F, side) {
    const z = F.zones[side], W = F.W, gap = g.span * W, depth = z.y1 - z.y0;
    const H = clamp(W * 0.011, 16, 36), wob = g.noise(2, 2);
    const crest = side === 0 ? z.y0 + 10 : z.y1 - 10;
    g.each((i, u, v, x, y) => {
      const ahead = (side === 0 ? crest - y : y - crest) + wob(u, v) * gap * 0.08; // metres towards the enemy
      const k = ahead <= 0 ? 1 - 0.3 * smooth(0, depth, -ahead) : 1 - smooth(0, gap * 0.55, ahead);
      F.h[i] += H * k;
    });
  }

  // Build a field. res is the number of terrain cells across (512 for play, less for previews).
  // opts.high: 0 or 1 gives that side the high ground.
  TM.makeField = function (presetId, seed, W, res, opts) {
    let P = PRESETS.find((p) => p.id === presetId);
    if (!P) P = PRESETS[(rng(seed)() * PRESETS.length) | 0];
    const F = new Field(W, res || 512), g = new Gen(F, seed);
    F.preset = P.id; F.name = P.name; F.seed = seed;
    // the two deployment grounds face each other across a gap that does not grow past a long march
    const gap = Math.min(0.38 * W, 480 + 0.1 * W), depth = Math.min(Math.max(0.19 * W, 260), W / 2 - gap / 2 - 0.05 * W);
    F.zones = [
      { side: 0, x0: W * 0.1, x1: W * 0.9, y0: W / 2 + gap / 2, y1: W / 2 + gap / 2 + depth, face: -Math.PI / 2 },
      { side: 1, x0: W * 0.1, x1: W * 0.9, y0: W / 2 - gap / 2 - depth, y1: W / 2 - gap / 2, face: Math.PI / 2 },
    ];
    // the band between them, as shares of the field: where the presets put their features
    g.lo = F.zones[1].y1 / W; g.hi = F.zones[0].y0 / W; g.mid = (g.lo + g.hi) / 2; g.span = g.hi - g.lo;
    P.build(g, W);
    F.high = opts && (opts.high === 0 || opts.high === 1) ? opts.high : null;
    if (F.high != null) raiseGround(g, F, F.high);
    settleZones(g, F);
    connect(g, F);
    let lo = Infinity, hi = -Infinity, sum = 0;
    for (let i = 0; i < F.h.length; i++) { const v = F.h[i]; if (v < lo) lo = v; if (v > hi) hi = v; sum += v; }
    F.hmin = lo; F.hmax = hi; F.hmean = sum / F.h.length;
    return F;
  };
  // a side length that leaves room for the armies: wider fields for bigger battles
  TM.fieldSize = function (totalMen) { return Math.round(clamp(1300 + 9.5 * Math.sqrt(totalMen), 1400, 4200) / 100) * 100; };
})(typeof window !== 'undefined' ? window : this);
