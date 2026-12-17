/* Tümen — the canvas renderer, seen from straight above. The terrain is painted once into a cache (the fallen are
   stamped onto it as they die). Each frame draws the cache, the fog of war, the soldiers (one pixel each from far
   away, small figures up close), arrows in flight, unit banners and the order overlays. */
(function (root) {
  'use strict';
  const TM = root.TM;
  const K = TM.K;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const hash2 = TM.noise.hash2, fbm = TM.noise.fbm;

  // ---------------------------------------------------------------- colours
  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (h, a) => { const c = hex(h); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
  const mix = (h, t, f) => { const a = hex(h), b = hex(t); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * f).toString(16).padStart(2, '0')).join(''); };
  TM.color = { hex, rgba, mix };
  const KC = [
    [154, 171, 98],   // grass
    [74, 98, 52],     // forest floor
    [44, 92, 118],    // deep water
    [104, 146, 158],  // ford
    [118, 132, 84],   // marsh
    [140, 133, 122],  // cliffs
    [190, 168, 124],  // road
    [132, 100, 66],   // bridge
    [120, 98, 70],    // mud
    [138, 156, 88],   // scrub
    [214, 196, 148],  // sand
  ];

  // ---------------------------------------------------------------- unit icons (24 x 24, stroked and filled)
  const ICON_SRC = {
    fork: [['s', 'M12 22V8'], ['s', 'M7.5 2.5v5a4.5 4.5 0 0 0 9 0v-5'], ['s', 'M12 2.5v5']],
    spear: [['s', 'M12 22.5V8'], ['f', 'M12 1.5l3 6.6-3 1.7-3-1.7z']],
    pike: [['s', 'M5.5 22.5L16.8 1.6'], ['s', 'M18.5 22.5L7.2 1.6']],
    halberd: [['s', 'M12 22.5V3'], ['f', 'M12.6 5.2c4 .2 6.3 2 6.5 5.2-2.2-1.2-4.3-1.4-6.5-1.2z'], ['f', 'M12 .8l1.7 3.2h-3.4z'], ['f', 'M11.4 6.8l-3.6 1.6 3.6 1.1z']],
    sword: [['f', 'M11 2.4h2V15h-2z'], ['s', 'M6.8 15.9h10.4'], ['s', 'M12 16.2v4.4'], ['f', 'M10.7 20.4h2.6v2h-2.6z']],
    greatsword: [['f', 'M11.1 1.2h1.8l.3 15h-2.4z'], ['s', 'M6.3 16.6h11.4'], ['s', 'M12 17v5.5']],
    axe: [['s', 'M8.6 22.5L15 3'], ['f', 'M13.4 4.4c3.6-1.3 6.7 0 8.2 3.1-2.7-.3-5 .4-7 2.4z']],
    bow: [['s', 'M7 2.5c9.5 4 9.5 15 0 19'], ['s', 'M7 2.5v19'], ['s', 'M3.5 12h15'], ['f', 'M20.5 12l-3.6-2.2v4.4z']],
    xbow: [['s', 'M3.5 8.5c5-4.2 12-4.2 17 0'], ['s', 'M12 6v16'], ['s', 'M3.5 8.5l8.5 4 8.5-4'], ['f', 'M12 2l1.7 3.4h-3.4z']],
    horse: [['f', 'M7 21.5h11v-2c0-3.5-1.8-6-3-8l1.5-1.2c1.4.8 2.8.3 3.5-.8L16.8 6c-.9-1.2-2.4-2.3-4-2.7L12 1.5l-1.5 2.3C7.5 5.6 6.2 9 7.2 12.4L9.5 15c-1.6 1.3-2.5 3.1-2.5 6.5z']],
    lance: [['f', 'M8 21.5h10v-2c0-3.2-1.6-5.4-2.7-7.2l1.4-1.1c1.3.7 2.5.3 3.2-.7l-1.6-3.7c-.8-1.1-2.2-2.1-3.6-2.4L14 2.6l-1.4 2C9.9 6.3 8.7 9.3 9.6 12.4l2.1 2.4C10.2 16 9.4 17.6 9.4 21.5z'], ['s', 'M1.8 15.5L22 3.2']],
    horsebow: [['f', 'M8.5 21.5h10v-2c0-3.2-1.6-5.4-2.7-7.2l1.4-1.1c1.3.7 2.5.3 3.2-.7l-1.6-3.7c-.8-1.1-2.2-2.1-3.6-2.4l-.7-1.8-1.4 2c-2.7 1.7-3.9 4.7-3 7.8l2.1 2.4c-1.5 1.2-2.3 2.8-2.3 6.7z'], ['s', 'M3 2.8c4.6 2.6 4.6 9.6 0 12.2'], ['s', 'M3 2.8v12.2']],
    crown: [['f', 'M3.8 18.2l-1-11 5.3 4.3L12 3.6l3.9 7.9 5.3-4.3-1 11z'], ['f', 'M3.8 19.6h16.4v2.2H3.8z']],
  };
  const ICONS = {};
  if (root.Path2D) Object.keys(ICON_SRC).forEach((k) => { ICONS[k] = ICON_SRC[k].map(([t, d]) => [t, new Path2D(d)]); });
  TM.ICON_SRC = ICON_SRC;
  function drawIcon(ctx, key, x, y, size, color) {
    const parts = ICONS[key] || ICONS.sword;
    if (!parts) return;
    ctx.save();
    ctx.translate(x - size / 2, y - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [t, p] of parts) { if (t === 'f') ctx.fill(p); else ctx.stroke(p); }
    ctx.restore();
  }
  TM.drawIcon = drawIcon;
  // the charge on a faction's flag
  TM.drawEmblem = function (ctx, kind, x, y, s, color) {
    ctx.save();
    ctx.translate(x, y); ctx.scale(s / 24, s / 24);
    ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 3;
    const P = (d) => new Path2D(d);
    if (kind === 'lions') { ctx.lineWidth = 2.6; for (const yy of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(-7, yy); ctx.lineTo(5, yy); ctx.lineTo(7.5, yy - 2.2); ctx.stroke(); } }
    else if (kind === 'fleur') { ctx.fill(P('M0-9c2.6 2.4 2.6 6.3 0 9-2.6-2.7-2.6-6.6 0-9zM-1.2 1.5C-4 -2-8.5-1-8 2.6c.4 2.4 3.2 2.2 4.5.6M1.2 1.5C4-2 8.5-1 8 2.6c-.4 2.4-3.2 2.2-4.5.6M-5 2.4h10v2H-5zM-1.1 4h2.2v5h-2.2z')); }
    else if (kind === 'eagle') { ctx.fill(P('M0-4l3-4 1.4 3 6-3.4-2.4 6.6L11 1.6 4.6 3.2 6 8.5 1.6 5.6 0 10-1.6 5.6-6 8.5-4.6 3.2-11 1.6-8-1.8-10.4-8.4l6 3.4 1.4-3z')); }
    else if (kind === 'saltire') { ctx.lineWidth = 4.2; ctx.beginPath(); ctx.moveTo(-9, -8); ctx.lineTo(9, 8); ctx.moveTo(9, -8); ctx.lineTo(-9, 8); ctx.stroke(); }
    else if (kind === 'cross') { ctx.lineWidth = 3.6; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(0, 9); ctx.moveTo(-9, 0); ctx.lineTo(9, 0); ctx.stroke(); for (const [a, b] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) { ctx.beginPath(); ctx.arc(a, b, 2, 0, TAU); ctx.fill(); } }
    else if (kind === 'crescent') { ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, TAU); ctx.arc(3.4, -1.2, 7.2, 0, TAU, true); ctx.fill(); }
    else if (kind === 'star') { ctx.beginPath(); for (let i = 0; i < 16; i++) { const r = i % 2 ? 4 : 9, a = (i / 16) * TAU - Math.PI / 2; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else if (kind === 'tamga') { ctx.lineWidth = 2.8; ctx.beginPath(); ctx.moveTo(0, 9); ctx.lineTo(0, -8); ctx.moveTo(-7, -7); ctx.lineTo(-7, 0); ctx.quadraticCurveTo(-7, 3, 0, 3); ctx.quadraticCurveTo(7, 3, 7, 0); ctx.lineTo(7, -7); ctx.stroke(); }
    ctx.restore();
  };
  // a small flag canvas for a faction: field colour, a dark rim and the charge
  TM.flagCanvas = function (fac, w, h, scale) {
    const k = scale || 2, cv = document.createElement('canvas');
    cv.width = w * k; cv.height = h * k;
    const c = cv.getContext('2d');
    c.scale(k, k);
    c.fillStyle = fac.color; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(0, h * 0.82, w, h * 0.18);
    TM.drawEmblem(c, fac.banner, w / 2, h / 2, Math.min(w, h) * 0.8, fac.alt);
    c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, w - 1, h - 1);
    return cv;
  };

  // ---------------------------------------------------------------- the renderer
  function Renderer(canvas, mini) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.mini = mini; this.mctx = mini ? mini.getContext('2d') : null;
    this.cam = { x: 0, y: 0, s: 1 };
    this.view = { w: 300, h: 300, dpr: 1 };
    this.B = null; this.side = 0;
    this.px = document.createElement('canvas'); this.pctx = this.px.getContext('2d');
    this.fogCv = document.createElement('canvas'); this.fogStamp = -1;
    this.sel = new Set(); this.hover = null; this.preview = null; this.box = null;
  }
  TM.Renderer = Renderer;
  const RP = Renderer.prototype;

  RP.resize = function () {
    const r = this.cv.getBoundingClientRect(), dpr = Math.min(2, root.devicePixelRatio || 1);
    this.view = { w: Math.max(50, r.width), h: Math.max(50, r.height), dpr };
    this.cv.width = Math.round(this.view.w * dpr); this.cv.height = Math.round(this.view.h * dpr);
    this.px.width = Math.round(this.view.w); this.px.height = Math.round(this.view.h);
    this.pimg = this.pctx.createImageData(this.px.width, this.px.height);
    this.pbuf = new Uint32Array(this.pimg.data.buffer);
    if (this.B) this.clampCam();
  };
  RP.minScale = function () { return this.B ? Math.min(this.view.w, this.view.h) / this.B.W * 0.92 : 0.2; };
  RP.clampCam = function () {
    const B = this.B, c = this.cam;
    c.s = clamp(c.s, this.minScale(), 16);
    const hw = this.view.w / 2 / c.s, hh = this.view.h / 2 / c.s;
    c.x = hw * 2 > B.W ? B.W / 2 : clamp(c.x, hw - 60, B.W - hw + 60);
    c.y = hh * 2 > B.H ? B.H / 2 : clamp(c.y, hh - 60, B.H - hh + 60);
  };
  RP.toWorld = function (sx, sy) { const c = this.cam; return [c.x + (sx - this.view.w / 2) / c.s, c.y + (sy - this.view.h / 2) / c.s]; };
  RP.toScreen = function (x, y) { const c = this.cam; return [(x - c.x) * c.s + this.view.w / 2, (y - c.y) * c.s + this.view.h / 2]; };
  RP.zoomAt = function (sx, sy, f) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.cam.s = clamp(this.cam.s * f, this.minScale(), 16);
    this.cam.x = wx - (sx - this.view.w / 2) / this.cam.s;
    this.cam.y = wy - (sy - this.view.h / 2) / this.cam.s;
    this.clampCam();
  };
  RP.lookAt = function (x, y, s) { this.cam.x = x; this.cam.y = y; if (s) this.cam.s = s; this.clampCam(); };

  RP.setBattle = function (B, side) {
    this.B = B; this.side = side;
    this.paintTerrain();
    this.fogCv.width = B.vnx; this.fogCv.height = B.vny;
    this.fctx = this.fogCv.getContext('2d');
    this.fimg = this.fctx.createImageData(B.vnx, B.vny);
    this.fogStamp = -1;
    this.colors = B.sides.map((s) => ({ body: s.color, dark: mix(s.color, '#000000', 0.45), lite: mix(s.color, '#ffffff', 0.45), rgb: hex(s.color), alt: s.alt }));
    if (this.mini) this.paintMiniBase();
    this.lookAt(B.W / 2, B.H / 2, this.minScale());
  };

  // ---------------------------------------------------------------- terrain painting
  RP.paintTerrain = function () {
    const F = this.B.F, W = F.W, nx = F.nx, ny = F.ny, cs = F.cs;
    const r = Math.min(1.25, 3072 / W);
    const pw = Math.round(W * r), ph = pw;
    const cv = (this.terrain = document.createElement('canvas'));
    cv.width = pw; cv.height = ph;
    this.tr = r;
    const ctx = (this.tctx = cv.getContext('2d'));
    const img = ctx.createImageData(pw, ph), data = img.data;
    // light from the north-west on the slopes of every cell
    const shade = new Float32Array(nx * ny), h = F.h;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = y * nx + x;
      const hx = (h[y * nx + Math.min(nx - 1, x + 1)] - h[y * nx + Math.max(0, x - 1)]) / (2 * cs);
      const hy = (h[Math.min(ny - 1, y + 1) * nx + x] - h[Math.max(0, y - 1) * nx + x]) / (2 * cs);
      const k = F.k[i] === K.ROCK ? 2.4 : 1.6;
      shade[i] = clamp(1 + (-hx * 0.7 - hy * 0.7) * k * 1.6, 0.55, 1.35);
    }
    const seed = (F.seed | 0) + 17, hmean = F.hmean;
    const inv = 1 / cs;
    for (let py = 0; py < ph; py++) {
      const wy = (py + 0.5) / r;
      for (let px = 0; px < pw; px++) {
        const wx = (px + 0.5) / r;
        // wobble the borders between kinds so they read as ground, not tiles
        const jx = (hash2(seed, px >> 2, py >> 2) - 0.5) * cs * 0.9, jy = (hash2(seed + 9, px >> 2, py >> 2) - 0.5) * cs * 0.9;
        const kx = clamp(((wx + jx) * inv) | 0, 0, nx - 1), ky = clamp(((wy + jy) * inv) | 0, 0, ny - 1);
        const kind = F.k[ky * nx + kx];
        // bilinear height and light
        let fx = wx * inv - 0.5, fy = wy * inv - 0.5;
        fx = clamp(fx, 0, nx - 1.001); fy = clamp(fy, 0, ny - 1.001);
        const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, i0 = y0 * nx + x0;
        const hh = (h[i0] * (1 - tx) + h[i0 + 1] * tx) * (1 - ty) + (h[i0 + nx] * (1 - tx) + h[i0 + nx + 1] * tx) * ty;
        let sh = (shade[i0] * (1 - tx) + shade[i0 + 1] * tx) * (1 - ty) + (shade[i0 + nx] * (1 - tx) + shade[i0 + nx + 1] * tx) * ty;
        const base = KC[kind];
        let cr = base[0], cg = base[1], cb = base[2];
        const grain = hash2(seed + 3, px, py) - 0.5;
        if (kind === K.GRASS || kind === K.SCRUB) {
          const patch = fbm(seed, wx / 90, wy / 90, 3);
          cr += patch * 16 + grain * 10; cg += patch * 14 + grain * 10; cb += patch * 6 + grain * 6;
          if (kind === K.SCRUB) {
            const c = this.cellular(wx, wy, 6.5, seed + 5);
            if (c < 1.6) { const k2 = 1 - c / 1.6; cr -= 52 * k2; cg -= 40 * k2; cb -= 44 * k2; }
          }
        } else if (kind === K.FOREST) {
          // a canopy of round crowns lit from the north-west
          const c = this.cellular(wx - 0.6, wy - 0.6, 4.6, seed + 7);
          const crown = clamp(1 - c / 2.6, 0, 1);
          cr = 52 + crown * 40 + grain * 10; cg = 74 + crown * 46 + grain * 10; cb = 38 + crown * 20 + grain * 6;
          sh = sh * 0.92 + 0.08;
        } else if (kind === K.WATER) {
          const w = fbm(seed + 2, wx / 30, wy / 30, 2);
          cr += w * 6; cg += w * 9; cb += w * 12; sh = 1 + (sh - 1) * 0.2;
        } else if (kind === K.FORD) {
          const w = fbm(seed + 2, wx / 8, wy / 8, 2);
          cr += w * 14; cg += w * 14; cb += w * 10; sh = 1 + (sh - 1) * 0.3;
        } else if (kind === K.MARSH) {
          const w = fbm(seed + 4, wx / 14, wy / 14, 3);
          if (w > 0.18) { cr = 82; cg = 116; cb = 120; } else { cr += grain * 24; cg += grain * 22; cb += grain * 10; }
          if (hash2(seed + 6, px, py) > 0.93) { cr -= 40; cg -= 30; cb -= 30; }
        } else if (kind === K.ROCK) {
          cr += grain * 22; cg += grain * 22; cb += grain * 20;
          if (hh > F.hmax - (F.hmax - hmean) * 0.25) { cr = 236; cg = 232; cb = 224; }
        } else if (kind === K.MUD) {
          const furrow = Math.sin(wx * 1.4 + wy * 0.35);
          cr += furrow * 12 + grain * 10; cg += furrow * 10 + grain * 8; cb += furrow * 8 + grain * 6;
        } else if (kind === K.ROAD) {
          cr += grain * 16; cg += grain * 14; cb += grain * 12;
        } else if (kind === K.BRIDGE) {
          const plank = ((wx + wy) * 0.9) % 1 < 0.15 ? -26 : 0;
          cr += plank; cg += plank; cb += plank;
          sh = 1;
        } else { cr += grain * 12; cg += grain * 12; cb += grain * 10; }
        // higher ground a touch paler, and faint contour lines every 5 m on open ground
        const lift = clamp((hh - hmean) * 0.004, -0.08, 0.12);
        let m = sh * (1 + lift);
        if (kind !== K.WATER && kind !== K.FOREST && kind !== K.BRIDGE) {
          const c5 = hh / 5, fr = c5 - Math.floor(c5);
          if (fr < 0.06 || fr > 0.97) m *= 0.9;
        }
        const o = (py * pw + px) * 4;
        data[o] = clamp(cr * m, 0, 255); data[o + 1] = clamp(cg * m, 0, 255); data[o + 2] = clamp(cb * m, 0, 255); data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // dark banks along deep water
    ctx.save();
    ctx.scale(r, r);
    ctx.strokeStyle = 'rgba(30,26,18,0.35)'; ctx.lineWidth = 1.2 / r;
    ctx.beginPath();
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const k = F.k[y * nx + x];
      if (k !== K.WATER) continue;
      if (x + 1 < nx && F.k[y * nx + x + 1] !== K.WATER && F.k[y * nx + x + 1] !== K.BRIDGE) { ctx.moveTo((x + 1) * cs, y * cs); ctx.lineTo((x + 1) * cs, (y + 1) * cs); }
      if (x > 0 && F.k[y * nx + x - 1] !== K.WATER && F.k[y * nx + x - 1] !== K.BRIDGE) { ctx.moveTo(x * cs, y * cs); ctx.lineTo(x * cs, (y + 1) * cs); }
      if (y + 1 < ny && F.k[(y + 1) * nx + x] !== K.WATER && F.k[(y + 1) * nx + x] !== K.BRIDGE) { ctx.moveTo(x * cs, (y + 1) * cs); ctx.lineTo((x + 1) * cs, (y + 1) * cs); }
      if (y > 0 && F.k[(y - 1) * nx + x] !== K.WATER && F.k[(y - 1) * nx + x] !== K.BRIDGE) { ctx.moveTo(x * cs, y * cs); ctx.lineTo((x + 1) * cs, y * cs); }
    }
    ctx.stroke();
    ctx.restore();
  };
  // distance to the nearest point of a jittered grid (spacing sp): round blobs for tree crowns and bushes
  RP.cellular = function (x, y, sp, seed) {
    const gx = Math.floor(x / sp), gy = Math.floor(y / sp);
    let best = 1e9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = gx + dx, cy = gy + dy;
      const px = (cx + 0.15 + hash2(seed, cx, cy) * 0.7) * sp, py = (cy + 0.15 + hash2(seed + 1, cx, cy) * 0.7) * sp;
      const d = (px - x) * (px - x) + (py - y) * (py - y);
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };
  // the fallen, stamped into the terrain as they drop
  RP.stampCorpses = function () {
    const c = this.B.corpses;
    if (!c.length) return;
    const ctx = this.tctx, r = this.tr;
    for (let i = 0; i < c.length; i += 4) {
      const x = c[i] * r, y = c[i + 1] * r, mounted = c[i + 3];
      ctx.fillStyle = mounted ? 'rgba(70,46,30,0.85)' : (c[i + 2] === this.side ? 'rgba(96,36,30,0.78)' : 'rgba(78,40,34,0.78)');
      const s = Math.max(1, (mounted ? 1.9 : 0.9) * r);
      ctx.fillRect(x - s / 2, y - s / 2, s, s * (mounted ? 0.6 : 1));
    }
    c.length = 0;
  };

  // ---------------------------------------------------------------- fog
  RP.updateFog = function () {
    const B = this.B, side = this.side;
    if (B.fog === 0 || side < 0) return;
    const st = B.vstamp[side];
    if (st === this.fogStamp) return;
    this.fogStamp = st;
    const vis = B.vis[side], seen = B.seen[side], d = this.fimg.data, full = B.fog === 2 && B.phase === 'battle';
    const nx = B.vnx, ny = B.vny, n = nx * ny;
    let a = this.fa, t = this.fb;
    if (!a || a.length !== n) { a = this.fa = new Float32Array(n); t = this.fb = new Float32Array(n); }
    for (let i = 0; i < n; i++) a[i] = vis[i] === st ? 0 : full && !seen[i] ? 215 : 112;
    // soften the edges: a [1 2 1] blur across, then down, twice
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = y * nx + x; t[i] = (a[x > 0 ? i - 1 : i] + 2 * a[i] + a[x < nx - 1 ? i + 1 : i]) * 0.25; }
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = y * nx + x; a[i] = (t[y > 0 ? i - nx : i] + 2 * t[i] + t[y < ny - 1 ? i + nx : i]) * 0.25; }
    }
    for (let i = 0; i < n; i++) { const o = i * 4; d[o] = 14; d[o + 1] = 12; d[o + 2] = 10; d[o + 3] = a[i]; }
    this.fctx.putImageData(this.fimg, 0, 0);
  };

  // ---------------------------------------------------------------- the frame
  // alpha: share of the way from the last tick to the next, for smooth movement
  RP.draw = function (alpha, ui) {
    const B = this.B, ctx = this.ctx, v = this.view, c = this.cam, dpr = v.dpr;
    this.stampCorpses();
    this.updateFog();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1b1712';
    ctx.fillRect(0, 0, v.w, v.h);
    // terrain
    const [wx0, wy0] = this.toWorld(0, 0), [wx1, wy1] = this.toWorld(v.w, v.h);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium';
    ctx.save();
    ctx.translate(v.w / 2 - c.x * c.s, v.h / 2 - c.y * c.s);
    ctx.scale(c.s, c.s);
    ctx.drawImage(this.terrain, 0, 0, this.terrain.width, this.terrain.height, 0, 0, B.W, B.H);
    ctx.imageSmoothingEnabled = true;
    // fog of war over the ground (the men we can see are drawn above it)
    if (B.fog && this.side >= 0) {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.fogCv, 0, 0, B.vnx, B.vny, 0, 0, B.vnx * B.vcs, B.vny * B.vcs);
    }
    // deployment ground
    if (B.phase === 'deploy' && this.side >= 0) {
      const z = B.F.zones[this.side];
      ctx.fillStyle = 'rgba(215,166,70,0.13)'; ctx.fillRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
      ctx.setLineDash([10 / c.s, 6 / c.s]); ctx.strokeStyle = 'rgba(232,186,90,0.95)'; ctx.lineWidth = 2.2 / c.s;
      ctx.strokeRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0); ctx.setLineDash([]);
    }
    ctx.restore();
    // what the player knows of each unit
    const shown = (U) => this.side < 0 || B.sees(this.side, U);
    this.drawGhosts(ctx);
    if (ui && ui.ranges) for (const U of ui.ranges()) this.drawRange(ctx, U);
    this.drawUnderlays(ctx, ui);
    if (c.s < 1.7) this.drawSoldiersPixels(alpha, shown);
    else this.drawSoldiersVector(alpha, shown);
    this.drawMissiles(alpha);
    this.drawOrders(ctx, ui);
    this.drawBanners(ctx, shown, ui);
    if (this.mark) this.drawMark(ctx, this.mark);
    if (this.box) {
      const b = this.box;
      ctx.fillStyle = 'rgba(215,166,70,0.12)'; ctx.strokeStyle = 'rgba(240,200,110,0.9)'; ctx.lineWidth = 1;
      ctx.fillRect(Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.abs(b[2] - b[0]), Math.abs(b[3] - b[1]));
      ctx.strokeRect(Math.min(b[0], b[2]) + 0.5, Math.min(b[1], b[3]) + 0.5, Math.abs(b[2] - b[0]), Math.abs(b[3] - b[1]));
    }
  };

  // a unit's footprint as a rotated rectangle, in world units, around (x, y)
  function footprint(ctx, x, y, face, w, d, s, toS) {
    const cf = Math.cos(face), sf = Math.sin(face), rx = -sf, ry = cf;
    const pts = [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([lx, ly]) => toS(x + rx * lx + cf * ly, y + ry * lx + sf * ly));
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
  }
  RP.footprint = function (x, y, face, w, d) { footprint(this.ctx, x, y, face, w, d, this.cam.s, (a, b) => this.toScreen(a, b)); };

  // How far a missile unit can shoot from where it stands. Arrows reach further downhill and fall short uphill, so
  // the outline follows the ground: each of 72 bearings is walked out to the last point within reach.
  RP.rangePoly = function (U) {
    const c = U._rp;
    if (c && Math.abs(c.x - U.cx) < 3 && Math.abs(c.y - U.cy) < 3) return c.pts;
    const B = this.B, F = B.F, R0 = U.T.mis.range, h0 = F.heightAt(U.cx, U.cy), pts = [];
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * TAU, dx = Math.cos(a), dy = Math.sin(a);
      let best = 0;
      for (let d = 4; d <= R0 + 64; d += 4) {
        const x = U.cx + dx * d, y = U.cy + dy * d;
        if (x < 0 || y < 0 || x > B.W || y > B.H) break;
        if (d <= R0 + clamp((h0 - F.heightAt(x, y)) * 1.2, -25, 60)) best = d;
      }
      pts.push(U.cx + dx * best, U.cy + dy * best);
    }
    U._rp = { x: U.cx, y: U.cy, pts };
    return pts;
  };
  RP.drawRange = function (ctx, U) {
    if (!U.T.mis || !U.onField()) return;
    const pts = this.rangePoly(U), mine = U.side === this.side || this.side < 0;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) { const [sx, sy] = this.toScreen(pts[i], pts[i + 1]); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); }
    ctx.closePath();
    ctx.fillStyle = mine ? 'rgba(127,179,213,0.08)' : 'rgba(223,98,72,0.08)'; ctx.fill();
    ctx.setLineDash([7, 5]); ctx.lineWidth = 1.5;
    ctx.strokeStyle = mine ? 'rgba(150,200,232,0.9)' : 'rgba(240,120,95,0.9)'; ctx.stroke(); ctx.setLineDash([]);
    // the reach written at the northern edge
    let top = 1;
    for (let i = 1; i < pts.length; i += 2) if (pts[i] < pts[top]) top = i;
    const [lx, ly] = this.toScreen(pts[top - 1], pts[top]);
    const txt = `${U.hasAmmo() ? '' : 'Out of ammunition · '}${U.T.mis.range} m`;
    ctx.font = '700 11px "Alegreya Sans", sans-serif'; ctx.textAlign = 'center';
    const w = ctx.measureText(txt).width + 10;
    ctx.fillStyle = 'rgba(21,18,14,0.85)'; ctx.fillRect(lx - w / 2, ly - 16, w, 15);
    ctx.fillStyle = mine ? '#bfe0f4' : '#ffb3a3'; ctx.fillText(txt, lx, ly - 5);
  };
  RP.drawMark = function (ctx, m) {
    const [x, y] = this.toScreen(m.x, m.y);
    ctx.strokeStyle = 'rgba(21,18,14,0.9)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, 7, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#f4d27f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 7, 0, TAU); ctx.moveTo(x - 12, y); ctx.lineTo(x - 4, y); ctx.moveTo(x + 4, y); ctx.lineTo(x + 12, y); ctx.moveTo(x, y - 12); ctx.lineTo(x, y - 4); ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 12); ctx.stroke();
  };
  RP.drawGhosts = function (ctx) {
    const B = this.B, side = this.side, t = B.t;
    if (side < 0 || !B.fog) return;
    for (const U of B.units) {
      if (U.side === side || !U.onField() || B.sees(side, U)) continue;
      const g = U.ghost[side];
      if (!g) continue;
      const age = t - g.t;
      if (age > 90) continue;
      const a = clamp(1 - age / 90, 0.15, 0.7);
      this.footprint(g.x, g.y, g.face, Math.max(g.w, 6), Math.max(g.d, 4));
      ctx.setLineDash([5, 4]); ctx.strokeStyle = rgba(this.colors[U.side].body, a); ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
      const [sx, sy] = this.toScreen(g.x, g.y);
      ctx.fillStyle = `rgba(238,226,196,${a})`; ctx.font = '700 12px "Alegreya Sans", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('?', sx, sy + 4);
    }
  };

  RP.drawUnderlays = function (ctx, ui) {
    const B = this.B;
    for (const U of B.units) {
      if (!U.onField()) continue;
      const sel = this.sel.has(U), hov = this.hover === U;
      if (!sel && !hov) continue;
      if (U.side !== this.side && this.side >= 0 && !B.sees(this.side, U)) continue;
      this.footprint(U.cx, U.cy, U.face, Math.max(U.width, 4) + 3, Math.max(U.depth, 3) + 3);
      ctx.fillStyle = U.side === this.side || this.side < 0 ? (sel ? 'rgba(240,205,120,0.20)' : 'rgba(240,205,120,0.10)') : 'rgba(223,98,72,0.18)';
      ctx.fill();
      ctx.strokeStyle = U.side === this.side || this.side < 0 ? (sel ? 'rgba(244,210,128,0.95)' : 'rgba(244,210,128,0.55)') : 'rgba(240,120,95,0.9)';
      ctx.lineWidth = sel ? 1.6 : 1; ctx.stroke();
      // facing chevron
      if (sel) {
        const fx = Math.cos(U.face), fy = Math.sin(U.face), d = U.depth / 2 + 3;
        const [ax, ay] = this.toScreen(U.cx + fx * d, U.cy + fy * d);
        ctx.beginPath(); ctx.moveTo(ax + fx * 8, ay + fy * 8); ctx.lineTo(ax - fy * 6, ay + fx * 6); ctx.lineTo(ax + fy * 6, ay - fx * 6); ctx.closePath();
        ctx.fillStyle = 'rgba(244,210,128,0.9)'; ctx.fill();
      }
    }
  };

  // far away: every soldier a pixel or two, written straight into an image
  RP.drawSoldiersPixels = function (alpha, shown) {
    const B = this.B, S = B.S, v = this.view, c = this.cam, buf = this.pbuf, W = this.px.width, H = this.px.height;
    buf.fill(0);
    const ox = v.w / 2 - c.x * c.s, oy = v.h / 2 - c.y * c.s, s = c.s;
    const ps = Math.max(1, Math.round(s * 0.95)), pc = Math.max(1, Math.round(s * 1.5));
    const side = this.side, fogOn = B.fog && side >= 0, vis = fogOn ? B.vis[side] : null, st = fogOn ? B.vstamp[side] : 0;
    const vcs = B.vcs, vnx = B.vnx;
    for (const U of B.units) {
      if (!U.onField() || !shown(U)) continue;
      if ((U.maxx + 5) * s + ox < 0 || (U.minx - 5) * s + ox > W || (U.maxy + 5) * s + oy < 0 || (U.miny - 5) * s + oy > H) continue;
      const col = this.colors[U.side], sel = this.sel.has(U);
      const rgb = sel ? hex(col.lite) : col.rgb, dk = hex(col.dark);
      const body = (255 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0];
      const rim = (255 << 24) | (dk[2] << 16) | (dk[1] << 8) | dk[0];
      const size = U.T.mounted ? pc : ps, list = U.list, enemy = fogOn && U.side !== side;
      for (let k = 0; k < U.n; k++) {
        const i = list[k];
        if (!S.alive[i]) continue;
        const wx = S.ox[i] + (S.x[i] - S.ox[i]) * alpha, wy = S.oy[i] + (S.y[i] - S.oy[i]) * alpha;
        if (enemy && vis[((wy / vcs) | 0) * vnx + ((wx / vcs) | 0)] !== st && !U.engaged) continue;
        const x0 = (wx * s + ox - size / 2) | 0, y0 = (wy * s + oy - size / 2) | 0;
        if (x0 < 0 || y0 < 0 || x0 + size >= W || y0 + size >= H) continue;
        for (let yy = 0; yy < size; yy++) {
          let o = (y0 + yy) * W + x0;
          for (let xx = 0; xx < size; xx++) buf[o++] = size > 2 && (yy === size - 1 || xx === size - 1) ? rim : body;
        }
      }
    }
    this.pctx.putImageData(this.pimg, 0, 0);
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.px, 0, 0, this.cv.width, this.cv.height);
    ctx.restore();
  };

  // up close: little figures, horses, spears and shields
  RP.drawSoldiersVector = function (alpha, shown) {
    const B = this.B, S = B.S, v = this.view, c = this.cam, ctx = this.ctx, s = c.s;
    const ox = v.w / 2 - c.x * c.s, oy = v.h / 2 - c.y * c.s;
    const side = this.side, fogOn = B.fog && side >= 0, vis = fogOn ? B.vis[side] : null, st = fogOn ? B.vstamp[side] : 0;
    const vcs = B.vcs, vnx = B.vnx, detail = s >= 4.2, fine = s >= 8;
    for (const U of B.units) {
      if (!U.onField() || !shown(U)) continue;
      if ((U.maxx + 5) * s + ox < -20 || (U.minx - 5) * s + ox > v.w + 20 || (U.maxy + 5) * s + oy < -20 || (U.miny - 5) * s + oy > v.h + 20) continue;
      const col = this.colors[U.side], sel = this.sel.has(U), T = U.T, list = U.list, enemy = fogOn && U.side !== side;
      const pts = [];
      for (let k = 0; k < U.n; k++) {
        const i = list[k];
        if (!S.alive[i]) continue;
        const wx = S.ox[i] + (S.x[i] - S.ox[i]) * alpha, wy = S.oy[i] + (S.y[i] - S.oy[i]) * alpha;
        if (enemy && vis[((wy / vcs) | 0) * vnx + ((wx / vcs) | 0)] !== st && !U.engaged) continue;
        const sx = wx * s + ox, sy = wy * s + oy;
        if (sx < -10 || sy < -10 || sx > v.w + 10 || sy > v.h + 10) continue;
        pts.push(sx, sy, S.f[i], i);
      }
      if (!pts.length) continue;
      if (T.mounted) {
        // horses first, riders on top
        ctx.beginPath();
        for (let q = 0; q < pts.length; q += 4) {
          const f = pts[q + 2], cf = Math.cos(f), sf = Math.sin(f), L = 1.25 * s, Wd = 0.5 * s;
          ctx.moveTo(pts[q] + cf * L, pts[q + 1] + sf * L);
          ctx.ellipse(pts[q], pts[q + 1], L, Wd, f, 0, TAU);
        }
        ctx.fillStyle = (U.id & 1) ? '#5b4130' : '#6e4e36'; ctx.fill();
        if (detail) { ctx.strokeStyle = 'rgba(20,14,10,0.55)'; ctx.lineWidth = 1; ctx.stroke(); }
      }
      if (detail && (T.wpn === 'spear' || T.wpn === 'pike' || T.wpn === 'lance' || T.wpn === 'polearm')) {
        const L = (T.wpn === 'pike' ? 4.2 : T.wpn === 'lance' ? 2.8 : 2.1) * s;
        ctx.beginPath();
        for (let q = 0; q < pts.length; q += 4) {
          const f = pts[q + 2], cf = Math.cos(f), sf = Math.sin(f);
          const bx = pts[q] - sf * 0.25 * s, by = pts[q + 1] + cf * 0.25 * s;
          ctx.moveTo(bx - cf * 0.4 * s, by - sf * 0.4 * s); ctx.lineTo(bx + cf * L, by + sf * L);
        }
        ctx.strokeStyle = '#d8d2c2'; ctx.lineWidth = Math.max(0.6, s * 0.09); ctx.stroke();
      }
      // bodies
      const rr = (T.mounted ? 0.36 : 0.42) * s;
      ctx.beginPath();
      for (let q = 0; q < pts.length; q += 4) { ctx.moveTo(pts[q] + rr, pts[q + 1]); ctx.arc(pts[q], pts[q + 1], rr, 0, TAU); }
      ctx.fillStyle = sel ? col.lite : col.body; ctx.fill();
      ctx.strokeStyle = sel ? '#fff4d6' : col.dark; ctx.lineWidth = Math.max(0.6, s * 0.08); ctx.stroke();
      if (detail && T.shield >= 3 && !T.mounted) {
        // shields on the left arm, facing out
        ctx.beginPath();
        for (let q = 0; q < pts.length; q += 4) {
          const f = pts[q + 2];
          ctx.moveTo(pts[q] + Math.cos(f - 0.9) * rr * 1.25, pts[q + 1] + Math.sin(f - 0.9) * rr * 1.25);
          ctx.arc(pts[q], pts[q + 1], rr * 1.25, f - 0.9, f + 0.15);
        }
        ctx.strokeStyle = col.alt; ctx.lineWidth = Math.max(1, s * 0.16); ctx.stroke();
      }
      if (fine) {
        ctx.beginPath();
        for (let q = 0; q < pts.length; q += 4) { ctx.moveTo(pts[q] + rr * 0.42, pts[q + 1]); ctx.arc(pts[q], pts[q + 1], rr * 0.42, 0, TAU); }
        ctx.fillStyle = '#d9b48c'; ctx.fill();
      }
      if (U.isGen && B.sides[U.side].general === U && !B.sides[U.side].genDead && S.alive[U.genMan]) {
        const i = U.genMan, wx = S.ox[i] + (S.x[i] - S.ox[i]) * alpha, wy = S.oy[i] + (S.y[i] - S.oy[i]) * alpha;
        ctx.beginPath(); ctx.arc(wx * s + ox, wy * s + oy, rr * 1.15, 0, TAU);
        ctx.fillStyle = '#f2c94e'; ctx.fill(); ctx.strokeStyle = '#2a1e08'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
  };

  RP.drawMissiles = function (alpha) {
    const B = this.B, P = B.P, ctx = this.ctx, c = this.cam, v = this.view;
    if (!P.n || c.s < 0.5) return;
    const ox = v.w / 2 - c.x * c.s, oy = v.h / 2 - c.y * c.s, s = c.s, dt = TM.DT;
    ctx.beginPath();
    for (let p = 0; p < P.n; p++) {
      const T = P.T[p], tt = clamp((P.t[p] + alpha * dt) / T, 0, 1);
      const x0 = P.x0[p], y0 = P.y0[p], x1 = P.x1[p], y1 = P.y1[p];
      const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1;
      const kind = P.kind[p], apex = L * (kind === 1 ? 0.06 : kind === 2 ? 0.14 : 0.22);
      const z = 4 * apex * tt * (1 - tt);
      const wx = x0 + dx * tt, wy = y0 + dy * tt - z * 0.35;
      const sx = wx * s + ox, sy = wy * s + oy;
      if (sx < -5 || sy < -5 || sx > v.w + 5 || sy > v.h + 5) continue;
      const len = Math.max(2, (kind === 2 ? 1.8 : 1.1) * s), ux = dx / L, uy = (dy - (apex * 4 * (1 - 2 * tt)) * 0.35) / L;
      const ul = Math.hypot(ux, uy) || 1;
      ctx.moveTo(sx - (ux / ul) * len, sy - (uy / ul) * len); ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = 'rgba(32,24,16,0.85)'; ctx.lineWidth = Math.max(0.8, s * 0.07); ctx.stroke();
  };

  // orders of the selected units: where they march to, whom they attack; and the formation being dragged out
  RP.drawOrders = function (ctx, ui) {
    const B = this.B;
    for (const U of this.sel) {
      if (!U.onField() || (this.side >= 0 && U.side !== this.side)) continue;
      const o = U.order;
      if (!o) continue;
      this.drawQueue(ctx, U);
      const [ax, ay] = this.toScreen(U.cx, U.cy);
      if (o.kind === 'move') {
        const [bx, by] = this.toScreen(o.x, o.y);
        ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(244,210,128,0.75)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(ax, ay);
        if (U.path) for (let k = U.pi; k < U.path.length; k++) { const p = this.toScreen(U.path[k][0], U.path[k][1]); ctx.lineTo(p[0], p[1]); }
        else ctx.lineTo(bx, by);
        ctx.stroke(); ctx.setLineDash([]);
        const w = o.files ? o.files * U.spacing()[0] : U.colFiles ? U.files * U.spacing()[0] : U.width;
        const d = Math.ceil(U.n / Math.max(1, o.files || U.files)) * U.spacing()[1];
        this.footprint(o.x, o.y, o.face != null ? o.face : U.face, w, d);
        ctx.strokeStyle = 'rgba(244,210,128,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
      } else if (o.kind === 'attack' && o.target.onField()) {
        const V = o.target, seen = B.sees(U.side, V), g = V.ghost[U.side];
        const tx = seen ? V.cx : g ? g.x : V.cx, ty = seen ? V.cy : g ? g.y : V.cy;
        const [bx, by] = this.toScreen(tx, ty);
        ctx.strokeStyle = 'rgba(232,96,70,0.85)'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        const ang = Math.atan2(by - ay, bx - ax);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - Math.cos(ang - 0.4) * 10, by - Math.sin(ang - 0.4) * 10); ctx.lineTo(bx - Math.cos(ang + 0.4) * 10, by - Math.sin(ang + 0.4) * 10); ctx.closePath();
        ctx.fillStyle = 'rgba(232,96,70,0.9)'; ctx.fill();
      }
    }
    const pv = this.preview;
    if (pv) {
      for (const p of pv) {
        this.footprint(p.x, p.y, p.face, p.w, p.d);
        ctx.fillStyle = 'rgba(244,210,128,0.16)'; ctx.fill();
        ctx.strokeStyle = 'rgba(244,210,128,0.95)'; ctx.lineWidth = 1.4; ctx.stroke();
        const fx = Math.cos(p.face), fy = Math.sin(p.face);
        const [hx, hy] = this.toScreen(p.x + fx * (p.d / 2 + 2), p.y + fy * (p.d / 2 + 2));
        ctx.beginPath(); ctx.moveTo(hx + fx * 7, hy + fy * 7); ctx.lineTo(hx - fy * 5, hy + fx * 5); ctx.lineTo(hx + fy * 5, hy - fx * 5); ctx.closePath();
        ctx.fillStyle = 'rgba(244,210,128,0.95)'; ctx.fill();
      }
    }
  };

  // orders waiting their turn: a dashed chain from where the present order ends, each stop numbered
  RP.drawQueue = function (ctx, U) {
    if (!U.queue.length) return;
    const B = this.B, o = U.order;
    let px = U.cx, py = U.cy, face = U.face;
    if (o && o.kind === 'move') { px = o.x; py = o.y; if (o.face != null) face = o.face; }
    else if (o && o.kind === 'attack') { const V = o.target, g = V.ghost[U.side], seen = B.sees(U.side, V); px = seen || !g ? V.cx : g.x; py = seen || !g ? V.cy : g.y; }
    const badge = (x, y, n, col) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 8, 0, TAU); ctx.fill();
      ctx.fillStyle = '#21180c'; ctx.font = '800 10px "Alegreya Sans", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(n), x, y + 0.5); ctx.textBaseline = 'alphabetic';
    };
    const [sx0, sy0] = this.toScreen(px, py);
    badge(sx0, sy0, 1, o && o.kind === 'attack' ? '#e8786a' : '#f4d27f');
    U.queue.forEach((q, i) => {
      const [a, b] = this.toScreen(px, py);
      let tx, ty, col;
      if (q.kind === 'move') { tx = q.x; ty = q.y; col = 'rgba(244,210,128,0.85)'; }
      else { const V = q.target; if (!V.onField()) return; const g = V.ghost[U.side], seen = B.sees(U.side, V); tx = seen || !g ? V.cx : g.x; ty = seen || !g ? V.cy : g.y; col = 'rgba(232,110,90,0.9)'; }
      const [c, d] = this.toScreen(tx, ty);
      ctx.setLineDash([4, 5]); ctx.strokeStyle = col; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); ctx.setLineDash([]);
      if (q.kind === 'move') {
        const f = q.face != null ? q.face : Math.hypot(tx - px, ty - py) > 10 ? Math.atan2(ty - py, tx - px) : face;
        const files = q.files || U.files, sp = U.spacing();
        this.footprint(tx, ty, f, files * sp[0], Math.ceil(U.n / files) * sp[1]);
        ctx.strokeStyle = 'rgba(244,210,128,0.55)'; ctx.lineWidth = 1; ctx.stroke();
        face = f;
      }
      badge(c, d, i + 2, q.kind === 'move' ? '#f4d27f' : '#e8786a');
      px = tx; py = ty;
    });
  };

  // a flag over each unit we can see: its colours, what it is, how many are left and how it stands
  RP.drawBanners = function (ctx, shown, ui) {
    const B = this.B, s = this.cam.s, t = performance.now() / 1000;
    const k = clamp(0.62 + s * 0.12, 0.62, 1), bw = 26 * k, bh = 18 * k;
    const groups = (ui && ui.groupOf) || null;
    const hits = (this.bannerHits = []);
    for (const U of B.units) {
      if (!U.onField() || !shown(U)) continue;
      const [x, yc] = this.toScreen(U.cx, U.cy);
      if (x < -40 || x > this.view.w + 40 || yc < -60 || yc > this.view.h + 60) continue;
      const half = Math.max(U.maxy - U.miny, 2) * s * 0.5;
      const y = yc - Math.max(10, half) - bh - 6 * k;
      const col = this.colors[U.side], sel = this.sel.has(U), mine = U.side === this.side || this.side < 0;
      hits.push([U, x - bw / 2 - 2, y - 2, x + bw / 2 + 2, y + bh + 6 * k]);
      // pole
      ctx.strokeStyle = 'rgba(25,20,14,0.75)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x - bw / 2 + 0.5, y); ctx.lineTo(x - bw / 2 + 0.5, y + bh + 6 * k); ctx.stroke();
      // flag
      const rout = U.state === 'rout';
      ctx.fillStyle = rout ? '#f1ece0' : col.body;
      ctx.fillRect(x - bw / 2, y, bw, bh);
      let rim = 'rgba(15,12,8,0.85)';
      if (U.state === 'waver') rim = (t * 3) % 1 < 0.5 ? '#efb23f' : 'rgba(15,12,8,0.85)';
      if (rout) rim = '#df6248';
      if (sel) rim = '#f4d27f';
      ctx.strokeStyle = rim; ctx.lineWidth = sel || U.state !== 'ok' ? 2 : 1;
      ctx.strokeRect(x - bw / 2, y, bw, bh);
      if (rout) {
        ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 6 * k, y + 4 * k); ctx.lineTo(x + 6 * k, y + bh - 4 * k); ctx.moveTo(x + 6 * k, y + 4 * k); ctx.lineTo(x - 6 * k, y + bh - 4 * k); ctx.stroke();
      } else drawIcon(ctx, U.T.icon, x, y + bh / 2, 14 * k, col.alt);
      // men left
      const fr = U.n / U.men0;
      ctx.fillStyle = 'rgba(15,12,8,0.8)'; ctx.fillRect(x - bw / 2, y + bh + 1, bw, 3.5 * k);
      ctx.fillStyle = mine ? (fr > 0.5 ? '#8fbd62' : fr > 0.25 ? '#efb23f' : '#df6248') : '#d8cdb0';
      ctx.fillRect(x - bw / 2, y + bh + 1, bw * fr, 3.5 * k);
      if (mine && U.T.mis && U.shots0) {
        ctx.fillStyle = '#7fb3d5'; ctx.fillRect(x - bw / 2, y + bh + 1 + 3.5 * k, bw * (U.shots / U.shots0), 2 * k);
      }
      // control group number
      const g = groups ? groups(U) : null;
      if (g != null && mine) {
        ctx.fillStyle = '#d7a646'; ctx.beginPath(); ctx.arc(x + bw / 2, y, 6.5 * k, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2a1e08'; ctx.font = `800 ${Math.round(9 * k + 1)}px "Alegreya Sans", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(g), x + bw / 2, y + 0.5);
        ctx.textBaseline = 'alphabetic';
      }
      if (U.isGen && !B.sides[U.side].genDead) {
        ctx.fillStyle = '#f2c94e'; ctx.beginPath(); ctx.moveTo(x - bw / 2, y - 1); ctx.lineTo(x - bw / 2 + 5 * k, y - 6 * k); ctx.lineTo(x - bw / 2 + 10 * k, y - 1); ctx.fill();
      }
    }
  };

  // a small picture of a field for the setup screen: one pixel a cell, with light on the slopes
  TM.paintPreview = function (F, cv, noZones) {
    const nx = F.nx, ny = F.ny, ctx = cv.getContext('2d');
    cv.width = nx; cv.height = ny;
    const img = ctx.createImageData(nx, ny), d = img.data, h = F.h;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = y * nx + x, c = KC[F.k[i]];
      const hx = h[y * nx + Math.min(nx - 1, x + 1)] - h[y * nx + Math.max(0, x - 1)], hy = h[Math.min(ny - 1, y + 1) * nx + x] - h[Math.max(0, y - 1) * nx + x];
      const m = clamp(1 + (-hx - hy) * 0.6 / F.cs * 1.8, 0.6, 1.35) * (1 + clamp((h[i] - F.hmean) * 0.004, -0.08, 0.12));
      d[i * 4] = clamp(c[0] * m, 0, 255); d[i * 4 + 1] = clamp(c[1] * m, 0, 255); d[i * 4 + 2] = clamp(c[2] * m, 0, 255); d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    if (noZones) return;
    // the two deployment grounds
    ctx.lineWidth = 1;
    F.zones.forEach((z, k) => {
      ctx.strokeStyle = k === 0 ? 'rgba(244,210,128,0.95)' : 'rgba(240,120,95,0.95)';
      ctx.strokeRect((z.x0 / F.W) * nx + 0.5, (z.y0 / F.W) * ny + 0.5, ((z.x1 - z.x0) / F.W) * nx - 1, ((z.y1 - z.y0) / F.W) * ny - 1);
    });
  };

  // ---------------------------------------------------------------- minimap
  // a clean map, one pixel a terrain cell (a shrunken copy of the painted field would only be speckle)
  RP.paintMiniBase = function () {
    const m = this.mini, w = m.width, h = m.height;
    const cells = document.createElement('canvas');
    TM.paintPreview(this.B.F, cells, true);
    const base = (this.miniBase = document.createElement('canvas'));
    base.width = w; base.height = h;
    const c = base.getContext('2d');
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(cells, 0, 0, w, h);
  };
  RP.drawMini = function () {
    if (!this.mini || !this.B) return;
    const B = this.B, c = this.mctx, w = this.mini.width, k = w / B.W;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.miniBase, 0, 0);
    if (B.fog && this.side >= 0) {
      c.globalAlpha = 0.75; c.imageSmoothingEnabled = true;
      c.drawImage(this.fogCv, 0, 0, B.vnx, B.vny, 0, 0, B.vnx * B.vcs * k, B.vny * B.vcs * k);
      c.globalAlpha = 1;
    }
    if (B.phase === 'deploy' && this.side >= 0) {
      const z = B.F.zones[this.side];
      c.setLineDash([4, 3]); c.strokeStyle = 'rgba(244,210,128,0.95)'; c.lineWidth = 1.5;
      c.strokeRect(z.x0 * k, z.y0 * k, (z.x1 - z.x0) * k, (z.y1 - z.y0) * k); c.setLineDash([]);
    }
    const rect = (x, y, face, ww, dd) => {
      c.save(); c.translate(x * k, y * k); c.rotate(face + Math.PI / 2);
      const a = Math.max(4, ww * k), b = Math.max(3, dd * k);
      c.fillRect(-a / 2, -b / 2, a, b); c.strokeRect(-a / 2, -b / 2, a, b);
      c.restore();
    };
    c.lineWidth = 1;
    for (const U of B.units) {
      if (!U.onField()) continue;
      const seen = this.side < 0 || B.sees(this.side, U), col = this.colors[U.side];
      if (!seen) {
        const g = U.ghost[this.side];
        if (g && B.t - g.t < 90) { c.fillStyle = 'rgba(0,0,0,0)'; c.strokeStyle = rgba(col.body, 0.75); c.setLineDash([2, 2]); rect(g.x, g.y, g.face, g.w, g.d); c.setLineDash([]); }
        continue;
      }
      c.fillStyle = U.state === 'rout' ? '#f1ece0' : col.body;
      c.strokeStyle = this.sel.has(U) ? '#fff4d6' : 'rgba(10,8,6,0.85)';
      c.lineWidth = this.sel.has(U) ? 2 : 1;
      rect(U.cx, U.cy, U.face, U.width, U.depth);
    }
    // where the camera looks
    const [a, b] = this.toWorld(0, 0), [cc, d] = this.toWorld(this.view.w, this.view.h);
    c.lineWidth = 3; c.strokeStyle = 'rgba(10,8,6,0.7)'; c.strokeRect(a * k, b * k, (cc - a) * k, (d - b) * k);
    c.lineWidth = 1.5; c.strokeStyle = 'rgba(250,240,215,0.95)'; c.strokeRect(a * k, b * k, (cc - a) * k, (d - b) * k);
  };
})(typeof window !== 'undefined' ? window : this);
