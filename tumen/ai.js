/* Tümen — deployment and the computer general. The computer sees only what its own men see (the same fog of war as
   the player) and commands through the same orders. Plain JS with no DOM access. */
(function (root) {
  'use strict';
  const TM = root.TM;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const gap = TM.gap, angDiff = TM.angDiff;

  // ---------------------------------------------------------------- deployment
  // The classic order of battle: a screen of missiles in front, the foot in the centre with spears at its ends,
  // horse on the wings, the general behind, and whatever does not fit the line held back as a reserve.
  TM.autoDeploy = function (B, side) {
    const F = B.F, z = F.zones[side], face = z.face, fx = Math.cos(face), fy = Math.sin(face), rx = -fy, ry = fx;
    const cx = (z.x0 + z.x1) / 2, cy = (z.y0 + z.y1) / 2, depth = (z.y1 - z.y0), cap = (z.x1 - z.x0) * 0.94;
    const us = B.units.filter((U) => U.side === side && U.fighting());
    us.forEach((U) => { U.colFiles = 0; U.layout(); });
    const by = (c) => us.filter((U) => U.T.cls === c);
    const spear = by('spear'), inf = by('inf'), missile = by('missile'), gen = by('gen');
    const heavy = us.filter((U) => U.T.cls === 'cav' && U.T.mount !== 'light'), light = us.filter((U) => U.T.cls === 'cav' && U.T.mount === 'light'), ha = by('ha');
    const gapW = (U) => Math.max(4, U.width * 0.08);
    const rowWidth = (row) => row.reduce((s, U) => s + U.width + gapW(U), 0);
    // fill a row up to the zone width; what does not fit spills to the next row
    const fit = (list, room) => { const row = [], rest = []; let w = 0; list.forEach((U) => { if (w + U.width + gapW(U) <= room || !row.length) { row.push(U); w += U.width + gapW(U); } else rest.push(U); }); return [row, rest]; };
    // main line: half the spears, the shock foot, the other half of the spears; horse at both ends
    const half = Math.ceil(spear.length / 2);
    let mainFoot = spear.slice(0, half).concat(inf, spear.slice(half));
    const wings = heavy.concat(light, ha);
    const left = [], right = [];
    wings.forEach((U, i) => (i % 2 ? right : left).push(U));
    let [main, reserve] = fit(mainFoot, cap - rowWidth(left) - rowWidth(right));
    const [screen, screenRest] = fit(missile, cap);
    const rows = [];
    rows.push(screen);
    rows.push(left.slice().reverse().concat(main, right));
    let back = screenRest.concat(reserve);
    while (back.length) { const [r, rest] = fit(back, cap); rows.push(r); back = rest; }
    rows.push(gen);
    // lay the rows from the front edge of the zone backwards
    let off = depth / 2 - 6;
    rows.forEach((row) => {
      if (!row.length) return;
      const d = Math.max(...row.map((U) => U.depth));
      off -= d / 2;
      const w = rowWidth(row);
      let s = -w / 2;
      row.forEach((U) => {
        s += gapW(U) / 2 + U.width / 2;
        let x = cx + rx * s + fx * off, y = cy + ry * s + fy * off;
        [x, y] = F.clampToZone(side, x, y, Math.min(20, U.depth / 2 + 2));
        B.place(U, x, y, face);
        s += U.width / 2 + gapW(U) / 2;
      });
      off -= d / 2 + 14;
      if (off < -depth / 2 + 10) off = -depth / 2 + 10;
    });
  };

  // ---------------------------------------------------------------- the computer general
  const LEVEL = {
    easy: { every: 1.6, flank: false, forms: false, cycle: false, guardGen: false },
    normal: { every: 0.9, flank: true, forms: true, cycle: false, guardGen: true },
    hard: { every: 0.5, flank: true, forms: true, cycle: true, guardGen: true },
  };
  function AI(B, side, level) {
    this.B = B; this.side = side; this.lv = LEVEL[level] || LEVEL.normal; this.level = level;
    this.next = 0; this.plan = null; this.planT = 0; this.mem = new Map(); this.lastContact = 0; this.advanceT = 0;
  }
  TM.AI = AI;
  const AP = AI.prototype;
  AP.deploy = function () {
    TM.autoDeploy(this.B, this.side);
    this.B.units.forEach((U) => {
      if (U.side !== this.side) return;
      if (U.T.mis && !U.T.mounted) U.skirm = true;
    });
  };
  // the fords and bridges between the armies, found once: clusters of crossable water no wider than a crossing
  AP.crossings = function () {
    if (this._cross) return this._cross;
    const F = this.B.F, K = TM.K, out = [];
    const step = Math.max(1, Math.round(6 / F.cs));
    for (let cy = 0; cy < F.ny; cy += step) for (let cx = 0; cx < F.nx; cx += step) {
      const k = F.k[cy * F.nx + cx];
      if (k !== K.FORD && k !== K.BRIDGE) continue;
      const x = (cx + 0.5) * F.cs, y = (cy + 0.5) * F.cs;
      let c = out.find((o) => Math.hypot(o.sx / o.n - x, o.sy / o.n - y) < 70);
      if (!c) { c = { sx: 0, sy: 0, n: 0, x0: x, x1: x, y0: y, y1: y }; out.push(c); }
      c.sx += x; c.sy += y; c.n++;
      c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y);
    }
    // long fordable streams are not crossings: anywhere will do
    this._cross = out.filter((c) => c.x1 - c.x0 < 160 && c.y1 - c.y0 < 160).map((c) => ({ x: c.sx / c.n, y: c.sy / c.n }));
    return this._cross;
  };
  // how many of our units are bound for each crossing right now
  AP.crossLoad = function () {
    const load = {};
    this.mem.forEach((r, id) => { const U = this.B.units[id]; if (r.cross != null && U.fighting() && this.B.t - r.crossT < 60) load[r.cross] = (load[r.cross] || 0) + 1; });
    return load;
  };
  // the least crowded sensible crossing from U to (x, y), or null when dry ground joins them
  AP.pickCrossing = function (U, x, y) {
    const F = this.B.F;
    if (F.lineClear(U.ax, U.ay, x, y)) return null;
    const load = this.crossLoad(), r = this.m(U);
    let best = null, bs = Infinity;
    this.crossings().forEach((c, i) => {
      const s = Math.hypot(c.x - U.ax, c.y - U.ay) + Math.hypot(x - c.x, y - c.y) + 160 * ((load[i] || 0) - (r.cross === i ? 1 : 0));
      if (s < bs) { bs = s; best = i; }
    });
    if (best == null) return null;
    r.cross = best; r.crossT = this.B.t;
    return this.crossings()[best];
  };
  // march to (x, y), by way of a crossing if water lies between
  AP.marchTo = function (U, x, y, face, cap) {
    const c = this.pickCrossing(U, x, y);
    if (!c) { this.m(U).cross = null; return this.B.orderMove(U, x, y, face, null, false, { cap }); }
    return this.B.orderMove(U, x, y, face, null, false, { cap, via: [[c.x, c.y]] });
  };
  AP.m = function (U) { let r = this.mem.get(U.id); if (!r) { r = { t: -99, mode: null }; this.mem.set(U.id, r); } return r; };
  AP.update = function () {
    const B = this.B;
    if (B.phase !== 'battle' || B.t < this.next) return;
    this.next = B.t + this.lv.every;
    this.think();
  };

  AP.decide = function (mine, foes) {
    const B = this.B, side = this.side;
    const mys = B.strength(side), their = B.strength(1 - side);
    const share = (side2, cls) => { let a = 0, all = 0; B.units.forEach((U) => { if (U.side === side2 && U.fighting()) { all += U.n; if (U.T.cls === cls) a += U.n; } }); return all ? a / all : 0; };
    const myMis = share(side, 'missile') + share(side, 'ha'), theirMis = share(1 - side, 'missile') + share(1 - side, 'ha');
    let plan = 'attack';
    if (mys < their * 0.85) plan = 'defend';
    else if (myMis > 0.35 && myMis > theirMis + 0.05) plan = 'defend';
    else if ((B.F.preset === 'river' || B.F.preset === 'pass') && TM.rng((B.F.seed | 0) + side)() < 0.5) plan = 'defend';
    // holding the high ground, wait on it unless far stronger; facing it, go up only with an edge in numbers
    if (B.F.high === side && mys < their * 1.6) plan = 'defend';
    else if (B.F.high === 1 - side && mys < their * 1.15) plan = 'defend';
    this.plan = plan; this.planT = B.t;
  };

  AP.think = function () {
    const B = this.B, side = this.side, lv = this.lv, t = B.t;
    const mine = B.units.filter((U) => U.side === side && U.fighting());
    if (!mine.length) return;
    // what we know of the enemy: what we see, and where we last saw what we no longer do
    const foes = [];
    B.units.forEach((V) => {
      if (V.side === side || !V.onField()) return;
      if (B.sees(side, V)) foes.push({ V, x: V.cx, y: V.cy, seen: true });
      else if (V.ghost[side] && t - V.ghost[side].t < 90) foes.push({ V, x: V.ghost[side].x, y: V.ghost[side].y, seen: false });
    });
    const fighting = foes.filter((f) => f.V.state !== 'rout');
    if (!this.plan) this.decide(mine, fighting);
    // our centre and the way to the enemy
    let mx = 0, my = 0;
    mine.forEach((U) => { mx += U.cx; my += U.cy; });
    mx /= mine.length; my /= mine.length;
    let ex, ey;
    if (fighting.length) { ex = 0; ey = 0; fighting.forEach((f) => { ex += f.x; ey += f.y; }); ex /= fighting.length; ey /= fighting.length; }
    else { const z = B.F.zones[1 - side]; ex = (z.x0 + z.x1) / 2; ey = (z.y0 + z.y1) / 2; }
    let dx = ex - mx, dy = ey - my;
    const dist = Math.hypot(dx, dy) || 1;
    dx /= dist; dy /= dist;
    const faceE = Math.atan2(dy, dx);
    const anyEngaged = mine.some((U) => U.engaged);
    if (anyEngaged) this.lastContact = t;
    // a defender that has waited long enough, or sees the enemy waiting too, goes over to the attack
    if (this.plan === 'defend' && t - this.planT > 150 && t - this.lastContact > 60) { this.plan = 'attack'; this.planT = t; }
    const nearestFoeDist = (U) => { let b = Infinity; fighting.forEach((f) => { const d = Math.hypot(f.x - U.cx, f.y - U.cy); if (d < b) b = d; }); return b; };
    const foot = mine.filter((U) => (U.T.cls === 'spear' || U.T.cls === 'inf' || (U.T.cls === 'missile' && !U.hasAmmo() && U.T.att >= 6)));
    const shooters = mine.filter((U) => U.T.cls === 'missile' && U.hasAmmo());
    const horse = mine.filter((U) => U.T.cls === 'cav' || (U.T.cls === 'ha' && !U.hasAmmo()));
    const ha = mine.filter((U) => U.T.cls === 'ha' && U.hasAmmo());
    const gen = mine.filter((U) => U.T.cls === 'gen');
    const lineDist = foot.length ? Math.min(...foot.map(nearestFoeDist)) : Infinity;
    const close = lineDist < 170 || anyEngaged;

    // units that have crossed go on to whom they were after
    mine.forEach((U) => {
      const r = this.m(U);
      if (r.mode === 'cross' && !U.order) { if (r.target && r.target.fighting()) { B.orderAttack(U, r.target, false, true); r.mode = 'attack'; r.t = t; } else r.mode = null; }
    });
    // ------------------------------------------------ the infantry line
    if (this.plan === 'attack' && !close) {
      // march forward together at the pace of the slowest
      if (t - this.advanceT > 9) {
        this.advanceT = t;
        const L = clamp((fighting.length ? lineDist - 110 : 220), 40, 180);
        const cap = 1.95;
        mine.forEach((U) => {
          if (U.T.cls === 'gen' || U.T.cls === 'ha' || U.engaged || (U.order && U.order.kind === 'attack')) return;
          const r = this.m(U);
          if (r.mode === 'flank' || r.mode === 'cycle') return;
          // a unit already on its way over a crossing keeps to it
          if (U.order && U.order.kind === 'move' && U.path && U.path.length > 1 && U.pi < U.path.length - 1 && r.mode === 'advance' && t - r.t < 40) return;
          this.marchTo(U, U.ax + dx * L, U.ay + dy * L, faceE, cap);
          r.t = t; r.mode = 'advance';
        });
      }
    } else if (close) {
      const assigned = new Map();
      const sorted = foot.slice().sort((a, b) => (-a.cy * dx + a.cx * dy) - (-b.cy * dx + b.cx * dy));
      sorted.forEach((U) => {
        if (U.engaged || U.state === 'rout') return;
        const o = U.order;
        if (o && o.kind === 'attack' && o.target.fighting() && t - this.m(U).t < 6) { assigned.set(o.target, (assigned.get(o.target) || 0) + 1); return; }
        if (this.m(U).mode === 'cross' && o && t - this.m(U).t < 60) return;
        if (this.plan === 'defend' && !anyEngaged) {
          // hold the line; meet anyone who comes within reach
          const f = this.pick(U, fighting, (g) => g.V.T.cls !== 'ha', (g, d) => d, 60);
          if (f) this.attack(U, f.V, false);
          return;
        }
        const f = this.pick(U, fighting, (g) => g.V.T.cls !== 'ha' || g.V.engaged, (g, d) => {
          const lat = Math.abs(-(g.y - U.cy) * dx + (g.x - U.cx) * dy);
          return d + lat * 0.6 + 45 * (assigned.get(g.V) || 0) + (g.V.engaged ? -20 : 0) + (g.V.T.cls === 'cav' && U.T.cls !== 'spear' ? 40 : 0);
        }, this.plan === 'defend' ? 160 : 600);
        if (f) { this.attack(U, f.V, false); assigned.set(f.V, (assigned.get(f.V) || 0) + 1); }
      });
    }

    // ------------------------------------------------ missiles: screen in front, then fall back behind the foot
    shooters.forEach((U) => {
      U.fire = true;
      if (U.engaged) return;
      const r = this.m(U);
      const threat = this.pick(U, fighting, (g) => !g.V.T.mis || !g.V.hasAmmo(), (g, d) => d, 75);
      if (threat && foot.length && r.mode !== 'back') {
        // behind the nearest friendly foot
        let best = null, bd = Infinity;
        foot.forEach((F2) => { const d = Math.hypot(F2.cx - U.cx, F2.cy - U.cy); if (d < bd && !F2.engaged) { bd = d; best = F2; } });
        if (best) {
          const bx = best.cx - dx * (best.depth / 2 + U.depth / 2 + 18), by = best.cy - dy * (best.depth / 2 + U.depth / 2 + 18);
          B.orderMove(U, bx, by, faceE, null, true, {});
          r.mode = 'back'; r.t = t;
          return;
        }
      }
      if (r.mode === 'back' && t - r.t > 12 && !threat) r.mode = null;
      // nothing in range for a while: walk up to shoot something that is not locked in melee
      if (!U.order && !U.canFire && t - r.t > 6 && (this.plan === 'attack' || close)) {
        const f = this.pick(U, fighting.filter((g) => g.seen), (g) => !g.V.engaged || anyEngaged, (g, d) => d + (g.V.engaged ? 200 : 0), 700);
        if (f && Math.hypot(f.x - U.cx, f.y - U.cy) > U.T.mis.range * 0.95) { B.orderAttack(U, f.V, false, false); r.t = t; }
      }
    });

    // ------------------------------------------------ horse
    horse.forEach((U) => this.horse(U, fighting, foot, anyEngaged, dx, dy, faceE));
    ha.forEach((U) => this.horseArcher(U, fighting));

    // ------------------------------------------------ the general keeps behind the centre, out of harm's way
    gen.forEach((G) => {
      if (G.engaged) return;
      const threat = this.pick(G, fighting, () => true, (g, d) => d, 70);
      const r = this.m(G);
      if (threat && lv.guardGen) {
        const ax = G.cx - threat.x, ay = G.cy - threat.y, L = Math.hypot(ax, ay) || 1;
        B.orderMove(G, G.cx + (ax / L) * 90, G.cy + (ay / L) * 90, faceE, null, true, {});
        r.t = t; return;
      }
      if (this.B.sides[1 - side].broken && fighting.length) { const f = this.pick(G, foes.filter((g) => g.V.state === 'rout'), () => true, (g, d) => d, 250); if (f) { this.attack(G, f.V, true); return; } }
      if (foot.length && t - r.t > 5) {
        let fx2 = 0, fy2 = 0;
        foot.forEach((F2) => { fx2 += F2.cx; fy2 += F2.cy; });
        fx2 /= foot.length; fy2 /= foot.length;
        const tx = fx2 - dx * 75, ty = fy2 - dy * 75;
        if (Math.hypot(tx - G.cx, ty - G.cy) > 45) { B.orderMove(G, tx, ty, faceE, null, false, {}); r.t = t; }
      }
    });

    // ------------------------------------------------ formations
    if (lv.forms) mine.forEach((U) => this.formation(U, fighting));
  };

  // the best known enemy for U by score(g, distance), within `within` metres; null if none
  AP.pick = function (U, list, ok, score, within) {
    let best = null, bs = Infinity;
    list.forEach((g) => {
      if (!ok(g)) return;
      const d = Math.hypot(g.x - U.cx, g.y - U.cy);
      if (d > within) return;
      const s = score(g, d);
      if (s < bs) { bs = s; best = g; }
    });
    return best;
  };
  AP.attack = function (U, V, run) {
    const o = U.order, r = this.m(U), B = this.B;
    if (o && o.kind === 'attack' && o.target === V) return;
    // across water: over a crossing first, then at them
    if (r.mode === 'cross' && r.target === V && o && o.kind === 'move') return;
    const c = U.T.cls !== 'ha' ? this.pickCrossing(U, V.cx, V.cy) : null;
    if (c && Math.hypot(c.x - U.cx, c.y - U.cy) > 30) {
      const dx = V.cx - c.x, dy = V.cy - c.y, L = Math.hypot(dx, dy) || 1;
      if (B.orderMove(U, c.x + (dx / L) * 35, c.y + (dy / L) * 35, Math.atan2(dy, dx), null, run, { via: [[c.x, c.y]] })) { r.t = B.t; r.mode = 'cross'; r.target = V; return; }
    }
    B.orderAttack(U, V, run, true);
    r.t = B.t; r.mode = 'attack'; r.target = V;
  };

  // shock horse: guard the wings, then ride round to hit engaged enemies in the back, ride down archers, chase
  AP.horse = function (U, fighting, foot, anyEngaged, dx, dy, faceE) {
    const B = this.B, t = B.t, lv = this.lv, r = this.m(U);
    if (U.state === 'rout') return;
    const heavy = U.T.mount !== 'light';
    // pull out of a losing scrum with braced spears, or to charge again
    if (U.engaged && U.foe) {
      const V = U.foe;
      const badMatch = V.d.braces && V.fighting() && !V.engaged;
      if ((badMatch && U.lost > U.men0 * 0.12) || (lv.cycle && heavy && t - r.t > 12 && V.fighting() && !V.T.mounted && U.chargeT <= 0 && r.mode === 'attack')) {
        const ax = U.cx - V.cx, ay = U.cy - V.cy, L = Math.hypot(ax, ay) || 1;
        B.orderMove(U, U.cx + (ax / L) * 90, U.cy + (ay / L) * 90, Math.atan2(-ay, -ax), null, true, {});
        r.mode = 'cycle'; r.t = t; r.target = badMatch ? null : V;
      }
      return;
    }
    if (r.mode === 'cycle') {
      if (U.order) return;
      if (r.target && r.target.fighting()) { this.attack(U, r.target, true); return; }
      r.mode = null;
    }
    if (r.mode === 'flank') {
      if (U.order && U.order.kind === 'move' && r.target && r.target.fighting()) return;
      if (r.target && r.target.fighting()) { if (lv.forms && U.d.forms.indexOf('wedge') >= 0 && !r.target.T.mounted) B.setMode(U, 'wedge'); this.attack(U, r.target, true); return; }
      r.mode = null;
    }
    if (U.order && U.order.kind === 'attack' && U.order.target.fighting() && t - r.t < 8) return;
    // enemy horse threatening our flanks or archers
    const raider = this.pick(U, fighting, (g) => g.seen && g.V.T.mounted && g.V.T.cls !== 'gen' && !(heavy === false && g.V.T.mount === 'heavy'), (g, d) => d, anyEngaged ? 220 : 280);
    if (raider) { this.attack(U, raider.V, true); return; }
    // archers in the open
    const soft = this.pick(U, fighting, (g) => g.seen && g.V.T.cls === 'missile' && !fighting.some((h) => h.V.d.braces && !h.V.engaged && Math.hypot(h.x - g.x, h.y - g.y) < 45), (g, d) => d, anyEngaged ? 600 : 260);
    if (soft) { this.attack(U, soft.V, true); return; }
    if (anyEngaged) {
      // ride round the end of the scrum and hit an engaged enemy from behind
      const tgt = this.pick(U, fighting, (g) => g.seen && g.V.engaged && !g.V.T.mounted, (g, d) => d + (g.V.d.braces ? 60 : 0), 900);
      if (tgt) {
        const V = tgt.V;
        if (!lv.flank) { this.attack(U, V, true); return; }
        const vx = Math.cos(V.face), vy = Math.sin(V.face), rx = -vy, ry = vx;
        const rel = (U.cx - V.cx) * rx + (U.cy - V.cy) * ry, sgn = rel >= 0 ? 1 : -1;
        const ahead = (U.cx - V.cx) * vx + (U.cy - V.cy) * vy;
        const rearX = V.cx - vx * (V.depth / 2 + 45), rearY = V.cy - vy * (V.depth / 2 + 45);
        const via = ahead > -V.depth ? [[V.cx + rx * sgn * (V.width / 2 + 60) - vx * 10, V.cy + ry * sgn * (V.width / 2 + 60) - vy * 10]] : [];
        if (B.orderMove(U, rearX, rearY, V.face, null, true, { via })) { r.mode = 'flank'; r.target = V; r.t = t; return; }
        this.attack(U, V, true);
        return;
      }
    }
    // chase the beaten
    const fleeing = [];
    B.units.forEach((V) => { if (V.side !== U.side && V.state === 'rout' && V.onField() && B.sees(U.side, V)) fleeing.push({ V, x: V.cx, y: V.cy, seen: true }); });
    const ch = this.pick(U, fleeing, () => true, (g, d) => d, anyEngaged ? 250 : 400);
    if (ch) { this.attack(U, ch.V, true); return; }
  };

  // horse archers: keep at bow range from slow enemies, shoot, never get caught
  AP.horseArcher = function (U, fighting) {
    const B = this.B, t = B.t, r = this.m(U);
    U.skirm = true; U.fire = true;
    if (U.engaged || (U.order && t - r.t < 4)) return;
    const prey = this.pick(U, fighting, (g) => g.seen && !g.V.T.mounted, (g, d) => d, 900);
    if (!prey) return;
    const range = U.T.mis.range * 0.85;
    const ax = U.cx - prey.x, ay = U.cy - prey.y, L = Math.hypot(ax, ay) || 1;
    if (Math.abs(L - range) < 25) return;
    // swing round towards the enemy's flank as we close
    const side = ((U.id * 7) % 2) ? 1 : -1, sw = 0.35 * side;
    const ux = ax / L, uy = ay / L, c = Math.cos(sw), s = Math.sin(sw);
    const px = prey.x + (ux * c - uy * s) * range, py = prey.y + (ux * s + uy * c) * range;
    B.orderMove(U, clamp(px, 30, B.W - 30), clamp(py, 30, B.H - 30), Math.atan2(prey.y - py, prey.x - px), null, true, { auto: true });
    r.t = t;
  };

  // spears ring up against horse, pikes lower in a wall, shields lock when holding
  AP.formation = function (U, fighting) {
    const B = this.B, forms = U.d.forms;
    if (U.state === 'rout') return;
    const cav = this.pick(U, fighting, (g) => g.seen && g.V.T.mounted && g.V.T.cls !== 'ha', (g, d) => d, 130);
    if (forms.indexOf('schiltrom') >= 0) {
      const alone = !U.engaged && !(U.order && U.order.kind === 'attack');
      if (cav && alone && U.mode !== 'schiltrom' && Math.random() < 0.6) B.setMode(U, 'schiltrom');
      else if (!cav && U.mode === 'schiltrom') B.setMode(U, 'line');
    }
    if (forms.indexOf('phalanx') >= 0 && U.mode !== 'phalanx') {
      const near = this.pick(U, fighting, (g) => g.seen, (g, d) => d, 160);
      if (near && !U.engaged) B.setMode(U, 'phalanx');
    }
    if (forms.indexOf('shieldwall') >= 0 && this.plan === 'defend' && !U.order && !U.engaged && U.mode === 'line' && !cav) B.setMode(U, 'shieldwall');
    if (U.mode === 'shieldwall' && U.order && U.order.kind === 'attack') B.setMode(U, 'line');
    if (U.mode === 'wedge' && !U.order && !U.engaged) B.setMode(U, 'line');
  };
})(typeof window !== 'undefined' ? window : this);
