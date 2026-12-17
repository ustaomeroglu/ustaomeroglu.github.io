/* Tümen — the battle: soldiers, units, orders, melee, missiles, morale, fatigue and sight.
   Every soldier is simulated. A unit is a block of formation slots round an anchor: its men walk to their slots, and
   near the enemy they pick a foe, close in and strike. Blows and arrows are rolled on Medieval II's stats, where each
   point of attack over defence makes a kill a fixed share more likely. Plain JS with no DOM access. */
(function (root) {
  'use strict';
  const TM = root.TM;
  const K = TM.K, KT = TM.KT, PASS = KT.PASS;
  const DT = 0.05, TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; return d; };
  TM.DT = DT;
  TM.angDiff = angDiff;

  // ---------------------------------------------------------------- balance
  const R = (TM.RULES = {
    // chance a blow kills: base x step^(attack - defence), held between pMin and pMax
    meleeBase: 0.06, meleeStep: 1.13, missileBase: 0.22, missileStep: 1.13, pMin: 0.004, pMax: 0.9,
    blow: 2.6,                   // seconds between a man's blows (the base game waits at least 2.5)
    chargeTime: 5,               // seconds a charge bonus lasts after contact, fading
    chargeFrac: 0.55,            // share of running speed that counts as a charge
    moraleBase: 45, moralePer: 3.5, waver: 35, steady: 39, rout: 22, rally: 42,
    lossWeight: 60,              // morale lost when a unit loses all its men (scaled by the share lost)
    recentWeight: 70,            // extra, passing shock for losses taken in the last few seconds
    genRange: 230, genBonus: 10,
    reload: { arrow: 6.5, bolt: 11, jav: 6 },
    flight: { arrow: 50, bolt: 80, jav: 26 },
  });
  // fatigue: Fresh, Winded, Tired, Very tired, Exhausted
  const FAT_NAME = ['Fresh', 'Winded', 'Tired', 'Very tired', 'Exhausted'];
  const FAT_ATT = [0, -1, -2, -3, -4], FAT_DEF = [0, 0, -1, -2, -3], FAT_SPD = [1, 0.96, 0.9, 0.82, 0.7], FAT_MOR = [0, 2, 5, 8, 12];
  TM.FAT_NAME = FAT_NAME;

  // per-type numbers the simulation needs, derived once
  const REACH = { sword: 1.3, axe: 1.35, mace: 1.3, club: 1.25, knife: 1.15, '2h': 1.6, polearm: 2.0, spear: 1.9, pike: 3.6, lance: 2.3 };
  function derive(T) {
    if (T._d) return T._d;
    const d = {};
    if (T.mounted) {
      const m = T.mount;
      d.walk = m === 'light' ? 3.8 : m === 'heavy' ? 3.2 : m === 'camel' ? 3.4 : 3.5;
      d.run = m === 'light' ? 11.5 : m === 'heavy' ? 9.4 : m === 'camel' ? 9.6 : 10.4;
      d.sx = 1.7; d.sy = 3.0; d.rad = 0.66; d.eye = 2.6;
      d.sight = m === 'light' ? 560 : 500;
      d.mass = m === 'heavy' ? 2 : m === 'light' ? 1.25 : m === 'camel' ? 1 : 1.75; // descr_mount masses
      d.reach = T.wpn === 'lance' || T.wpn === 'spear' ? 2.3 : 1.7;
    } else {
      d.walk = 2.0; d.run = 4.7 - Math.max(0, T.arm - 5) * 0.1 + (T.mis ? 0.2 : 0);
      d.sx = 0.95; d.sy = 1.15; d.rad = 0.38; d.eye = 1.7;
      d.sight = T.mis ? 440 : 400;
      d.mass = 1 + T.arm * 0.04;
      d.reach = REACH[T.wpn] || 1.3;
    }
    d.blow = R.blow * (T.wpn === '2h' ? 1.25 : T.wpn === 'pike' ? 1.1 : T.wpn === 'knife' ? 0.8 : 1);
    d.load = 0.65 + T.arm / 14 + (T.wpn === '2h' ? 0.1 : 0);
    const disc = T.disc || 'normal';
    d.m0 = R.moraleBase + R.moralePer * T.morale + ({ low: -5, normal: 0, disciplined: 5, impetuous: 2 }[disc] || 0);
    d.lossMul = { low: 1.3, normal: 1, disciplined: 0.8, impetuous: 0.95 }[disc] || 1;
    d.braces = T.spear > 0 || T.wpn === 'pike';
    d.reload = T.mis ? R.reload[T.mis.kind] || 6.5 : 0;
    d.forms = ['line'].concat(['shieldwall', 'schiltrom', 'phalanx', 'wedge'].filter((m) => TM.canForm(T, m)));
    T._d = d;
    return d;
  }
  // the special formations a unit may take. Wider than the base game on purpose: any shielded foot can lock shields.
  TM.canForm = function (T, mode) {
    const has = (T.forms || []).indexOf(mode) >= 0;
    if (mode === 'line') return true;
    if (mode === 'shieldwall') return has || (!T.mounted && !T.mis && T.shield >= 2 && T.wpn !== 'pike');
    if (mode === 'schiltrom') return has || (!T.mounted && T.spear > 0 && T.wpn !== 'pike');
    if (mode === 'phalanx') return has || (!T.mounted && T.wpn === 'pike');
    if (mode === 'wedge') return has || (T.mounted && !T.mis && T.mount !== 'light');
    return false;
  };
  TM.derive = derive;
  function defaultFiles(T, n) {
    let ranks;
    if (T.mounted) ranks = clamp(Math.round(Math.sqrt(n) * 0.35), 2, 8);
    else if (T.wpn === 'pike') ranks = clamp(Math.round(Math.sqrt(n) * 0.55), 4, 16);
    else if (T.mis) ranks = clamp(Math.round(Math.sqrt(n) * 0.3), 2, 8);
    else ranks = clamp(Math.round(Math.sqrt(n) * 0.4), 3, 12);
    return Math.max(1, Math.ceil(n / ranks));
  }
  TM.defaultFiles = defaultFiles;

  // ---------------------------------------------------------------- units
  function Unit(id, side, T, men, base) {
    const d = derive(T);
    this.id = id; this.side = side; this.T = T; this.d = d;
    this.men0 = men; this.n = men;
    this.list = new Int32Array(men);
    for (let k = 0; k < men; k++) this.list[k] = base + k;
    this.isGen = T.cls === 'gen';
    this.ax = 0; this.ay = 0; this.face = 0; this.cosF = 1; this.sinF = 0;
    this.mode = 'line'; this.loose = !!T.mis && !T.mounted;
    this.files = defaultFiles(T, men); this.colFiles = 0;
    this.sl = new Float32Array(men * 2); this.sa = null; this.rows = [men];
    this.width = 0; this.depth = 0;
    this.order = null; this.path = null; this.pi = 0; this.queue = []; // orders waiting their turn
    this.run = false; this.fire = true; this.skirm = !!(T.mis && T.mounted); this.guard = false; this.speedCap = Infinity;
    this.missT = null; this.canFire = false; this.range = 0;
    this.lastContact = -99; this.foe = null; this.engaged = false; this.wasEngaged = false; this.near = false; this.nearFoes = [];
    this.chargeT = 0; this.vx = 0; this.vy = 0; this.spd = 0; this.moving = false; this.runNow = false; this.lag = 0; this.vmax = d.walk;
    this.morale = d.m0; this.eff = d.m0; this.state = 'ok'; this.routs = 0; this.routStart = 0; this.shattered = false; this.safeT = 0;
    this.lostTick = 0; this.recent = 0; this.hitsFlank = 0; this.hitsRear = 0; this.calm = 99; this.shockFrom = -1; this.shockT = -99;
    this.fleeX = 0; this.fleeY = side === 0 ? 1 : -1;
    this.energy = 1; this.fat = 0;
    this.kills = 0; this.lost = 0; this.fled = 0;
    this.shots = T.mis ? T.mis.ammo * men : 0; this.shots0 = this.shots;
    this.revealT = -99;
    this.vis = [true, true]; this.ghost = [null, null]; this.spotted = [false, false];
    this.cx = 0; this.cy = 0; this.minx = 0; this.miny = 0; this.maxx = 0; this.maxy = 0;
    this.attMod = 0; this.defMod = 0;
    this.reformAt = 0; this.dirty = false; this.pursueUntil = 0; this.repathT = 0;
    // the trail the anchor has walked, for men cut off behind a river to follow over the bridge
    this.crumbs = new Float32Array(CRUMBS * 2); this.crumbN = 0;
  }
  const CRUMBS = 96;
  TM.Unit = Unit;
  const UP = Unit.prototype;
  UP.onField = function () { return this.n > 0 && this.state !== 'fled' && this.state !== 'dead'; };
  UP.fighting = function () { return this.n > 0 && this.state !== 'rout' && this.state !== 'fled' && this.state !== 'dead'; };
  UP.setFace = function (a) {
    a = ((a % TAU) + TAU) % TAU;
    this.face = a; this.cosF = Math.cos(a); this.sinF = Math.sin(a);
  };
  UP.spacing = function () {
    const d = this.d, m = this.mode;
    if (m === 'shieldwall') return [0.78, 1.0];
    if (m === 'phalanx') return [0.85, 1.0];
    if (m === 'wedge') return [2.0, 2.9];
    if (this.loose) return [d.sx * 1.75, d.sy * 1.4];
    return [d.sx, d.sy];
  };
  // slot positions in the unit's own frame: x to its right, y forward; slots run front to back, left to right
  UP.layout = function () {
    const n = Math.max(1, this.n), sl = this.sl, sp = this.spacing(), sx = sp[0], sy = sp[1];
    this.rows = [];
    if (this.mode === 'schiltrom') {
      if (!this.sa) this.sa = new Float32Array(this.men0);
      const ring = 1.1, along = 0.9;
      let r = Math.sqrt((n * along * ring) / Math.PI) + 0.5, left = n, k = 0;
      const outer = r;
      while (left > 0) {
        const cap = r < 0.6 ? left : Math.max(1, Math.floor((TAU * r) / along));
        const c = Math.min(cap, left);
        for (let j = 0; j < c; j++) {
          const a = (j / c) * TAU;
          sl[2 * k] = Math.cos(a) * r; sl[2 * k + 1] = Math.sin(a) * r; this.sa[k] = Math.PI / 2 - a; k++;
        }
        this.rows.push(c); left -= c; r = Math.max(0.3, r - ring);
      }
      this.width = this.depth = outer * 2 + 1;
    } else if (this.mode === 'wedge') {
      const rows = [];
      let left = n, row = 0;
      while (left > 0) { const c = Math.min(2 * row + 1, left); rows.push(c); left -= c; row++; }
      const nr = rows.length;
      let k = 0;
      rows.forEach((c, r) => { for (let j = 0; j < c; j++) { sl[2 * k] = (j - (c - 1) / 2) * sx; sl[2 * k + 1] = ((nr - 1) / 2 - r) * sy; k++; } });
      this.rows = rows; this.width = (2 * nr - 1) * sx; this.depth = nr * sy;
    } else {
      const files = clamp(this.colFiles || this.files, 1, n), ranks = Math.ceil(n / files);
      let k = 0;
      for (let r = 0; r < ranks; r++) {
        const c = Math.min(files, n - r * files);
        for (let j = 0; j < c; j++) { sl[2 * k] = (j - (c - 1) / 2) * sx; sl[2 * k + 1] = ((ranks - 1) / 2 - r) * sy; k++; }
        this.rows.push(c);
      }
      this.width = files * sx; this.depth = ranks * sy;
    }
  };
  UP.compact = function (B) {
    if (!this.dirty) return;
    const al = B.S.alive, list = this.list;
    let w = 0;
    for (let k = 0; k < this.n; k++) { const i = list[k]; if (al[i]) list[w++] = i; }
    this.n = w; this.dirty = false;
  };
  // give every man the nearest slot in the new shape: front men to the front rank, left men to the left
  UP.reform = function (B) {
    this.compact(B);
    if (this.n === 0) return;
    this.layout();
    const n = this.n, S = B.S, list = this.list, cf = this.cosF, sf = this.sinF, ax = this.ax, ay = this.ay;
    const k1 = new Float32Array(n), k2 = new Float32Array(n), idx = new Array(n);
    const ring = this.mode === 'schiltrom';
    for (let k = 0; k < n; k++) {
      const i = list[k], dx = S.x[i] - ax, dy = S.y[i] - ay;
      const lx = -dx * sf + dy * cf, ly = dx * cf + dy * sf;
      if (ring) { k1[k] = -(lx * lx + ly * ly); let a = Math.atan2(ly, lx); if (a < 0) a += TAU; k2[k] = a; }
      else { k1[k] = -ly; k2[k] = lx; }
      idx[k] = k;
    }
    idx.sort((a, b) => k1[a] - k1[b]);
    let s = 0;
    for (const c of this.rows) {
      const chunk = idx.slice(s, s + c).sort((a, b) => k2[a] - k2[b]);
      for (let j = 0; j < c; j++) S.slot[list[chunk[j]]] = s + j;
      s += c;
    }
  };
  UP.box = function (B) {
    const S = B.S;
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9, sx = 0, sy = 0, c = 0;
    for (let k = 0; k < this.n; k++) {
      const i = this.list[k]; if (!S.alive[i]) continue;
      const x = S.x[i], y = S.y[i];
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      sx += x; sy += y; c++;
    }
    if (c) { this.minx = minx; this.miny = miny; this.maxx = maxx; this.maxy = maxy; this.cx = sx / c; this.cy = sy / c; }
  };
  // the world position of slot s
  UP.slotXY = function (s) {
    const lx = this.sl[2 * s], ly = this.sl[2 * s + 1];
    return [this.ax - this.sinF * lx + this.cosF * ly, this.ay + this.cosF * lx + this.sinF * ly];
  };
  UP.fatName = function () { return FAT_NAME[this.fat]; };
  UP.hasAmmo = function () { return !!this.T.mis && this.shots > 0; };

  // ---------------------------------------------------------------- the battle
  const GCS = 3.2;

  // cfg: { field, fog: 0 off | 1 line of sight | 2 unexplored hidden, sides: [{ fac, color, name, ai, army: [{ type, men }] }] }
  function Battle(cfg) {
    const F = (this.F = cfg.field);
    this.W = F.W; this.H = F.H;
    this.t = 0; this.ticks = 0; this.phase = 'deploy'; this.result = null;
    this.fog = cfg.fog == null ? 1 : cfg.fog;
    this.sides = cfg.sides.map((s, i) => ({ i, fac: s.fac, color: s.color, alt: s.alt, name: s.name, ai: !!s.ai, men0: 0, dead: 0, fled: 0, broken: false, general: null, genDead: false }));
    let cap = 0;
    cfg.sides.forEach((s) => s.army.forEach((a) => { cap += a.men; }));
    this.cap = cap;
    const f32 = () => new Float32Array(cap), i32 = () => new Int32Array(cap), u8 = () => new Uint8Array(cap);
    this.S = { x: f32(), y: f32(), ox: f32(), oy: f32(), f: f32(), u: i32(), slot: i32(), hp: u8(), alive: u8(), side: u8(), tgt: i32(), fol: i32(), cd: f32(), mcd: f32(), flg: u8(), kx: f32(), ky: f32(), rad: f32() };
    this.units = [];
    let base = 0;
    cfg.sides.forEach((s, si) => s.army.forEach((a) => {
      const U = new Unit(this.units.length, si, a.type, a.men, base);
      for (let k = 0; k < a.men; k++) {
        const i = base + k;
        this.S.u[i] = U.id; this.S.hp[i] = a.type.hp || 1; this.S.alive[i] = 1; this.S.side[i] = si; this.S.tgt[i] = -1; this.S.fol[i] = -1;
        this.S.rad[i] = U.d.rad; this.S.slot[i] = k; this.S.cd[i] = Math.random() * U.d.blow;
      }
      if (U.isGen && !this.sides[si].general) {
        this.sides[si].general = U; U.genMan = base; this.S.hp[base] += 2; this.S.flg[base] |= 4;
      }
      base += a.men;
      this.units.push(U);
      this.sides[si].men0 += a.men;
    }));
    this.nS = base;
    // a hashed grid of soldiers, rebuilt every tick; the table grows with the battle
    let hs = 4096;
    while (hs < cap && hs < (1 << 18)) hs *= 2;
    this.hsize = hs; this.hmask = hs - 1;
    this.gStart = new Int32Array(hs + 1); this.gCur = new Int32Array(hs); this.gItems = new Int32Array(cap); this.gCell = new Int32Array(cap);
    this.P = null; this.growProj(4096);
    this.events = []; this.corpses = []; this.blows = 0; this.kills = 0; this.volleys = 0;
    this.initVision();
  }
  TM.Battle = Battle;
  const BP = Battle.prototype;

  BP.ev = function (side, text, kind, at) { this.events.push({ t: this.t, side, text, kind: kind || 'info', at: at || null }); };
  BP.sees = function (side, V) { return V.side === side || this.fog === 0 || V.vis[side]; };
  BP.foes = function (side) { return this.units.filter((V) => V.side !== side && V.onField()); };

  // ---------------------------------------------------------------- placing and orders
  BP.place = function (U, x, y, face, files) {
    const F = this.F;
    const p = F.nearestOpen(x, y);
    U.ax = p[0]; U.ay = p[1]; U.setFace(face);
    if (files) U.files = clamp(files | 0, 1, U.n);
    U.colFiles = 0;
    U.layout();
    const S = this.S;
    for (let k = 0; k < U.n; k++) {
      const i = U.list[k];
      S.slot[i] = k;
      let [sx, sy] = U.slotXY(k);
      if (!F.passAt(sx, sy)) { sx = U.ax; sy = U.ay; }
      S.x[i] = S.ox[i] = sx; S.y[i] = S.oy[i] = sy; S.f[i] = U.face;
    }
    U.order = null; U.path = null; U.moving = false;
    U.box(this);
  };
  BP.setMode = function (U, mode) {
    if (!U.fighting() || U.mode === mode || U.d.forms.indexOf(mode) < 0) return;
    U.mode = mode;
    if (mode === 'schiltrom') { U.order = null; U.path = null; }
    if (mode === 'phalanx' || mode === 'shieldwall') U.loose = false;
    U.colFiles = 0;
    if (this.phase === 'deploy') this.place(U, U.ax, U.ay, U.face); else U.reform(this);
  };
  BP.setLoose = function (U, on) {
    if (!U.fighting() || U.loose === on) return;
    U.loose = on;
    if (on && (U.mode === 'shieldwall' || U.mode === 'phalanx' || U.mode === 'schiltrom')) U.mode = 'line';
    if (this.phase === 'deploy') this.place(U, U.ax, U.ay, U.face); else U.reform(this);
  };
  // move to (x, y), ending with facing `face` and `files` wide (either may be null to keep them)
  // opt.queue: carry it out after the orders already given; any other order from the player clears the queue
  BP.orderMove = function (U, x, y, face, files, run, opt) {
    if (!U.fighting()) return false;
    opt = opt || {};
    if (this.phase === 'deploy') {
      const p = this.F.clampToZone(U.side, x, y, 2);
      this.place(U, p[0], p[1], face == null ? U.face : face, files || U.files);
      return true;
    }
    if (opt.queue && (U.order || U.queue.length)) {
      U.queue.push({ kind: 'move', x, y, face: face == null ? null : face, files: files || null, run: !!run, opt: Object.assign({}, opt, { queue: false }) });
      return true;
    }
    if (!opt.auto && !opt.fromQueue) U.queue.length = 0;
    if (U.mode === 'schiltrom') { U.mode = 'line'; U.reform(this); }
    let path = null;
    if (opt.via && opt.via.length) {
      path = [];
      let px = U.ax, py = U.ay;
      for (const w of opt.via.concat([[x, y]])) { const seg = this.F.findPath(px, py, w[0], w[1], U.T.mounted); if (!seg) return false; path = path.concat(seg); px = w[0]; py = w[1]; }
    } else path = this.F.findPath(U.ax, U.ay, x, y, U.T.mounted);
    if (!path) return false;
    const last = path[path.length - 1];
    U.order = { kind: 'move', x: last[0], y: last[1], face: face == null ? null : face, files: files || null, run: !!run, keep: !!opt.keep, auto: !!opt.auto };
    U.path = path; U.pi = 0;
    U.speedCap = opt.cap || Infinity;
    if (!U.T.mounted) U.missT = null;
    return true;
  };
  BP.orderAttack = function (U, V, run, melee, opt) {
    if (!U.fighting() || !V.onField() || V.side === U.side || this.phase === 'deploy') return false;
    if (opt && opt.queue && (U.order || U.queue.length)) {
      U.queue.push({ kind: 'attack', target: V, run: !!run, melee: !!melee, opt: Object.assign({}, opt, { queue: false }) });
      return true;
    }
    if (!(opt && (opt.auto || opt.fromQueue))) U.queue.length = 0;
    if (U.mode === 'schiltrom') { U.mode = 'line'; U.reform(this); }
    const keep = U.order && U.order.kind === 'attack' && U.order.target === V;
    U.order = { kind: 'attack', target: V, run: !!run, melee: !!melee || !U.hasAmmo(), auto: !!(opt && opt.auto) };
    U.path = null; U.speedCap = (opt && opt.cap) || Infinity;
    if (U.colFiles) { U.colFiles = 0; U.reform(this); }
    if (U.T.mis && !U.order.melee) U.missT = V;
    if (!keep && U.order.auto && V.state === 'rout') U.pursueUntil = this.t + 30;
    return true;
  };
  BP.orderHalt = function (U) {
    if (!U.fighting()) return;
    U.order = null; U.path = null; U.queue.length = 0;
    if (U.moving) { U.ax = U.ax * 0.3 + U.cx * 0.7; U.ay = U.ay * 0.3 + U.cy * 0.7; }
    if (U.colFiles) U.colFiles = 0;
    U.reform(this);
  };
  // the next waiting order, skipping any that can no longer be carried out
  BP.nextOrder = function (U) {
    while (U.queue.length) {
      const q = U.queue.shift(), opt = Object.assign({}, q.opt, { fromQueue: true });
      if (q.kind === 'move' && this.orderMove(U, q.x, q.y, q.face, q.files, q.run, opt)) return;
      if (q.kind === 'attack' && q.target.onField() && this.orderAttack(U, q.target, q.run, q.melee, opt)) return;
    }
  };
  BP.begin = function () {
    if (this.phase !== 'deploy') return;
    this.phase = 'battle';
    this.units.forEach((U) => { U.box(this); });
    this.computeVision(0); this.computeVision(1);
    this.ev(-1, 'The battle begins.', 'start');
  };

  // ---------------------------------------------------------------- the tick
  BP.step = function () {
    if (this.phase !== 'battle') return;
    const S = this.S, n = this.nS;
    this.t += DT; this.ticks++;
    S.ox.set(S.x.subarray(0, n)); S.oy.set(S.y.subarray(0, n));
    this.broadphase();
    this.buildGrid();
    const us = this.units;
    for (let k = 0; k < us.length; k++) if (us[k].n > 0) this.unitStep(us[k]);
    for (let k = 0; k < us.length; k++) if (us[k].n > 0) this.soldierStep(us[k]);
    this.stepProjectiles();
    for (let k = 0; k < us.length; k++) {
      const U = us[k];
      if (!U.dirty) continue;
      U.compact(this);
      if (U.n === 0) this.unitGone(U);
      else if (!U.reformAt && U.state !== 'rout') U.reformAt = this.t + 1.2;
    }
    for (let k = 0; k < us.length; k++) {
      const U = us[k];
      if (U.reformAt && this.t >= U.reformAt) { U.reformAt = 0; if (U.n > 0 && U.state !== 'rout') U.reform(this); }
    }
    if (this.ticks % 5 === 0) this.moraleStep(5 * DT);
    if ((this.visT -= DT) <= 0) {
      this.computeVision(this.visSide);
      this.visSide ^= 1;
      let viewers = 0;
      for (let k = 0; k < us.length; k++) if (us[k].n > 0) viewers++;
      this.visT = clamp(0.2 + viewers * 0.003, 0.2, 0.6);
    }
    if (this.ticks % 10 === 0) this.checkEnd();
  };

  BP.buildGrid = function () {
    const S = this.S, x = S.x, y = S.y, alive = S.alive, gs = this.gStart, items = this.gItems, cur = this.gCur, cell = this.gCell;
    gs.fill(0);
    const inv = 1 / GCS, us = this.units, HM = this.hmask, HS = this.hsize;
    // only men of units close to an enemy ever look for neighbours, so only they go in the grid
    for (let u = 0; u < us.length; u++) {
      const U = us[u], list = U.list;
      if (!U.near) continue;
      for (let k = 0; k < U.n; k++) {
        const i = list[k]; if (!alive[i]) continue;
        const b = (Math.imul((x[i] * inv) | 0, 73856093) ^ Math.imul((y[i] * inv) | 0, 19349663)) & HM;
        cell[i] = b; gs[b + 1]++;
      }
    }
    for (let b = 1; b <= HS; b++) gs[b] += gs[b - 1];
    cur.set(gs.subarray(0, HS));
    for (let u = 0; u < us.length; u++) {
      const U = us[u], list = U.list;
      if (!U.near) continue;
      for (let k = 0; k < U.n; k++) { const i = list[k]; if (alive[i]) items[cur[cell[i]]++] = i; }
    }
  };

  // which units are close enough to an enemy for their men to look for foes
  BP.broadphase = function () {
    const act = (this._act = this._act || []);
    act.length = 0;
    for (const U of this.units) { U.near = false; U.nearFoes.length = 0; if (U.n > 0) act.push(U); }
    for (let a = 1; a < act.length; a++) { const v = act[a]; let b = a - 1; while (b >= 0 && act[b].minx > v.minx) { act[b + 1] = act[b]; b--; } act[b + 1] = v; }
    const M = 3.5;
    for (let a = 0; a < act.length; a++) {
      const A = act[a];
      for (let b = a + 1; b < act.length; b++) {
        const C = act[b];
        if (C.minx > A.maxx + M) break;
        if (A.side === C.side || C.miny > A.maxy + M || A.miny > C.maxy + M) continue;
        A.near = C.near = true; A.nearFoes.push(C); C.nearFoes.push(A);
      }
    }
  };

  // distance between two units' bounding boxes
  const gap = (A, C) => Math.hypot(Math.max(0, C.minx - A.maxx, A.minx - C.maxx), Math.max(0, C.miny - A.maxy, A.miny - C.maxy));
  TM.gap = gap;
  BP.rangeTo = function (U, V) {
    const F = this.F;
    return U.T.mis.range + clamp((F.heightAt(U.cx, U.cy) - F.heightAt(V.cx, V.cy)) * 1.2, -25, 60);
  };

  BP.unitStep = function (U) {
    const T = U.T, d = U.d, t = this.t, F = this.F;
    U.engaged = t - U.lastContact < 1.2;
    if (U.engaged && !U.wasEngaged && U.spd > d.run * R.chargeFrac && U.chargeT <= 0) {
      U.chargeT = R.chargeTime;
      const S = this.S;
      for (let k = 0; k < U.n; k++) S.flg[U.list[k]] &= ~1;
    }
    U.wasEngaged = U.engaged;
    if (U.chargeT > 0) U.chargeT -= DT;
    const kind = F.kindAt(U.cx, U.cy), waver = U.state === 'waver' ? -1 : 0, footing = KT.FOOTING[kind];
    U.attMod = FAT_ATT[U.fat] + waver + footing + (U.mode === 'shieldwall' ? -1 : 0) + (T.mounted && kind === K.FOREST ? -2 : 0);
    U.defMod = FAT_DEF[U.fat] + waver + footing + (U.mode === 'shieldwall' || U.mode === 'schiltrom' ? 2 : U.mode === 'phalanx' ? 1 : U.mode === 'wedge' ? -2 : 0) + (U.loose ? -1 : 0);
    const px = U.ax, py = U.ay;
    if (U.state === 'rout') {
      U.moving = true; U.runNow = true; U.canFire = false;
      U.vmax = d.run * 0.92 * FAT_SPD[U.fat];
      return;
    }
    if ((this.ticks + U.id) % 5 === 0) this.autoBehave(U);
    const o = U.order;
    let gx = NaN, gy = NaN, run = U.run, faceTo = NaN, slow = false;
    if (o && o.kind === 'attack') {
      const V = o.target;
      const seen = this.sees(U.side, V), gh = V.ghost[U.side];
      if (!V.onField() || (!seen && !gh)) { U.order = null; U.missT = null; }
      else {
        const tx = seen ? V.cx : gh.x, ty = seen ? V.cy : gh.y;
        const dx = tx - U.cx, dy = ty - U.cy, dist = Math.hypot(dx, dy) || 1;
        faceTo = Math.atan2(dy, dx);
        if (T.mis && U.shots > 0 && !o.melee) {
          const range = this.rangeTo(U, V);
          if (dist > range * 0.95 || !seen) { const k = (dist - range * 0.85) / dist; gx = U.ax + dx * k; gy = U.ay + dy * k; }
          U.missT = V;
        } else {
          const contact = (U.depth + V.depth) * 0.5;
          if (U.engaged && U.foe === V) { if (Math.hypot(tx - U.ax, ty - U.ay) > contact + d.reach * 0.5) { gx = tx; gy = ty; slow = true; } }
          else {
            gx = tx; gy = ty;
            if (dist < (T.mounted ? 45 : T.spear ? 20 : 30) + contact) run = true; // the base game's charge distances
            // straight at it unless something is in the way
            if (!F.lineClear(U.ax, U.ay, tx, ty)) {
              if (!U.path || t > U.repathT) { U.path = F.findPath(U.ax, U.ay, tx, ty, T.mounted); U.pi = 0; U.repathT = t + 2.5; }
              if (U.path && U.pi < U.path.length) { gx = U.path[U.pi][0]; gy = U.path[U.pi][1]; }
            } else U.path = null;
          }
          if (o.run) run = true;
        }
        if ((o.auto && V.state === 'rout' && t > U.pursueUntil) || (V.state === 'rout' && U.queue.length && U.order)) { U.order = null; gx = NaN; }
      }
    } else if (o && o.kind === 'move') {
      if (U.path && U.pi < U.path.length) { gx = U.path[U.pi][0]; gy = U.path[U.pi][1]; }
      else this.arrive(U);
      run = o.run || U.run;
    } else if (U.engaged && U.foe && U.foe.onField() && U.foe.state !== 'rout' && !U.guard) {
      const V = U.foe, dx = V.cx - U.ax, dy = V.cy - U.ay;
      if (Math.hypot(dx, dy) > (U.depth + V.depth) * 0.5 + U.d.reach * 0.5) { gx = V.cx; gy = V.cy; slow = true; }
      faceTo = Math.atan2(V.cy - U.cy, V.cx - U.cx);
    }
    if (!U.order && U.queue.length) { this.nextOrder(U); }
    let v = 0;
    const fs = FAT_SPD[U.fat];
    if (!isNaN(gx)) {
      const dx = gx - U.ax, dy = gy - U.ay, dist = Math.hypot(dx, dy);
      if (U.fat >= 4 || U.mode === 'shieldwall' || U.mode === 'phalanx') run = false;
      v = slow ? 0.5 : run ? d.run : d.walk;
      if (U.mode === 'shieldwall' || U.mode === 'phalanx') v *= 0.72;
      const km = (T.mounted ? KT.HORSE : KT.FOOT)[F.kindAt(U.ax, U.ay)] || 0.5;
      let slope = 0;
      if (dist > 0.01) slope = (F.heightAt(U.ax + (dx / dist) * 6, U.ay + (dy / dist) * 6) - F.heightAt(U.ax, U.ay)) / 6;
      // wait for stragglers, but a column filing over a bridge keeps its head moving
      const cohesion = slow ? 1 : clamp(1.55 - U.lag / 4, U.colFiles ? 0.7 : 0.25, 1);
      v *= km * fs * cohesion * clamp(1 - slope * 2.2, 0.55, 1.12);
      if (v > U.speedCap) v = U.speedCap;
      const step = v * DT;
      if (dist <= step + 0.05) {
        U.ax = gx; U.ay = gy;
        if (o && o.kind === 'move') { U.pi++; if (U.pi >= U.path.length) this.arrive(U); }
        else if (U.path) U.pi++;
      } else {
        // the anchor keeps to dry ground, sliding along a bank rather than walking into the river
        let nx = U.ax + (dx / dist) * step, ny = U.ay + (dy / dist) * step;
        if (!F.passAt(nx, ny)) { if (F.passAt(nx, U.ay)) ny = U.ay; else if (F.passAt(U.ax, ny)) nx = U.ax; else { nx = U.ax; ny = U.ay; if (U.path) U.pi = Math.min(U.pi + 1, U.path.length); } }
        U.ax = nx; U.ay = ny;
      }
      if (o && o.kind === 'move' && !o.keep && U.order) {
        const rem = Math.hypot(o.x - U.ax, o.y - U.ay);
        if (rem > Math.max(14, U.depth * 1.5)) faceTo = Math.atan2(dy, dx);
        else if (o.face != null) faceTo = o.face;
      }
      U.moving = U.order != null || slow;
    } else U.moving = false;
    if (U.moving && !slow && (this.ticks + U.id) % 8 === 0) this.squeeze(U, gx, gy);
    U.runNow = run && U.moving && !slow;
    if (U.moving) {
      const c = U.crumbN ? (U.crumbN - 1) % CRUMBS : -1;
      if (c < 0 || Math.hypot(U.ax - U.crumbs[2 * c], U.ay - U.crumbs[2 * c + 1]) > 4) { const k = U.crumbN % CRUMBS; U.crumbs[2 * k] = U.ax; U.crumbs[2 * k + 1] = U.ay; U.crumbN++; }
    }
    const mvx = (U.ax - px) / DT, mvy = (U.ay - py) / DT;
    U.vx = U.vx * 0.8 + mvx * 0.2; U.vy = U.vy * 0.8 + mvy * 0.2;
    U.spd = U.spd * 0.85 + Math.hypot(mvx, mvy) * 0.15;
    if (!isNaN(faceTo)) this.turn(U, faceTo);
    U.vmax = U.moving && v > 0 ? v : d.walk * fs;
    // missiles
    U.canFire = false;
    if (T.mis && U.shots > 0 && U.missT && !U.engaged && (!U.moving || T.mounted || slow)) {
      const V = U.missT;
      if (V.onField() && this.sees(U.side, V)) {
        U.range = this.rangeTo(U, V);
        U.canFire = Math.hypot(V.cx - U.cx, V.cy - U.cy) <= U.range + V.depth * 0.5;
      }
    }
  };
  // narrow into a column to pass a bridge, ford or gap, and open out again on the far side
  BP.squeeze = function (U, gx, gy) {
    if (U.mode !== 'line' || isNaN(gx)) return;
    const F = this.F, sx = U.spacing()[0], step = F.cs;
    const dx = gx - U.ax, dy = gy - U.ay, L = Math.hypot(dx, dy) || 1, fx = dx / L, fy = dy / L, rx = -fy, ry = fx;
    const want = U.files * sx / 2 + 1;
    let free = want;
    for (let ahead = 0; ahead <= 24; ahead += 8) {
      const px = U.ax + fx * ahead, py = U.ay + fy * ahead;
      if (!F.passAt(px, py)) break;
      for (const sg of [-1, 1]) {
        let w = 0;
        for (let d = step; d <= want; d += step) { if (F.passAt(px + rx * d * sg, py + ry * d * sg)) w = d; else break; }
        if (w < free) free = w;
      }
    }
    const fit = clamp(Math.floor((2 * free + step * 0.5) / sx), 2, U.files);
    if (fit < U.files) {
      if (!U.colFiles || fit < U.colFiles - 1) { U.colFiles = fit; U.wideT = this.t; U.reform(this); }
      else U.wideT = this.t;
    } else if (U.colFiles && this.t - U.wideT > 3 && U.lag < 4) { U.colFiles = 0; U.reform(this); }
  };
  BP.turn = function (U, a) {
    const diff = Math.abs(angDiff(U.face, a));
    if (diff < 0.1) return;
    if (U.mode === 'schiltrom') { U.setFace(a); return; }
    U.setFace(a);
    if (diff > 0.7) U.reform(this);
  };
  BP.arrive = function (U) {
    const o = U.order;
    U.order = null; U.path = null; U.moving = false; U.speedCap = Infinity;
    let re = false;
    if (U.colFiles) { U.colFiles = 0; re = true; }
    if (o) {
      if (o.files && o.files !== U.files) { U.files = clamp(o.files, 1, U.n); re = true; }
      if (o.face != null && Math.abs(angDiff(U.face, o.face)) > 0.05) { const big = Math.abs(angDiff(U.face, o.face)) > 0.7; U.setFace(o.face); re = re || big; }
    }
    if (re) U.reform(this);
  };

  // standing orders a unit follows by itself: fire at will, skirmish, answer a nearby enemy, chase the beaten
  BP.autoBehave = function (U) {
    const T = U.T, t = this.t, o = U.order;
    if (T.mis && U.shots > 0) {
      const explicit = o && o.kind === 'attack' && !o.melee;
      if (!explicit) {
        if (U.fire && !(o && o.kind === 'move' && !T.mounted)) {
          const V = U.missT;
          if (!V || !V.onField() || !this.sees(U.side, V) || Math.hypot(V.cx - U.cx, V.cy - U.cy) > this.rangeTo(U, V) + 20 || (t * 2 + U.id) % 4 < 0.5) U.missT = this.pickMissileTarget(U);
          if (U.missT && !o && !T.mounted && !U.engaged) {
            const a = Math.atan2(U.missT.cy - U.cy, U.missT.cx - U.cx);
            if (Math.abs(angDiff(U.face, a)) > 0.8) this.turn(U, a);
          }
        } else U.missT = null;
      }
      if (U.skirm && !U.engaged && (!o || o.auto)) this.skirmish(U);
    }
    if (!o && !U.queue.length && !U.guard && !U.engaged && U.state !== 'rout') {
      const shooting = T.mis && U.shots > 0;
      const V = this.nearestFoe(U, shooting ? 6 : 24, false);
      if (V && !(shooting && U.skirm)) this.orderAttack(U, V, false, true, { auto: true });
      else if (!shooting || T.mounted) {
        const Rr = this.nearestFoe(U, 90, true);
        if (Rr && !(shooting && T.mounted)) { this.orderAttack(U, Rr, true, true, { auto: true }); U.pursueUntil = t + 30; }
      }
    }
  };
  BP.nearestFoe = function (U, within, routers) {
    let best = null, bd = within;
    for (const V of this.units) {
      if (V.side === U.side || !V.onField() || !this.sees(U.side, V)) continue;
      if (routers ? V.state !== 'rout' : V.state === 'rout') continue;
      const g = gap(U, V);
      if (g < bd) { bd = g; best = V; }
    }
    return best;
  };
  BP.pickMissileTarget = function (U) {
    let best = null, bs = Infinity;
    for (const V of this.units) {
      if (V.side === U.side || !V.onField() || !this.sees(U.side, V)) continue;
      const dist = Math.hypot(V.cx - U.cx, V.cy - U.cy);
      if (dist > this.rangeTo(U, V) + V.depth * 0.5) continue;
      const s = dist + (V.engaged ? 160 : 0) + (V.state === 'rout' ? 120 : 0) - (V.T.mis ? 15 : 0);
      if (s < bs) { bs = s; best = V; }
    }
    return best;
  };
  BP.skirmish = function (U) {
    const T = U.T, keep = T.mounted ? 110 : 55;
    let threat = null, td = keep;
    for (const V of this.units) {
      if (V.side === U.side || !V.fighting() || !this.sees(U.side, V)) continue;
      if (V.T.mis && V.shots > 0 && !(V.T.mounted && !U.T.mounted)) continue;
      const g = gap(U, V);
      if (g < td) { td = g; threat = V; }
    }
    if (!threat) return;
    let ax = U.cx - threat.cx, ay = U.cy - threat.cy;
    const L = Math.hypot(ax, ay) || 1; ax /= L; ay /= L;
    const dist = T.mounted ? 130 : 65;
    const tx = clamp(U.cx + ax * dist, 20, this.W - 20), ty = clamp(U.cy + ay * dist, 20, this.H - 20);
    this.orderMove(U, tx, ty, Math.atan2(-ay, -ax), null, true, { auto: true });
  };

  // ---------------------------------------------------------------- soldiers
  BP.soldierStep = function (U) {
    const S = this.S, x = S.x, y = S.y, fa = S.f, alive = S.alive, slot = S.slot, tgt = S.tgt, cd = S.cd, mcd = S.mcd, flg = S.flg;
    const kx = S.kx, ky = S.ky, sideA = S.side, rad = S.rad, su = S.u, fol = S.fol, crumbs = U.crumbs, crumbN = U.crumbN;
    const F = this.F, fk = F.k, fcs = F.cs, fnx = F.nx, fny = F.ny, W = this.W, H = this.H;
    const gi = this.gItems, gs = this.gStart, inv = 1 / GCS, us = this.units, t = this.t, HMASK = this.hmask;
    const T = U.T, d = U.d, mySide = U.side, list = U.list, n = U.n, sl = U.sl, sa = U.sa;
    const spdK = T.mounted ? KT.HORSE : KT.FOOT;
    const ax = U.ax, ay = U.ay, cf = U.cosF, sf = U.sinF, face = U.face, rxv = -sf, ryv = cf;
    const routing = U.state === 'rout', schil = U.mode === 'schiltrom', lineish = U.mode === 'line' || U.mode === 'shieldwall' || U.mode === 'phalanx';
    const near = U.near, fight = near && !routing && !(U.order && U.order.kind === 'move');
    const reach = d.reach, baseR = U.guard ? reach + 0.7 : reach + 1.7, wideR = U.guard ? baseR : reach + 4.5;
    const strikeR2 = (reach + 0.25) * (reach + 0.25), contactR2 = (reach + 0.6) * (reach + 0.6);
    const vBase = U.vmax, vCatch = Math.min(vBase * 1.35 + 0.4, d.run * 1.05);
    const meleeV = (U.chargeT > 0 ? d.run : d.walk * 1.15) * FAT_SPD[U.fat];
    const files = U.colFiles || U.files, deepRank = T.wpn === 'pike' ? 2 : 1, frontSlots = schil ? U.rows[0] + (U.rows[1] || 0) : 0;
    const fire = U.canFire, V0 = U.missT;
    const chg = U.chargeT > 0 ? T.chg * (U.chargeT / R.chargeTime) : 0;
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9, sumx = 0, sumy = 0, cnt = 0, lagSum = 0, lagN = 0;
    const fleeA = Math.atan2(U.fleeY, U.fleeX);
    for (let k = 0; k < n; k++) {
      const i = list[k];
      if (!alive[i]) continue;
      const xi = x[i], yi = y[i];
      let nx2, ny2;
      if (routing) {
        const jit = ((Math.imul(i, 2654435761) >>> 0) / 4294967296 - 0.5) * 0.9;
        let dx = U.fleeX - U.fleeY * jit, dy = U.fleeY + U.fleeX * jit;
        const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
        const ci = clamp((yi / fcs) | 0, 0, fny - 1) * fnx + clamp((xi / fcs) | 0, 0, fnx - 1);
        const st = U.vmax * spdK[fk[ci]] * DT;
        nx2 = xi + dx * st + kx[i] * DT; ny2 = yi + dy * st + ky[i] * DT;
        if (nx2 < 1 || ny2 < 1 || nx2 > W - 1 || ny2 > H - 1) { alive[i] = 0; U.fled++; U.dirty = true; this.sides[mySide].fled++; continue; }
        if (!F.passAt(nx2, ny2)) {
          const turn = i & 1 ? 1.1 : -1.1, c = Math.cos(turn), s = Math.sin(turn);
          const ex = dx * c - dy * s, ey = dx * s + dy * c;
          nx2 = xi + ex * st; ny2 = yi + ey * st;
          if (!F.passAt(nx2, ny2)) { nx2 = xi; ny2 = yi; }
        }
        if (kx[i] !== 0) { kx[i] *= 0.8; ky[i] *= 0.8; if (kx[i] * kx[i] + ky[i] * ky[i] < 0.01) { kx[i] = 0; ky[i] = 0; } }
        x[i] = nx2; y[i] = ny2; fa[i] = fleeA;
      } else {
        const s = slot[i], lx = sl[2 * s], ly = sl[2 * s + 1];
        let tx = ax + rxv * lx + cf * ly, ty = ay + ryv * lx + sf * ly;
        if (!F.passAt(tx, ty)) { tx = (tx + ax) * 0.5; ty = (ty + ay) * 0.5; if (!F.passAt(tx, ty)) { tx = ax; ty = ay; } }
        let v = vBase, fi = schil ? face + sa[s] : face, melee = false, sepX = 0, sepY = 0;
        // cut off from his place: walk the unit's own trail instead
        let f = fol[i];
        if (f >= 0) {
          if (f < crumbN - CRUMBS || f >= crumbN) { fol[i] = f = -1; }
          else {
            const c = f % CRUMBS, cxp = crumbs[2 * c], cyp = crumbs[2 * c + 1];
            if ((cxp - xi) * (cxp - xi) + (cyp - yi) * (cyp - yi) < 6) { fol[i] = f + 1 < crumbN ? f + 1 : -1; }
            tx = cxp; ty = cyp;
          }
        }
        if (near) {
          // the front two ranks (three for pikes) and the ends of the line step out to fight; the men behind keep
          // their places and strike only at foes already within reach
          let r = baseR, front = true;
          if (lineish) {
            const rank = (s / files) | 0, file = s % files, edge = file <= 1 || file >= files - 2;
            front = rank <= deepRank || edge;
            if (!front) r = reach + 0.3; else if (U.engaged && (rank <= 1 || edge)) r = wideR;
          } else if (schil) front = s < frontSlots;
          // keep clear of everyone close by (men holding their slot in the rear ranks are already apart)
          const ri = rad[i];
          if (front || !fight || tgt[i] >= 0) {
            const c0x = ((xi - 1.35) * inv) | 0, c1x = ((xi + 1.35) * inv) | 0, c0y = ((yi - 1.35) * inv) | 0, c1y = ((yi + 1.35) * inv) | 0;
            for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
              const b = (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & HMASK;
              for (let q = gs[b], e = gs[b + 1]; q < e; q++) {
                const j = gi[q];
                if (j === i || !alive[j]) continue;
                const dx = x[j] - xi, dy = y[j] - yi, d2 = dx * dx + dy * dy, md = ri + rad[j];
                if (d2 < md * md) { const dd = Math.sqrt(d2) + 1e-3, p = (md - dd) / dd; sepX -= dx * p; sepY -= dy * p; }
              }
            }
          }
          if (fight) {
            // hold on to the man you are fighting; look round for a nearer one every few ticks
            const r2 = r * r;
            let best = tgt[i], bd = r2;
            if (best >= 0) {
              if (alive[best] && sideA[best] !== mySide) { const dx = x[best] - xi, dy = y[best] - yi, d2 = dx * dx + dy * dy; if (d2 < r2 * 1.3) bd = d2; else best = -1; }
              else best = -1;
            }
            if (best < 0 || ((this.ticks + i) & 3) === 0) {
              let nb = -1, nd = r2;
              const c0x = ((xi - r) * inv) | 0, c1x = ((xi + r) * inv) | 0, c0y = ((yi - r) * inv) | 0, c1y = ((yi + r) * inv) | 0;
              for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
                const b = (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & HMASK;
                for (let q = gs[b], e = gs[b + 1]; q < e; q++) {
                  const j = gi[q];
                  if (sideA[j] === mySide || !alive[j]) continue;
                  const dx = x[j] - xi, dy = y[j] - yi, d2 = dx * dx + dy * dy;
                  if (d2 < nd) { nd = d2; nb = j; }
                }
              }
              if (nb >= 0 && (best < 0 || nd < bd * 0.6)) { best = nb; bd = nd; }
            }
            tgt[i] = best;
            if (best >= 0) {
              melee = true;
              const dx = x[best] - xi, dy = y[best] - yi, dist = Math.sqrt(bd) + 1e-4;
              fi = Math.atan2(dy, dx);
              const V = us[su[best]];
              if (bd < contactR2) {
                if (U.lastContact !== t) { if (!U.foe || U.foe === V || t - U.foeT > 0.6 || !U.foe.onField()) { U.foe = V; U.foeT = t; } }
                U.lastContact = t;
                if (V.lastContact !== t && (!V.foe || t - V.foeT > 0.6 || !V.foe.onField())) { V.foe = U; V.foeT = t; }
                V.lastContact = t;
              }
              const want = reach * 0.8;
              if (!front) { /* hold the slot */ }
              else if (dist > want) { const k2 = (dist - want) / dist; tx = xi + dx * k2; ty = yi + dy * k2; v = meleeV; }
              else { tx = xi; ty = yi; }
              if (bd < strikeR2) {
                if (U.chargeT > 0 && !(flg[i] & 1)) { flg[i] |= 1; this.impact(i, best, U, V); cd[i] = d.blow * (0.5 + 0.6 * Math.random()); }
                else if ((cd[i] -= DT) <= 0) { cd[i] = d.blow * (0.75 + 0.5 * Math.random()); this.strike(i, best, U, V, chg); }
              }
            }
          }
          const sl2 = sepX * sepX + sepY * sepY;
          if (sl2 > 0.09) { const k3 = 0.3 / Math.sqrt(sl2); sepX *= k3; sepY *= k3; }
        }
        let dx = tx - xi, dy = ty - yi;
        const dd = Math.sqrt(dx * dx + dy * dy);
        const ci = clamp((yi / fcs) | 0, 0, fny - 1) * fnx + clamp((xi / fcs) | 0, 0, fnx - 1);
        if (!melee) { if (dd > 1.5) v = vCatch; lagSum += f >= 0 ? 20 : dd; lagN++; }
        v *= spdK[fk[ci]];
        nx2 = xi; ny2 = yi;
        if (dd > 1e-3) { const st = dd < v * DT ? dd : v * DT; nx2 += (dx / dd) * st; ny2 += (dy / dd) * st; }
        nx2 += sepX * 0.5; ny2 += sepY * 0.5;
        if (kx[i] !== 0) { nx2 += kx[i] * DT; ny2 += ky[i] * DT; kx[i] *= 0.8; ky[i] *= 0.8; if (kx[i] * kx[i] + ky[i] * ky[i] < 0.01) { kx[i] = 0; ky[i] = 0; } }
        if (nx2 < 0.5) nx2 = 0.5; else if (nx2 > W - 0.5) nx2 = W - 0.5;
        if (ny2 < 0.5) ny2 = 0.5; else if (ny2 > H - 0.5) ny2 = H - 0.5;
        if (!PASS[fk[clamp((ny2 / fcs) | 0, 0, fny - 1) * fnx + clamp((nx2 / fcs) | 0, 0, fnx - 1)]]) {
          if (F.passAt(nx2, yi)) ny2 = yi; else if (F.passAt(xi, ny2)) nx2 = xi; else { nx2 = xi; ny2 = yi; }
          // water or rock in the way of his place: pick up the trail at its nearest point
          if (!melee && f < 0 && crumbN && dd > 3) {
            let bi = -1, bd2 = Infinity;
            for (let q = Math.max(0, crumbN - CRUMBS); q < crumbN; q++) { const c = q % CRUMBS, ex = crumbs[2 * c] - xi, ey = crumbs[2 * c + 1] - yi, e2 = ex * ex + ey * ey; if (e2 < bd2) { bd2 = e2; bi = q; } }
            fol[i] = bi;
          }
        }
        x[i] = nx2; y[i] = ny2; fa[i] = fi;
        if (fire && !melee) {
          if ((mcd[i] -= DT) <= 0) { mcd[i] = d.reload * (0.85 + 0.4 * Math.random()); if (U.shots > 0) this.shoot(i, U, V0); }
        }
      }
      if (nx2 < minx) minx = nx2; if (nx2 > maxx) maxx = nx2; if (ny2 < miny) miny = ny2; if (ny2 > maxy) maxy = ny2;
      sumx += nx2; sumy += ny2; cnt++;
    }
    if (cnt) { U.minx = minx; U.miny = miny; U.maxx = maxx; U.maxy = maxy; U.cx = sumx / cnt; U.cy = sumy / cnt; }
    U.lag = lagN ? lagSum / lagN : 0;
  };

  // ---------------------------------------------------------------- blows
  // a: attacker man, b: defender man; bonus: charge bonus in play
  BP.strike = function (a, b, U, V, bonus) {
    const S = this.S, T = U.T, Wt = V.T, F = this.F;
    let A = T.att + bonus + U.attMod;
    if (Wt.mounted && T.spear) A += T.spear * (U.mode === 'phalanx' || U.mode === 'schiltrom' ? 1.5 : 1);
    A += clamp((F.h[F.ci(S.x[a], S.y[a])] - F.h[F.ci(S.x[b], S.y[b])]) * 0.3, -3, 3);
    const dx = S.x[a] - S.x[b], dy = S.y[a] - S.y[b], dd = Math.sqrt(dx * dx + dy * dy) + 1e-4;
    const fb = S.f[b], cfb = Math.cos(fb), sfb = Math.sin(fb);
    const c = (dx * cfb + dy * sfb) / dd, rs = (cfb * dy - sfb * dx) / dd;
    let front = c > 0.5, rear = c < -0.45;
    if (V.mode === 'schiltrom' && V.state !== 'rout') { front = true; rear = false; }
    let D = Wt.arm * (T.ap ? 0.5 : 1);
    if (V.state !== 'rout') {
      if (!rear) D += Wt.skill;
      if (front || (!rear && rs < 0)) D += Wt.shield * (V.mode === 'shieldwall' ? 1.5 : 1);
      D += V.defMod;
      // for morale, what counts is where the blow lands on the formation, not which way one man is turned
      if (V.mode !== 'schiltrom') {
        const ux = S.x[a] - V.cx, uy = S.y[a] - V.cy;
        const nx = (-ux * V.sinF + uy * V.cosF) / (V.width * 0.5 + 1), ny = (ux * V.cosF + uy * V.sinF) / (V.depth * 0.5 + 1);
        if (ny < -0.6 && ny < -Math.abs(nx) * 0.5) V.hitsRear++;
        else if (ny < Math.abs(nx) * 0.5 - 0.2) V.hitsFlank++;
      }
    }
    this.blows++;
    const p = clamp(R.meleeBase * Math.pow(R.meleeStep, A - D), R.pMin, R.pMax);
    if (Math.random() < p) this.hurt(b, U);
  };
  // the first blow of a charge: a horseman's weight throws men back and shakes the unit he hits, unless spears are set
  BP.impact = function (a, b, U, V) {
    const S = this.S, T = U.T, t = this.t;
    let bonus = T.chg + (U.mode === 'wedge' ? 4 : 0) + (T.mounted ? U.d.mass * 2 : 0); // a horse's weight tells on impact
    if (T.mounted && this.F.kindAt(S.x[a], S.y[a]) === K.FOREST) bonus *= 0.5;
    const dx = S.x[b] - S.x[a], dy = S.y[b] - S.y[a], dd = Math.hypot(dx, dy) || 1;
    if (V.d.braces && V.fighting() && V.spd < 1.5) {
      const fb = S.f[b], c = (-dx * Math.cos(fb) - dy * Math.sin(fb)) / dd;
      if (c > 0.4 || V.mode === 'schiltrom') {
        this.strike(b, a, V, U, 0); // the charge breaks on the points
        this.strike(a, b, U, V, 0);
        return;
      }
    }
    if (T.mounted) {
      const push = clamp(1.5 + U.d.mass * 2 - V.d.mass, 0.8, 5.5) * (U.mode === 'wedge' ? 1.3 : 1);
      S.kx[b] += (dx / dd) * push; S.ky[b] += (dy / dd) * push;
    }
    if (V.shockFrom !== U.id || t - V.shockT > R.chargeTime) {
      V.shockFrom = U.id; V.shockT = t;
      const shock = (T.mounted ? 5 + T.chg * 0.5 : 2 + T.chg * 0.25) * (V.T.mounted ? 0.5 : 1) * V.d.lossMul;
      V.morale -= shock;
    }
    this.strike(a, b, U, V, bonus);
  };
  BP.hurt = function (b, U) {
    const S = this.S;
    if (--S.hp[b] <= 0) this.kill(b, U);
  };
  BP.kill = function (b, U) {
    const S = this.S, V = this.units[S.u[b]];
    S.alive[b] = 0; V.dirty = true; V.lost++; V.lostTick++;
    if (U) U.kills++;
    this.sides[V.side].dead++;
    this.kills++;
    this.corpses.push(S.x[b], S.y[b], V.side, V.T.mounted ? 1 : 0);
    if (S.flg[b] & 4) this.generalSlain(V);
  };
  BP.generalSlain = function (V) {
    const s = this.sides[V.side];
    if (s.genDead) return;
    s.genDead = true;
    for (const U of this.units) if (U.onField()) U.morale += U.side === V.side ? -15 : 8;
    this.ev(V.side, 'Your general has been slain!', 'bad', [V.cx, V.cy]);
    this.ev(1 - V.side, 'The enemy general has been slain!', 'good', [V.cx, V.cy]);
  };
  BP.unitGone = function (U) {
    if (U.state === 'fled' || U.state === 'dead') return;
    U.state = U.fled > 0 ? 'fled' : 'dead';
    U.order = null; U.missT = null;
    if (U.isGen && !this.sides[U.side].genDead) this.generalSlain(U);
  };

  // ---------------------------------------------------------------- missiles
  BP.growProj = function (cap) {
    const old = this.P, P = { n: old ? old.n : 0, cap };
    ['x0', 'y0', 'x1', 'y1', 't', 'T', 'att'].forEach((k) => { P[k] = new Float32Array(cap); if (old) P[k].set(old[k]); });
    ['unit'].forEach((k) => { P[k] = new Int32Array(cap); if (old) P[k].set(old[k]); });
    ['kind', 'ap'].forEach((k) => { P[k] = new Uint8Array(cap); if (old) P[k].set(old[k]); });
    this.P = P;
  };
  const KIND_ID = { arrow: 0, bolt: 1, jav: 2 };
  BP.shoot = function (i, U, V) {
    const S = this.S, M = U.T.mis, F = this.F;
    let j = -1;
    for (let tries = 0; tries < 4 && V.n > 0; tries++) { const c = V.list[(Math.random() * V.n) | 0]; if (S.alive[c]) { j = c; break; } }
    if (j < 0) return;
    const sx = S.x[i], sy = S.y[i];
    let tx = S.x[j], ty = S.y[j];
    const speed = R.flight[M.kind] || 58;
    let dist = Math.hypot(tx - sx, ty - sy);
    const lead = dist / speed + 0.3;
    tx += V.vx * lead; ty += V.vy * lead;
    dist = Math.hypot(tx - sx, ty - sy);
    if (dist > U.range + 4) return;
    const sigma = 0.6 + dist * (M.kind === 'jav' ? 0.03 : M.kind === 'bolt' ? 0.034 : 0.042) * (U.moving ? 1.6 : 1);
    const u1 = Math.random() || 1e-6, u2 = Math.random(), g = Math.sqrt(-2 * Math.log(u1)) * sigma;
    tx += g * Math.cos(TAU * u2); ty += g * Math.sin(TAU * u2);
    const P = this.P;
    if (P.n >= P.cap) this.growProj(P.cap * 2);
    const p = P.n++;
    P.x0[p] = sx; P.y0[p] = sy; P.x1[p] = tx; P.y1[p] = ty; P.t[p] = 0; P.T[p] = dist / speed + 0.25;
    P.att[p] = M.att + clamp((F.h[F.ci(sx, sy)] - F.h[F.ci(tx, ty)]) * 0.15, -1, 2);
    P.unit[p] = U.id; P.kind[p] = KIND_ID[M.kind] || 0; P.ap[p] = M.ap ? 1 : 0;
    U.shots--; U.revealT = this.t; this.volleys++;
    if (U.shots <= 0) { U.missT = null; this.ev(U.side, `${U.T.name} are out of ammunition.`, 'info', [U.cx, U.cy]); }
  };
  BP.stepProjectiles = function () {
    const P = this.P;
    for (let p = 0; p < P.n;) {
      P.t[p] += DT;
      if (P.t[p] >= P.T[p]) {
        this.land(p);
        const l = --P.n;
        if (p !== l) { P.x0[p] = P.x0[l]; P.y0[p] = P.y0[l]; P.x1[p] = P.x1[l]; P.y1[p] = P.y1[l]; P.t[p] = P.t[l]; P.T[p] = P.T[l]; P.att[p] = P.att[l]; P.unit[p] = P.unit[l]; P.kind[p] = P.kind[l]; P.ap[p] = P.ap[l]; }
      } else p++;
    }
  };
  BP.land = function (p) {
    const P = this.P, S = this.S, F = this.F, ix = P.x1[p], iy = P.y1[p];
    if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) return;
    // whoever stands where it falls: look among the units whose bounds hold the point
    let best = -1, bd = 1e9;
    const sx = S.x, sy = S.y, al = S.alive, rad = S.rad;
    for (const U of this.units) {
      if (U.n === 0 || ix < U.minx - 1.2 || ix > U.maxx + 1.2 || iy < U.miny - 1.2 || iy > U.maxy + 1.2) continue;
      const list = U.list;
      for (let k = 0; k < U.n; k++) {
        const j = list[k];
        const dx = sx[j] - ix; if (dx > 1.2 || dx < -1.2) continue;
        const dy = sy[j] - iy; if (dy > 1.2 || dy < -1.2) continue;
        const d2 = dx * dx + dy * dy, r = rad[j] + 0.2;
        if (d2 < r * r && d2 < bd && al[j]) { bd = d2; best = j; }
      }
    }
    if (best < 0) return;
    const V = this.units[S.u[best]], Wt = V.T;
    const cover = KT.COVER[F.k[F.ci(ix, iy)]];
    if (cover && Math.random() < cover) return;
    const dx = P.x0[p] - ix, dy = P.y0[p] - iy, dd = Math.hypot(dx, dy) || 1, fb = S.f[best], cfb = Math.cos(fb), sfb = Math.sin(fb);
    const c = (dx * cfb + dy * sfb) / dd, rs = (cfb * dy - sfb * dx) / dd;
    let D = Wt.arm * (P.ap[p] ? 0.5 : 1);
    if (V.state !== 'rout' && (c > 0.3 || (c > -0.45 && rs < 0) || V.mode === 'schiltrom')) D += Wt.shield * (V.mode === 'shieldwall' ? 1.5 : 1);
    const pk = clamp(R.missileBase * Math.pow(R.missileStep, P.att[p] - D), 0.02, 0.92);
    if (Math.random() < pk) this.hurt(best, this.units[P.unit[p]]);
  };

  // ---------------------------------------------------------------- morale and fatigue, four times a second
  BP.moraleStep = function (dtm) {
    const t = this.t, F = this.F;
    for (const s of this.sides) {
      let active = 0;
      for (const U of this.units) if (U.side === s.i && U.fighting()) active += U.n;
      if (!s.broken && t > 5 && active < s.men0 * 0.3) {
        s.broken = true;
        this.ev(s.i, 'Your army is breaking!', 'bad');
        this.ev(1 - s.i, 'The enemy army is breaking!', 'good');
      }
    }
    for (const U of this.units) {
      if (!U.onField()) continue;
      const d = U.d;
      // fatigue
      const load = d.load * KT.TIRE[F.kindAt(U.cx, U.cy)];
      let E = U.energy;
      if (U.state === 'rout') E -= 0.008 * load * dtm;
      else if (U.engaged) E -= 0.0055 * load * dtm;
      else if (U.moving && U.runNow) E -= 0.011 * load * dtm;
      else if (U.moving) E += (U.speedCap < Infinity || U.vmax < U.d.walk * 0.6 ? 0.004 : -0.0004 * load) * dtm; // a march barely tires; a slow shuffle rests
      else E += 0.012 * dtm;
      U.energy = clamp(E, 0, 1);
      U.fat = E > 0.75 ? 0 : E > 0.5 ? 1 : E > 0.3 ? 2 : E > 0.12 ? 3 : 4;
      // morale
      if (U.lostTick) {
        const share = U.lostTick / U.men0;
        U.morale -= share * R.lossWeight * d.lossMul;
        U.recent += share; U.calm = 0; U.lostTick = 0;
      } else U.calm += dtm;
      U.recent *= Math.exp(-dtm / 8);
      if (U.hitsFlank || U.hitsRear) {
        const k = 1 / Math.max(6, U.n * 0.05);
        U.morale -= (Math.min(1, U.hitsFlank * k) * 1.6 + Math.min(1, U.hitsRear * k) * 3.4) * dtm * d.lossMul;
        U.hitsFlank = 0; U.hitsRear = 0;
      }
      if (this.sides[U.side].broken) U.morale -= 2.2 * dtm;
      if (U.engaged) {
        let foeMen = 0;
        for (const V of U.nearFoes) if (V.fighting()) foeMen += V.n;
        const ratio = foeMen / Math.max(1, U.n);
        if (ratio > 1.6) U.morale -= Math.min(2, ratio - 1.6) * 0.8 * dtm;
      }
      if (!U.engaged && U.calm > 6 && U.state !== 'rout' && U.morale < d.m0) U.morale = Math.min(d.m0, U.morale + 1.2 * dtm);
      const eff = this.effMorale(U);
      U.eff = eff;
      if (U.state === 'rout') this.routStep(U, dtm);
      else if (eff < R.rout) this.rout(U);
      else if (U.state === 'waver' && eff >= R.steady) U.state = 'ok';
      else if (U.state === 'ok' && eff < R.waver) { U.state = 'waver'; this.ev(U.side, `${U.T.name} are wavering.`, 'warn', [U.cx, U.cy]); }
    }
  };
  BP.genNear = function (U) {
    const G = this.sides[U.side].general;
    return !!(G && G !== U && !this.sides[U.side].genDead && G.fighting() && Math.hypot(G.cx - U.cx, G.cy - U.cy) < R.genRange);
  };
  BP.effMorale = function (U) {
    return U.morale - U.recent * R.recentWeight + (this.genNear(U) ? R.genBonus : 0) + (U.isGen && !this.sides[U.side].genDead ? 6 : 0) - FAT_MOR[U.fat];
  };
  BP.rout = function (U) {
    U.state = 'rout'; U.routs++; U.routStart = this.t; U.safeT = 0;
    U.order = null; U.path = null; U.queue.length = 0; U.missT = null; U.mode = 'line'; U.chargeT = 0; U.colFiles = 0;
    if (U.routs >= 3 || U.n < U.men0 * 0.15) U.shattered = true;
    this.fleeDir(U);
    for (const V of this.units) {
      if (!V.onField() || V === U) continue;
      const dist = Math.hypot(V.cx - U.cx, V.cy - U.cy);
      if (V.side === U.side && dist < 180) V.morale -= 6 * V.d.lossMul;
      else if (V.side !== U.side && V.foe === U) V.morale += 5;
    }
    this.ev(U.side, `${U.T.name} are fleeing!`, 'bad', [U.cx, U.cy]);
    if (this.sees(1 - U.side, U)) this.ev(1 - U.side, `Enemy ${U.T.name} are routing!`, 'good', [U.cx, U.cy]);
  };
  BP.fleeDir = function (U) {
    let ax = 0, ay = 0;
    for (const V of this.units) {
      if (V.side === U.side || !V.fighting()) continue;
      const dx = U.cx - V.cx, dy = U.cy - V.cy, d2 = dx * dx + dy * dy;
      if (d2 > 200 * 200) continue;
      const w = 1 / (Math.sqrt(d2) + 20);
      ax += dx * w; ay += dy * w;
    }
    const L = Math.hypot(ax, ay);
    let fx = 0, fy = U.side === 0 ? 1 : -1;
    if (L > 0) { fx += (ax / L) * 1.3; fy += (ay / L) * 1.3; }
    const M = Math.hypot(fx, fy) || 1;
    U.fleeX = fx / M; U.fleeY = fy / M;
  };
  BP.routStep = function (U, dtm) {
    this.fleeDir(U);
    let safe = true;
    for (const V of this.units) if (V.side !== U.side && V.fighting() && gap(U, V) < 90) { safe = false; break; }
    U.safeT = safe ? U.safeT + dtm : 0;
    if (safe) U.morale += 1.5 * dtm;
    if (!U.shattered && U.safeT > 10 && U.morale >= R.rally && this.t - U.routStart > 15) {
      U.state = 'ok'; U.morale = R.rally; U.recent = 0;
      U.ax = U.cx; U.ay = U.cy;
      let tx = U.cx, ty = U.side === 0 ? 0 : this.H, best = Infinity;
      for (const V of this.units) if (V.side !== U.side && V.fighting() && this.sees(U.side, V)) { const dd = Math.hypot(V.cx - U.cx, V.cy - U.cy); if (dd < best) { best = dd; tx = V.cx; ty = V.cy; } }
      U.setFace(Math.atan2(ty - U.cy, tx - U.cx));
      U.reform(this);
      this.ev(U.side, `${U.T.name} have rallied.`, 'good', [U.cx, U.cy]);
    }
  };

  BP.checkEnd = function () {
    if (this.result) return;
    const f = [0, 0];
    for (const U of this.units) if (U.fighting()) f[U.side] += U.n;
    if (f[0] && f[1]) return;
    const winner = f[0] ? 0 : f[1] ? 1 : -1;
    this.result = { winner, t: this.t };
    this.ev(-1, winner < 0 ? 'Both armies have left the field.' : '', 'end');
  };

  // ---------------------------------------------------------------- sight and the fog of war
  // Sight lines are cast over a coarse grid. Higher ground sees over lower; forest canopy blocks the view, so the
  // inside of a wood stays hidden. Men who hide well vanish in woods unless someone is close, and fighting or
  // shooting gives a unit away to anyone within earshot.
  BP.initVision = function () {
    // a sight grid of cells about 12 m across, whatever the size of the field
    const F = this.F, f = Math.max(2, Math.round(12 / F.cs)), nx = Math.ceil(F.nx / f), ny = Math.ceil(F.ny / f), N = nx * ny;
    this.vnx = nx; this.vny = ny; this.vcs = F.cs * f;
    this.vh = new Float32Array(N); this.vt = new Float32Array(N); this.vk = new Uint8Array(N);
    for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) {
      let h = 0, c = 0, tall = 0, forest = 0;
      for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
        const cx = gx * f + dx, cy = gy * f + dy;
        if (cx >= F.nx || cy >= F.ny) continue;
        const i = cy * F.nx + cx;
        h += F.h[i]; c++; tall += KT.TALL[F.k[i]]; if (F.k[i] === K.FOREST) forest++;
      }
      const i = gy * nx + gx;
      this.vh[i] = h / c; this.vt[i] = tall / c; this.vk[i] = forest * 2 >= c ? 1 : 0;
    }
    this.vis = [new Int32Array(N), new Int32Array(N)];
    this.seen = [new Uint8Array(N), new Uint8Array(N)];
    this.vstamp = [0, 0];
    this.visT = 0; this.visSide = 0;
    this._dirs = {};
  };
  BP.vcell = function (x, y) {
    const cx = clamp((x / this.vcs) | 0, 0, this.vnx - 1), cy = clamp((y / this.vcs) | 0, 0, this.vny - 1);
    return cy * this.vnx + cx;
  };
  BP.visibleAt = function (side, x, y) { return this.fog === 0 || this.vis[side][this.vcell(x, y)] === this.vstamp[side]; };
  BP.cast = function (side, px, py, eye, Rm, inForest) {
    const cs = this.vcs, nx = this.vnx, ny = this.vny, vh = this.vh, vt = this.vt, vis = this.vis[side], seen = this.seen[side], stamp = this.vstamp[side];
    const Rc = Rm / cs, N = Math.max(32, Math.ceil(TAU * Rc * 1.1));
    let dirs = this._dirs[N];
    if (!dirs) { dirs = this._dirs[N] = new Float32Array(2 * N); for (let r = 0; r < N; r++) { dirs[2 * r] = Math.cos((r / N) * TAU); dirs[2 * r + 1] = Math.sin((r / N) * TAU); } }
    const ox = px / cs, oy = py / cs;
    const c0 = clamp(oy | 0, 0, ny - 1) * nx + clamp(ox | 0, 0, nx - 1);
    vis[c0] = stamp; seen[c0] = 1;
    for (let r = 0; r < N; r++) {
      const dx = dirs[2 * r], dy = dirs[2 * r + 1];
      let maxS = -1e9, run = 0;
      for (let k = 1; k <= Rc; k++) {
        const fx = ox + dx * k, fy = oy + dy * k;
        if (fx < 0 || fy < 0 || fx >= nx || fy >= ny) break;
        const c = (fy | 0) * nx + (fx | 0), dist = k * cs, g = vh[c];
        if ((g + 1.8 - eye) / dist >= maxS) { vis[c] = stamp; seen[c] = 1; }
        const tall = vt[c], close = inForest && dist < 32;
        const sb = (g + (close ? 0 : tall) - eye) / dist;
        if (sb > maxS) maxS = sb;
        if (tall > 6 && !close) { if (++run > 1 && eye < g + tall + 8) break; } else run = 0;
      }
    }
  };
  BP.computeVision = function (side) {
    if (this.fog === 0) { for (const V of this.units) V.vis[side] = true; return; }
    this.vstamp[side]++;
    const F = this.F, pts = [];
    for (const U of this.units) {
      if (U.side !== side || !U.onField()) continue;
      const d = U.d;
      const g = F.heightAt(U.cx, U.cy), eye = g + d.eye;
      const inForest = F.kindAt(U.cx, U.cy) === K.FOREST;
      const Rm = inForest ? 110 : d.sight + clamp((g - F.hmean) * 3, 0, 220);
      pts.push([U.cx, U.cy, eye, Rm, inForest]);
      if (U.width > 70 && U.mode !== 'schiltrom') {
        const hw = U.width / 2, fx = U.cosF * U.depth * 0.5, fy = U.sinF * U.depth * 0.5;
        for (const sgn of [-1, 1]) {
          const x = U.ax - U.sinF * hw * sgn + fx, y = U.ay + U.cosF * hw * sgn + fy;
          const gg = F.heightAt(x, y);
          pts.push([x, y, gg + d.eye, inForest ? 110 : d.sight + clamp((gg - F.hmean) * 3, 0, 220), F.kindAt(x, y) === K.FOREST]);
        }
      }
    }
    // men standing close together see much the same: one look serves them all
    const done = [];
    const merge = Math.max(this.vcs * 1.5, 22);
    pts.sort((a, b) => b[3] - a[3] || b[2] - a[2]);
    for (const p of pts) {
      if (done.some((q) => Math.abs(q[0] - p[0]) < merge && Math.abs(q[1] - p[1]) < merge && q[2] >= p[2] - 1.5 && q[3] >= p[3] - 20)) continue;
      done.push(p);
      this.cast(side, p[0], p[1], p[2], p[3], p[4]);
    }
    const stamp = this.vstamp[side], vis = this.vis[side], S = this.S, t = this.t;
    const own = this.units.filter((U) => U.side === side && U.onField());
    for (const V of this.units) {
      if (V.side === side) continue;
      if (!V.onField()) { V.vis[side] = false; continue; }
      let seen = vis[this.vcell(V.cx, V.cy)] === stamp;
      for (let q = 0; q < 10 && !seen; q++) {
        const i = V.list[(((q + 0.5) / 10) * V.n) | 0];
        if (S.alive[i] && vis[this.vcell(S.x[i], S.y[i])] === stamp) seen = true;
      }
      const loud = t - V.revealT < 4 || V.engaged;
      if (!seen && loud) seen = own.some((U) => Math.hypot(U.cx - V.cx, U.cy - V.cy) < 280);
      if (seen && V.T.hide && !loud) {
        const k = F.kindAt(V.cx, V.cy);
        if (k === K.FOREST || (k === K.SCRUB && V.T.hide >= 2)) {
          const close = k === K.FOREST ? 45 : 75;
          if (!own.some((U) => gap(U, V) < close)) seen = false;
        }
      }
      const was = V.vis[side];
      V.vis[side] = seen;
      if (seen) {
        V.ghost[side] = null;
        if (!V.spotted[side]) { V.spotted[side] = true; if (this.phase === 'battle') this.spotEvent(side, V); }
      } else if (was && this.phase === 'battle') V.ghost[side] = { x: V.cx, y: V.cy, face: V.face, w: V.width, d: V.depth, n: V.n, t };
    }
  };
  BP.spotEvent = function (side, V) {
    let mx = 0, my = 0, c = 0;
    for (const U of this.units) if (U.side === side && U.onField()) { mx += U.cx; my += U.cy; c++; }
    if (!c) return;
    mx /= c; my /= c;
    // left/right as seen by an army facing the enemy's edge
    const fwdY = side === 0 ? -1 : 1, rx = V.cx - mx, ry = V.cy - my;
    const ahead = ry * fwdY, lateral = side === 0 ? rx : -rx;
    let where = 'ahead';
    if (Math.abs(lateral) > Math.abs(ahead) * 0.8) where = lateral < 0 ? 'on your left' : 'on your right';
    else if (ahead < 0) where = 'behind your lines';
    const what = V.T.mounted ? 'cavalry' : V.T.mis ? 'missile troops' : 'infantry';
    const key = what + where;
    if (this._lastSpot && this._lastSpot.key === key && this.t - this._lastSpot.t < 8) return;
    this._lastSpot = { key, t: this.t };
    this.ev(side, `Enemy ${what} sighted ${where}.`, 'spot', [V.cx, V.cy]);
  };

  // ---------------------------------------------------------------- queries for the interface and the computer
  BP.unitAt = function (x, y, r, filter) {
    const S = this.S;
    let best = null, bd = r * r;
    for (const U of this.units) {
      if (!U.onField() || (filter && !filter(U))) continue;
      if (x < U.minx - r || x > U.maxx + r || y < U.miny - r || y > U.maxy + r) continue;
      for (let k = 0; k < U.n; k++) {
        const i = U.list[k]; if (!S.alive[i]) continue;
        const dx = S.x[i] - x, dy = S.y[i] - y, d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = U; }
      }
    }
    return best;
  };
  BP.strength = function (side) {
    let s = 0;
    for (const U of this.units) if (U.side === side && U.fighting()) s += U.n * (U.T.cost || 300) / U.men0;
    return s;
  };
})(typeof window !== 'undefined' ? window : this);
