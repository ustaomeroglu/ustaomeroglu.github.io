/* Tümen — the interface: the setup screen, the order dock, selection and control groups, mouse and keyboard commands,
   the battle loop and the reckoning at the end. */
(function () {
  'use strict';
  const TM = window.TM;
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const nextFrame = () => new Promise((r) => setTimeout(r, 40)); // lets the loading note paint (and works in a hidden tab)
  const PREF_KEY = 'tumen-setup-v1';
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  function load(k) { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } }

  const MULTS = [0.5, 1, 1.25, 1.875, 2.5, 4, 5, 8, 12, 16, 20, 25];
  const DEFAULTS = {
    map: 'steppe', seed: String(1000 + Math.floor(Math.random() * 9000)), size: 'battle', units: 16, mult: 2.5,
    me: { fac: 'england', doctrine: 'balanced', quality: 'standard', custom: false, build: null },
    foe: { fac: 'france', doctrine: 'balanced', quality: 'standard' },
    diff: 'normal', fog: 1, mode: 'command', pace: 'real', turnLen: 10, adv: 0, high: 'none', edge: false, vol: 0.6, sound: true,
  };
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  const saved = load(PREF_KEY) || {};
  const App = {
    cfg: Object.assign({}, DEFAULTS, saved, { me: Object.assign({}, DEFAULTS.me, saved.me || {}), foe: Object.assign({}, DEFAULTS.foe, saved.foe || {}) }),
    B: null, R: null, ai: [null, null], side: 0,
    sel: new Set(), cg: new Map(), cgOf: new Map(), locks: new Map(), lockOf: new Map(), lockN: 0,
    gform: 'keep', speed: 1, acc: 0, last: 0, keys: new Set(), evi: 0, ended: false, endAt: 0, hover: null, hoverT: 0, inspect: null,
    cards: new Map(), lastHud: 0, lastMini: 0, lastSnd: 0, snd: { blows: 0, volleys: 0 }, touchOrders: false, slowT: 0,
  };
  window.TM.App = App;
  TM.Sfx.on = App.cfg.sound !== false;
  TM.Sfx.setVolume(App.cfg.vol == null ? 0.6 : App.cfg.vol);

  // ---------------------------------------------------------------- small helpers
  const iconSvg = (key) => `<svg viewBox="0 0 24 24" aria-hidden="true">${(TM.ICON_SRC[key] || TM.ICON_SRC.sword).map(([t, d]) => (t === 'f' ? `<path d="${d}" fill="currentColor"/>` : `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`)).join('')}</svg>`;
  const flagUrls = new Map();
  function flagUrl(fac) {
    if (!flagUrls.has(fac.id)) flagUrls.set(fac.id, TM.flagCanvas(fac, 24, 16, 3).toDataURL());
    return flagUrls.get(fac.id);
  }
  const flagImg = (fac) => `<img class="flagmark" alt="" src="${flagUrl(fac)}">`;
  const seedNum = (s) => { const n = parseInt(String(s).replace(/\D/g, ''), 10); return isFinite(n) ? n % 1000000007 : 1; };
  const FORM_NAME = { line: 'Line', shieldwall: 'Shield wall', schiltrom: 'Schiltrom', phalanx: 'Pike wall', wedge: 'Wedge' };
  const FORM_SHORT = { shieldwall: 'SW', schiltrom: 'SCH', phalanx: 'PK', wedge: 'WDG' };
  const DISC = { low: 'Low', normal: 'Normal', disciplined: 'Disciplined', impetuous: 'Impetuous' };
  const stateName = (U) => (U.state === 'rout' ? (U.shattered ? 'Shattered' : 'Routing') : U.state === 'waver' ? 'Wavering' : U.state === 'dead' ? 'Destroyed' : U.state === 'fled' ? 'Fled the field' : U.eff > 70 ? 'Eager' : U.eff > 50 ? 'Steady' : 'Shaken');

  // tooltips for anything with data-tip
  const tip = $('#uitip');
  let tipEl = null, tipT = 0;
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest('[data-tip]');
    if (el === tipEl) return;
    tipEl = el; clearTimeout(tipT); tip.hidden = true;
    if (!el || e.pointerType === 'touch') return;
    tipT = setTimeout(() => {
      tip.innerHTML = el.dataset.tip; tip.hidden = false;
      const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      let x = clamp(r.left + r.width / 2 - tw / 2, 8, innerWidth - tw - 8), y = r.top - th - 8;
      if (y < 8) y = r.bottom + 8;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    }, 380);
  });
  document.addEventListener('pointerdown', () => { clearTimeout(tipT); tip.hidden = true; tipEl = null; }, true);

  // ---------------------------------------------------------------- armies from the setup
  // the numbers handicap: the favoured side's units are that much stronger in men
  const ADV = [1, 1.25, 1.5, 2];
  const advMult = (key) => { const a = App.cfg.adv | 0; return (a > 0 && key === 'me') || (a < 0 && key === 'foe') ? ADV[Math.min(3, Math.abs(a))] : 1; };
  const highSide = () => (App.cfg.high === 'me' ? 0 : App.cfg.high === 'foe' ? 1 : null);
  function armyFor(key) {
    const c = App.cfg, a = c[key], mult = c.mult * advMult(key);
    if (key === 'me' && a.custom && a.build) {
      const fac = TM.FAC[a.fac], out = [{ type: TM.UT[fac.gen], men: TM.menFor(TM.UT[fac.gen], mult) }];
      fac.roster.forEach((id) => { for (let i = 0; i < (a.build[id] || 0); i++) out.push({ type: TM.UT[id], men: TM.menFor(TM.UT[id], mult) }); });
      return out;
    }
    return TM.buildArmy(a.fac, { units: c.units, mult, doctrine: a.doctrine, quality: a.quality, seed: seedNum(c.seed) + (key === 'me' ? 0 : 7) });
  }
  function compText(army) {
    const n = {};
    army.forEach((a) => { n[a.type.cls] = (n[a.type.cls] || 0) + 1; });
    const parts = [];
    [['gen', 'general'], ['spear', 'spear'], ['inf', 'melee foot'], ['missile', 'missile'], ['cav', 'horse'], ['ha', 'horse archers']].forEach(([k, w]) => { if (n[k]) parts.push(`${n[k]} ${w}`); });
    return `${parts.join(', ')} · <b>${fmt(TM.armyMen(army))}</b> men`;
  }

  // ---------------------------------------------------------------- setup screen
  const layer = $('#layer');
  const crestBig = `<svg width="64" height="64" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15.6" fill="#d7a646" stroke="#2a1e08" stroke-width="1.2"/><circle cx="17" cy="17" r="12.6" fill="none" stroke="#2a1e08" stroke-width="0.6" opacity="0.55"/><path d="M17 4.2l1.6 3.4h-3.2z" fill="#2a1e08"/><path d="M17 7.4V28" stroke="#2a1e08" stroke-width="1.3"/><circle cx="17" cy="9.6" r="1.6" fill="#2a1e08"/><path d="M13.4 11.2h7.2" stroke="#2a1e08" stroke-width="1.2" stroke-linecap="round"/><path d="M17 11.6c-3.4 2-4.8 5.6-4.4 10 1.5-1.9 2.9-2.7 4.4-2.7s2.9.8 4.4 2.7c.4-4.4-1-8-4.4-10z" fill="#2a1e08"/></svg>`;
  function seg(id, items, cur, attr) {
    return `<div class="seg" id="${id}" role="group">${items.map(([v, label, t]) => `<button type="button" data-${attr}="${v}" aria-pressed="${String(v) === String(cur)}"${t ? ` data-tip="${esc(t)}"` : ''}>${label}</button>`).join('')}</div>`;
  }
  function armyBox(key, label) {
    const a = App.cfg[key];
    const facs = TM.FACTIONS.map((f) => `<option value="${f.id}"${f.id === a.fac ? ' selected' : ''}>${esc(f.name)}</option>`).join('');
    const docs = TM.DOCTRINES.map((d) => [d.id, d.name]);
    if (key === 'me') docs.push(['custom', 'Custom…', 'Choose every unit yourself']);
    return `<div class="army" data-army="${key}">
      <div class="army-head"><span data-flag>${flagImg(TM.FAC[a.fac])}</span><h4>${label}</h4><select data-k="fac" aria-label="${label}: faction">${facs}</select></div>
      <div class="field"><span class="flabel">Army</span>${seg(key + '-doc', docs, a.custom ? 'custom' : a.doctrine, 'doc')}</div>
      <div class="field"><span class="flabel">Troops</span>${seg(key + '-q', TM.QUALITIES.map((q) => [q.id, q.name]), a.quality, 'q')}</div>
      <div class="comp" data-comp></div>
    </div>`;
  }
  function showSetup() {
    const c = App.cfg;
    App.paused = true;
    const maps = TM.MAPS.concat([{ id: 'random', name: 'Random', after: 'any of the above, by the seed', desc: 'One of the battlefields above, chosen by the seed.' }]);
    layer.innerHTML = `<div class="overlay"><div class="setup" role="dialog" aria-labelledby="st-h">
      <div class="setup-hero">${crestBig}<div><h1 id="st-h">Tümen</h1><p>Medieval battles from a skirmish to a hundred thousand men, seen from above. Form your lines, lock shields, ring your spears against the horse, and break the enemy before he breaks you. Unit stats are Medieval II: Total War's own.</p></div></div>
      <h3>Battlefield</h3>
      <div class="maps" id="maps">${maps.map((m) => `<button type="button" class="mapcard" data-map="${m.id}" aria-pressed="${m.id === c.map}"><canvas width="112" height="112"></canvas><b>${esc(m.name)}</b><small>${esc(m.after)}</small></button>`).join('')}</div>
      <p class="mapdesc" id="mapdesc"></p>
      <div class="field" style="max-width:320px"><label for="seed">Seed</label><div class="seedrow"><input type="text" id="seed" value="${esc(c.seed)}" inputmode="numeric" autocomplete="off"><button class="btn small" id="reroll" type="button">New seed</button></div></div>
      <div class="cols">
        <div><h3>Armies</h3>${armyBox('me', 'You')}${armyBox('foe', 'Enemy')}
          <h3>Advantage</h3>
          <div class="field"><span class="flabel">Numbers</span>${seg('adv', [[-3, 'Enemy ×2', 'Every enemy unit has twice the men of yours'], [-2, 'Enemy +50%'], [-1, 'Enemy +25%'], [0, 'Even', 'Units of the same kind have the same number of men'], [1, 'You +25%'], [2, 'You +50%'], [3, 'You ×2', 'Every one of your units has twice the men']], c.adv, 'adv')}</div>
          <div class="field"><span class="flabel">High ground</span>${seg('high', [['none', 'Neither'], ['me', 'Yours', 'You deploy on a ridge: the enemy must climb to you, and your archers shoot further down onto him'], ['foe', "The enemy's", 'The enemy holds a ridge over the field and you must take it']], c.high, 'high')}</div>
          <p class="comp">For better or worse troops on either side, set <b>Troops</b> in that army above.</p>
        </div>
        <div>
          <h3>Size of battle</h3>
          <div class="field">${seg('sizes', TM.SIZES.map((s) => [s.id, s.name]).concat([['custom', 'Custom']]), c.size, 'size')}</div>
          <div class="field"><label for="units">Units per side: <b id="units-v"></b></label><input type="range" id="units" min="3" max="60" step="1" value="${c.units}"></div>
          <div class="field"><label for="mult">Men per unit: <b id="mult-v"></b></label><input type="range" id="mult" min="0" max="${MULTS.length - 1}" step="1" value="${Math.max(0, MULTS.indexOf(c.mult))}"></div>
          <h3>How the battle runs</h3>
          <div class="field">${seg('pace', [['real', 'Real time', 'The battle runs on; pause with Space whenever you want to give orders'], ['turns', 'Turns', 'Both generals give their orders with time stopped; then the battle plays out for a set time and stops again for the next turn']], c.pace, 'pace')}</div>
          <div class="field" id="turnlen-f"${c.pace === 'turns' ? '' : ' hidden'}><span class="flabel">Each turn plays for</span>${seg('turnlen', [[5, '5 s'], [10, '10 s'], [20, '20 s'], [30, '30 s']], c.turnLen, 'tl')}</div>
          <p class="comp">You can switch between the two at any time during the battle from the top bar.</p>
          <h3>Rules</h3>
          <div class="field"><span class="flabel">Enemy general</span>${seg('diff', [['easy', 'Easy', 'Slow to react, no flanking'], ['normal', 'Normal', 'Flanks with horse and uses formations'], ['hard', 'Hard', 'Quick, flanks, rides in again and again, guards its general']], c.diff, 'diff')}</div>
          <div class="field"><span class="flabel">Fog of war</span>${seg('fog', [['0', 'Off', 'See every unit on the field'], ['1', 'Line of sight', 'You see only what your men can see; hills and woods block the view'], ['2', 'Hidden map', 'Line of sight, and ground no one has seen stays dark']], c.fog, 'fog')}</div>
          <div class="field"><span class="flabel">Your part</span>${seg('mode', [['command', 'Command', 'You command the southern army'], ['watch', 'Watch', 'The computer commands both armies']], c.mode, 'mode')}</div>

        </div>
      </div>
      <div class="setup-foot"><span class="estimate" id="est"></span><button class="btn ghost" id="st-help" type="button">Controls</button><button class="btn primary" id="st-go" type="button">Start battle</button></div>
    </div></div>`;
    const root = layer.firstElementChild;
    const refresh = () => {
      const c2 = App.cfg;
      $('#units-v').textContent = c2.units;
      $('#mult-v').textContent = `${fmt(Math.round(60 * c2.mult))} foot, ${fmt(Math.round(32 * c2.mult))} horse`;
      const m = maps.find((x) => x.id === c2.map) || maps[0];
      $('#mapdesc').textContent = m.desc || '';
      let total = 0;
      const menOf = {};
      ['me', 'foe'].forEach((k) => {
        const box = root.querySelector(`[data-army="${k}"]`), army = armyFor(k);
        total += TM.armyMen(army); menOf[k] = TM.armyMen(army);
        box.querySelector('[data-comp]').innerHTML = compText(army);
        box.querySelector('[data-flag]').innerHTML = flagImg(TM.FAC[c2[k].fac]);
      });
      const W = TM.fieldSize(total);
      $('#est').innerHTML = `<b>${fmt(menOf.me)}</b> of yours against <b>${fmt(menOf.foe)}</b>, on a field <b>${fmt(W)}</b> m across.`;
      store(PREF_KEY, c2);
    };
    const press = (el, attr, v) => el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === String(v))));
    // map previews, drawn one by one so the screen opens at once
    const paintPreviews = () => {
      const seed = seedNum(App.cfg.seed);
      const cards = [...root.querySelectorAll('.mapcard')];
      let i = 0;
      const next = () => {
        if (i >= cards.length || !root.isConnected) return;
        const card = cards[i++];
        const F = TM.makeField(card.dataset.map, seed, 1600, 112, { high: highSide() });
        TM.paintPreview(F, card.querySelector('canvas'));
        setTimeout(next, 0);
      };
      next();
    };
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const c2 = App.cfg;
      if (b.dataset.map) { c2.map = b.dataset.map; root.querySelectorAll('.mapcard').forEach((m) => m.setAttribute('aria-pressed', String(m === b))); refresh(); return; }
      if (b.id === 'reroll') { c2.seed = String(1000 + Math.floor(Math.random() * 90000)); $('#seed').value = c2.seed; paintPreviews(); refresh(); return; }
      if (b.dataset.size) {
        c2.size = b.dataset.size; press($('#sizes'), 'size', c2.size);
        const S = TM.SIZES.find((s) => s.id === c2.size);
        if (S) { c2.units = S.units; c2.mult = S.mult; $('#units').value = S.units; $('#mult').value = MULTS.indexOf(S.mult); if (c2.me.custom) c2.me.custom = false, press($('#me-doc'), 'doc', c2.me.doctrine); }
        refresh(); return;
      }
      const box = b.closest('[data-army]');
      if (box && b.dataset.doc) {
        const k = box.dataset.army;
        if (b.dataset.doc === 'custom') { openBuilder(() => { press($('#me-doc'), 'doc', App.cfg.me.custom ? 'custom' : App.cfg.me.doctrine); refresh(); }); return; }
        c2[k].doctrine = b.dataset.doc; c2[k].custom = false; press(box.querySelector('.seg'), 'doc', b.dataset.doc); refresh(); return;
      }
      if (box && b.dataset.q) { const k = box.dataset.army; c2[k].quality = b.dataset.q; press(b.parentElement, 'q', b.dataset.q); refresh(); return; }
      if (b.dataset.diff) { c2.diff = b.dataset.diff; press($('#diff'), 'diff', c2.diff); refresh(); return; }
      if (b.dataset.fog) { c2.fog = +b.dataset.fog; press($('#fog'), 'fog', c2.fog); refresh(); return; }
      if (b.dataset.mode) { c2.mode = b.dataset.mode; press($('#mode'), 'mode', c2.mode); refresh(); return; }
      if (b.dataset.pace) { c2.pace = b.dataset.pace; press($('#pace'), 'pace', c2.pace); $('#turnlen-f').hidden = c2.pace !== 'turns'; refresh(); return; }
      if (b.dataset.tl) { c2.turnLen = +b.dataset.tl; press($('#turnlen'), 'tl', c2.turnLen); refresh(); return; }
      if (b.dataset.adv != null) { c2.adv = +b.dataset.adv; press($('#adv'), 'adv', c2.adv); refresh(); return; }
      if (b.dataset.high) { c2.high = b.dataset.high; press($('#high'), 'high', c2.high); paintPreviews(); refresh(); return; }
      if (b.id === 'st-help') { showHelp(showSetup); return; }
      if (b.id === 'st-go') { startBattle(); }
    });
    root.addEventListener('change', (e) => {
      const s = e.target.closest('select[data-k="fac"]');
      if (!s) return;
      const k = s.closest('[data-army]').dataset.army;
      App.cfg[k].fac = s.value;
      if (k === 'me') { App.cfg.me.build = null; if (App.cfg.me.custom) { App.cfg.me.custom = false; press($('#me-doc'), 'doc', App.cfg.me.doctrine); } }
      refresh();
    });
    $('#seed').addEventListener('change', (e) => { App.cfg.seed = e.target.value.trim() || '1'; paintPreviews(); refresh(); });
    $('#units').addEventListener('input', (e) => { App.cfg.units = +e.target.value; App.cfg.size = 'custom'; press($('#sizes'), 'size', 'custom'); refresh(); });
    $('#mult').addEventListener('input', (e) => { App.cfg.mult = MULTS[+e.target.value]; App.cfg.size = 'custom'; press($('#sizes'), 'size', 'custom'); refresh(); });
    refresh();
    paintPreviews();
    $('#st-go').focus();
  }

  // the army builder: pick each unit of your army
  function openBuilder(done) {
    const c = App.cfg, fac = TM.FAC[c.me.fac];
    const build = Object.assign({}, c.me.build || {});
    if (!c.me.build) armyFor('me').forEach((a) => { if (a.type.cls !== 'gen') build[a.type.id] = (build[a.type.id] || 0) + 1; });
    const box = document.createElement('div');
    box.className = 'overlay';
    box.style.zIndex = 30;
    const row = (T) => `<div class="brow" data-id="${T.id}"><span class="ic" style="background:${fac.color};color:${fac.alt}">${iconSvg(T.icon)}</span>
      <span class="nm"><b>${esc(T.name)}</b><small>${esc(TM.CLASS_NAME[T.cls])} · atk ${T.att}${T.chg ? ' chg ' + T.chg : ''}${T.mis ? ' · bow ' + T.mis.att + ' / ' + T.mis.range + ' m' : ''} · def ${T.arm + T.skill + T.shield}</small></span>
      <span class="men">${fmt(TM.menFor(T, c.mult))} men</span>
      <span class="stepper"><button type="button" data-d="-1" aria-label="One fewer">−</button><output>${build[T.id] || 0}</output><button type="button" data-d="1" aria-label="One more">+</button></span></div>`;
    const sum = () => { let n = 1, men = TM.menFor(TM.UT[fac.gen], c.mult); fac.roster.forEach((id) => { n += build[id] || 0; men += (build[id] || 0) * TM.menFor(TM.UT[id], c.mult); }); return [n, men]; };
    box.innerHTML = `<div class="modal wide" role="dialog" aria-labelledby="bd-h"><h2 id="bd-h">${esc(fac.name)}: your army</h2>
      <p class="lead">Your general and his bodyguard always ride with you. Add the rest unit by unit; each holds ${fmt(Math.round(60 * c.mult))} foot or ${fmt(Math.round(32 * c.mult))} horse at this battle size.</p>
      <div class="builder">${fac.roster.map((id) => row(TM.UT[id])).join('')}</div>
      <div class="modal-actions"><span class="estimate" id="bd-sum" style="margin-right:auto"></span><button class="btn ghost" type="button" data-x="cancel">Cancel</button><button class="btn primary" type="button" data-x="ok">Use this army</button></div></div>`;
    document.body.appendChild(box);
    const upd = () => { const [n, men] = sum(); box.querySelector('#bd-sum').innerHTML = `<b>${n}</b> units · <b>${fmt(men)}</b> men`; box.querySelector('[data-x="ok"]').disabled = n < 2; };
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.d) {
        const id = b.closest('.brow').dataset.id;
        build[id] = clamp((build[id] || 0) + +b.dataset.d, 0, 40);
        b.closest('.brow').querySelector('output').textContent = build[id];
        upd(); return;
      }
      if (b.dataset.x === 'ok') { c.me.build = build; c.me.custom = true; }
      if (b.dataset.x) { box.remove(); done(); }
    });
    upd();
  }

  // ---------------------------------------------------------------- starting a battle
  async function startBattle() {
    const c = App.cfg;
    store(PREF_KEY, c);
    layer.innerHTML = `<div class="overlay"><div class="modal loading"><span class="spin"></span><p>Surveying the field and mustering the armies…</p></div></div>`;
    await nextFrame();
    const armies = [armyFor('me'), armyFor('foe')];
    const total = TM.armyMen(armies[0]) + TM.armyMen(armies[1]);
    const seed = seedNum(c.seed);
    const W = TM.fieldSize(total);
    const F = TM.makeField(c.map, seed, W, 512, { high: highSide() });
    const f0 = TM.FAC[c.me.fac], f1 = TM.FAC[c.foe.fac];
    let col1 = f1.color, alt1 = f1.alt;
    const d = (a, b) => { const x = TM.color.hex(a), y = TM.color.hex(b); return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]); };
    if (d(f0.color, f1.color) < 120) { col1 = '#7b776d'; alt1 = '#f1e8d0'; }
    const watch = c.mode === 'watch';
    const B = new TM.Battle({
      field: F, fog: c.fog,
      sides: [{ fac: f0.id, name: f0.name, color: f0.color, alt: f0.alt, ai: watch, army: armies[0] }, { fac: f1.id, name: f1.name + (f0.id === f1.id ? ' (rebels)' : ''), color: col1, alt: alt1, ai: true, army: armies[1] }],
    });
    App.B = B; App.side = watch ? -1 : 0;
    App.ai = [watch ? new TM.AI(B, 0, c.diff) : null, new TM.AI(B, 1, c.diff)];
    App.ai[1].deploy();
    if (App.ai[0]) App.ai[0].deploy(); else TM.autoDeploy(B, 0);
    B.computeVision(0); B.computeVision(1);
    App.sel.clear(); App.cg.clear(); App.cgOf.clear(); App.locks.clear(); App.lockOf.clear();
    App.evi = 0; App.ended = false; App.endAt = 0; App.acc = 0; App.inspect = null; App.hover = null; App.ground = null;
    App.turns = c.pace === 'turns' && !watch ? { n: 0, len: c.turnLen || 10, endT: 0, planning: false } : null;
    App.snd = { blows: 0, volleys: 0 };
    $('#feed').innerHTML = '';
    if (!App.R) App.R = new TM.Renderer($('#field'), $('#mini'));
    App.R.resize();
    App.R.setBattle(B, App.side);
    App.R.sel = App.sel; App.R.mark = null;
    const z = F.zones[0];
    App.R.lookAt((z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2 - 40, clamp(App.R.view.w / ((z.x1 - z.x0) * 1.12), App.R.minScale(), 6));
    setSpeed(1);
    paintPace();
    buildOrders(); buildCards(); showPhase();
    layer.innerHTML = '';
    App.paused = false;
    if (!App.loop) { App.loop = true; requestAnimationFrame(loop); }
  }

  function showPhase() {
    const B = App.B, bar = $('#phasebar');
    if (B.phase !== 'deploy') { bar.hidden = true; return; }
    bar.hidden = false;
    bar.innerHTML = App.side < 0
      ? `<div><h3>Both armies stand ready</h3><p>The computer commands both sides. Watch from wherever you like.</p></div><button class="btn primary" type="button" id="go">Begin</button>`
      : `<div><h3>Deployment</h3><p>Place your army inside the gold field. Select units, then drag with the right mouse button to draw their line.</p></div><button class="btn" type="button" id="redeploy" data-tip="Put every unit back in the standard order of battle">Auto-deploy</button><button class="btn primary" type="button" id="go">Begin battle</button>`;
    bar.querySelector('#go').addEventListener('click', begin);
    const rd = bar.querySelector('#redeploy');
    if (rd) rd.addEventListener('click', () => { TM.autoDeploy(App.B, 0); App.B.computeVision(0); });
  }
  function begin() {
    const B = App.B;
    if (B.phase !== 'deploy') return;
    B.begin();
    $('#phasebar').hidden = true;
    TM.Sfx.horn();
    if (App.turns) startPlanning();
  }
  // ---------------------------------------------------------------- turns: plan, then let the battle play out
  function startPlanning() {
    const T = App.turns;
    T.planning = true; T.n++; App.acc = 0;
    showTurnBar();
  }
  function endTurn() {
    const T = App.turns, B = App.B;
    if (!T || !T.planning || B.phase !== 'battle' || B.result) return;
    T.planning = false; T.endT = B.t + T.len;
    // the computer general decides once a turn too
    App.ai.forEach((a) => a && a.think());
    if (App.speed === 0) setSpeed(App.prevSpeed || 1);
    showTurnBar();
    TM.Sfx.tick();
  }
  function showTurnBar() {
    const T = App.turns, bar = $('#phasebar');
    if (!T || App.B.result) { if (T) bar.hidden = true; return; }
    bar.hidden = false;
    bar.innerHTML = T.planning
      ? `<div><h3>Turn ${T.n}</h3><p>Give your orders, then end the turn: the battle plays on for ${T.len} seconds. Hold <kbd>Shift</kbd> or <kbd>Ctrl</kbd> while giving orders to queue several.</p></div><button class="btn primary" type="button" id="endturn">End turn <kbd>Enter</kbd></button>`
      : `<div><h3>Turn ${T.n}</h3><p>Orders being carried out… <b id="turnleft">${T.len} s</b></p><div class="tbar"><i id="turnprog"></i></div></div>`;
    const b = bar.querySelector('#endturn');
    if (b) b.addEventListener('click', endTurn);
  }

  // switch between real time and turns, before or during a battle
  function paintPace() {
    const watch = App.B && App.side < 0;
    document.querySelectorAll('#pace-tb button').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.p === App.cfg.pace)); b.disabled = !!watch; });
  }
  function setPace(p) {
    const c = App.cfg;
    c.pace = p; store(PREF_KEY, c);
    paintPace();
    const B = App.B;
    if (!B || App.side < 0) return;
    if (p === 'turns' && !App.turns) {
      App.turns = { n: 0, len: c.turnLen || 10, endT: 0, planning: false };
      if (B.phase === 'battle' && !B.result) startPlanning();
    } else if (p === 'real' && App.turns) {
      App.turns = null;
      if (B.phase === 'battle') $('#phasebar').hidden = true;
      if (App.speed === 0) setSpeed(App.prevSpeed || 1);
    }
  }
  $('#pace-tb').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) setPace(b.dataset.p); });

  // ---------------------------------------------------------------- the loop
  function loop(now) {
    requestAnimationFrame(loop);
    const B = App.B, R = App.R;
    if (!B) return;
    const dt = Math.min(0.25, (now - App.last) / 1000 || 0);
    App.last = now;
    keyPan(dt);
    let slow = false;
    const T = App.turns;
    if (B.phase === 'battle' && App.speed > 0 && !App.paused && !(T && T.planning)) {
      App.acc += dt * App.speed;
      const t0 = performance.now();
      while (App.acc >= TM.DT) {
        if (T && (B.t >= T.endT - 1e-6 || B.result)) { if (!B.result) startPlanning(); App.acc = 0; break; }
        B.step();
        if (!T && App.ai[0]) App.ai[0].update();
        if (!T && App.ai[1]) App.ai[1].update();
        App.acc -= TM.DT;
        if (performance.now() - t0 > 24) { slow = App.acc > TM.DT * 2; App.acc = 0; break; }
      }
    }
    App.slowT = slow ? App.slowT + dt : Math.max(0, App.slowT - dt * 0.5);
    const alpha = B.phase === 'battle' && App.speed > 0 && !App.paused && !(T && T.planning) ? clamp(App.acc / TM.DT, 0, 1) : 1;
    R.hover = App.hover;
    R.draw(alpha, hooks);
    if (now - App.lastMini > 200) { R.drawMini(); App.lastMini = now; }
    if (now - App.lastHud > 250) { updateHud(); App.lastHud = now; }
    pumpEvents();
    if (now - App.lastSnd > 160) { sounds(now - App.lastSnd); App.lastSnd = now; }
    if (B.result && !App.ended) {
      if (!App.endAt) App.endAt = now + 2600;
      else if (now >= App.endAt) showEnd();
    }
  }
  const hooks = {
    groupOf: (U) => (App.cgOf.has(U) ? App.cgOf.get(U) : null),
    // range outlines: selected missile troops, and any missile unit under the pointer or being looked at
    ranges: () => {
      const out = new Set();
      App.sel.forEach((U) => { if (U.T.mis && U.onField()) out.add(U); });
      [App.hover, App.cardHover, App.inspect].forEach((U) => { if (U && U.T.mis && U.onField() && seenByMe(U)) out.add(U); });
      return out;
    },
  };
  App.frame = loop; // one frame by hand, for tests in a hidden tab
  function setSpeed(s) {
    App.speed = s;
    document.querySelectorAll('#speed button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.speed === s)));
    $('#paused').hidden = s !== 0;
  }
  $('#speed').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setSpeed(+b.dataset.speed); });

  // ---------------------------------------------------------------- the camera from the keyboard and the window edge
  function keyPan(dt) {
    const R = App.R, k = App.keys;
    let dx = 0, dy = 0;
    if (k.has('a') || k.has('arrowleft')) dx -= 1;
    if (k.has('d') || k.has('arrowright')) dx += 1;
    if (k.has('w') || k.has('arrowup')) dy -= 1;
    if (k.has('s') || k.has('arrowdown')) dy += 1;
    if (App.cfg.edge && App.mouse && !App.ptr) {
      const m = App.mouse, v = R.view;
      if (m.x < 10) dx -= 1; else if (m.x > v.w - 10) dx += 1;
      if (m.y < 10) dy -= 1; else if (m.y > v.h - 10) dy += 1;
    }
    if (k.has('q')) R.zoomAt(R.view.w / 2, R.view.h / 2, Math.pow(0.35, dt));
    if (k.has('e')) R.zoomAt(R.view.w / 2, R.view.h / 2, Math.pow(2.8, dt));
    if (!dx && !dy) return;
    const sp = 900 / R.cam.s;
    R.cam.x += dx * sp * dt; R.cam.y += dy * sp * dt;
    R.clampCam();
  }

  // ---------------------------------------------------------------- selection
  const mine = (U) => App.side >= 0 && U.side === App.side && U.onField();
  const seenByMe = (U) => App.side < 0 || App.B.sees(App.side, U);
  function withLocks(U) { const l = App.lockOf.get(U); return l != null ? [...App.locks.get(l)] : [U]; }
  function setGround(g) { App.ground = g; if (App.R) App.R.mark = g; }
  function selectUnits(list, add) {
    if (!add) App.sel.clear();
    if (list.length) setGround(null);
    list.forEach((U) => withLocks(U).forEach((V) => { if (mine(V)) App.sel.add(V); }));
    App.inspect = null;
    selChanged();
  }
  function toggleUnit(U) {
    const group = withLocks(U);
    if (App.sel.has(U)) group.forEach((V) => App.sel.delete(V)); else group.forEach((V) => { if (mine(V)) App.sel.add(V); });
    selChanged();
  }
  function selected() { return [...App.sel].filter((U) => U.onField() && U.side === App.side); }
  function selChanged() {
    for (const U of [...App.sel]) if (!U.onField()) App.sel.delete(U);
    updateOrders();
    App.cards.forEach((el, U) => el.classList.toggle('sel', App.sel.has(U)));
    updateInfo();
  }
  function pickUnit(sx, sy, filter) {
    const R = App.R, hits = R.bannerHits || [];
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      if (sx >= h[1] && sx <= h[3] && sy >= h[2] && sy <= h[4] && filter(h[0])) return h[0];
    }
    const [wx, wy] = R.toWorld(sx, sy);
    return App.B.unitAt(wx, wy, Math.max(2.5, 9 / R.cam.s), (U) => filter(U) && seenByMe(U));
  }
  function boxSelect(x0, y0, x1, y1, add) {
    const R = App.R, B = App.B, S = B.S;
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const inside = (wx, wy) => { const [sx, sy] = R.toScreen(wx, wy); return sx >= ax && sx <= bx && sy >= ay && sy <= by; };
    const got = B.units.filter((U) => {
      if (!mine(U)) return false;
      if (inside(U.cx, U.cy)) return true;
      for (let q = 0; q < 14; q++) { const i = U.list[((q + 0.5) / 14 * U.n) | 0]; if (S.alive[i] && inside(S.x[i], S.y[i])) return true; }
      return false;
    });
    selectUnits(got, add);
  }

  // ---------------------------------------------------------------- control groups and locked groups
  function assignGroup(n) {
    const units = selected();
    for (const [U, g] of [...App.cgOf]) if (g === n) App.cgOf.delete(U);
    units.forEach((U) => App.cgOf.set(U, n));
    const set = new Set(units);
    App.cg.set(n, set);
    App.cg.forEach((s, k) => { if (k !== n) units.forEach((U) => s.delete(U)); });
    feedMsg(units.length ? `Group ${n}: ${units.length} unit${units.length > 1 ? 's' : ''}.` : `Group ${n} cleared.`, 'info');
    buildCards();
  }
  let lastRecall = { n: -1, t: 0 };
  function recallGroup(n, add) {
    const s = App.cg.get(n);
    const units = s ? [...s].filter((U) => U.onField()) : [];
    if (!units.length) return;
    const now = performance.now();
    if (!add && lastRecall.n === n && now - lastRecall.t < 380) centreOn(units);
    lastRecall = { n, t: now };
    selectUnits(units, add);
  }
  function centreOn(units) {
    if (!units.length) return;
    let x = 0, y = 0;
    units.forEach((U) => { x += U.cx; y += U.cy; });
    App.R.lookAt(x / units.length, y / units.length);
  }
  function toggleLock() {
    const units = selected();
    if (!units.length) return;
    const ids = new Set(units.map((U) => App.lockOf.get(U)));
    const same = ids.size === 1 && !ids.has(undefined) && App.locks.get([...ids][0]).size === units.length;
    units.forEach((U) => { const l = App.lockOf.get(U); if (l != null) { App.locks.get(l).delete(U); App.lockOf.delete(U); } });
    if (!same && units.length > 1) {
      const id = ++App.lockN;
      App.locks.set(id, new Set(units));
      units.forEach((U) => App.lockOf.set(U, id));
      feedMsg(`${units.length} units grouped: they move together at the pace of the slowest.`, 'info');
    } else feedMsg('Group broken up.', 'info');
    for (const [k, s] of [...App.locks]) if (s.size < 2) { s.forEach((U) => App.lockOf.delete(U)); App.locks.delete(k); }
    buildCards(); updateOrders();
  }
  // grouped units march at the pace of their slowest member
  function capFor(units, run) {
    const l = App.lockOf.get(units[0]);
    if (l == null || !units.every((U) => App.lockOf.get(U) === l)) return 0;
    return Math.min(...units.map((U) => (run ? U.d.run : U.d.walk))) * 0.98;
  }

  // ---------------------------------------------------------------- orders
  function attackWith(units, V, run, melee, queue) {
    const cap = capFor(units, run);
    units.forEach((U) => App.B.orderAttack(U, V, run, melee || !U.hasAmmo(), { cap, queue }));
    TM.Sfx.tick();
  }
  // where a unit will stand, and which way it will face, once its present and queued orders are done
  function plannedEnd(U) {
    let x = U.ax, y = U.ay, f = U.face;
    const step = (q) => {
      if (q.kind === 'move') { const d = Math.hypot(q.x - x, q.y - y); f = q.face != null ? q.face : d > 10 ? Math.atan2(q.y - y, q.x - x) : f; x = q.x; y = q.y; }
      else if (q.kind === 'attack' && q.target) { x = q.target.cx; y = q.target.cy; }
    };
    if (U.order) step(U.order);
    U.queue.forEach(step);
    return [x, y, f];
  }
  // move a selection keeping its shape, turned to face the way it goes
  // queue: add it after the orders already given, starting from where they leave the units
  function moveRelative(units, px, py, run, keep, queue) {
    const B = App.B;
    if (!units.length) return;
    const plan = new Map(units.map((U) => [U, queue && B.phase === 'battle' ? plannedEnd(U) : [U.ax, U.ay, U.face]]));
    if (units.length === 1) {
      const U = units[0], [ux, uy, uf] = plan.get(U), d = Math.hypot(px - ux, py - uy);
      B.orderMove(U, px, py, keep || d < 10 ? uf : Math.atan2(py - uy, px - ux), null, run, { keep, queue });
      if (B.phase === 'deploy') B.computeVision(0);
      return;
    }
    let cx = 0, cy = 0, sx = 0, sy = 0;
    units.forEach((U) => { const p = plan.get(U); cx += p[0]; cy += p[1]; sx += Math.cos(p[2]); sy += Math.sin(p[2]); });
    cx /= units.length; cy /= units.length;
    const f0 = Math.atan2(sy, sx), dist = Math.hypot(px - cx, py - cy);
    const f1 = keep || dist < 25 ? f0 : Math.atan2(py - cy, px - cx);
    const rot = f1 - f0, c = Math.cos(rot), s = Math.sin(rot), cap = capFor(units, run);
    units.forEach((U) => {
      const p = plan.get(U), ox = p[0] - cx, oy = p[1] - cy;
      B.orderMove(U, px + ox * c - oy * s, py + ox * s + oy * c, p[2] + rot, null, run, { cap, keep, queue });
    });
    if (B.phase === 'deploy') B.computeVision(0);
  }
  // Lay units out along a line from A to B (the front of the formation), facing away from the dragger's left
  // (drag left to right and they face up the screen). Units share the line in proportion to their natural frontage.
  function arrange(units, ax, ay, bx, by, gform) {
    let lx = bx - ax, ly = by - ay;
    const L = Math.max(1, Math.hypot(lx, ly));
    lx /= L; ly /= L;
    const face = Math.atan2(ly, lx) - Math.PI / 2, fx = Math.cos(face), fy = Math.sin(face);
    const lat = (U) => (U.cx - ax) * lx + (U.cy - ay) * ly, fwd = (U) => (U.cx - ax) * fx + (U.cy - ay) * fy;
    const byLat = (a) => a.slice().sort((p, q) => lat(p) - lat(q));
    const cls = (U) => U.T.cls;
    const foot = units.filter((U) => cls(U) === 'spear' || cls(U) === 'inf');
    const shoot = units.filter((U) => cls(U) === 'missile');
    const horse = byLat(units.filter((U) => cls(U) === 'cav' || cls(U) === 'ha'));
    const gens = units.filter((U) => cls(U) === 'gen');
    const winged = (mid) => { const h = Math.ceil(horse.length / 2); return horse.slice(0, h).concat(byLat(mid), horse.slice(h)); };
    let rows;
    if (units.length === 1) rows = [units];
    else if (gform === 'line') rows = [byLat(units)];
    else if (gform === 'column') rows = units.slice().sort((p, q) => fwd(q) - fwd(p)).map((U) => [U]);
    else if (gform === 'double') rows = [byLat(foot), winged(shoot.concat(gens))];
    else if (gform === 'screen') rows = [byLat(shoot), byLat(foot), byLat(horse.concat(gens))];
    else if (gform === 'wings') rows = [byLat(shoot), winged(foot), byLat(gens)];
    else {
      // keep the present rows: units more than 15 m apart front to back are in different rows
      const sorted = units.slice().sort((p, q) => fwd(q) - fwd(p));
      rows = [];
      let cur = [], head = null;
      sorted.forEach((U) => { if (head == null || head - fwd(U) <= 15) { cur.push(U); if (head == null) head = fwd(U); } else { rows.push(cur); cur = [U]; head = fwd(U); } });
      if (cur.length) rows.push(cur);
      rows = rows.map(byLat);
    }
    rows = rows.filter((r) => r.length);
    const out = [];
    let back = 0;
    const gapW = 3;
    rows.forEach((row) => {
      const nat = row.map((U) => (U.mode === 'schiltrom' ? U.width : TM.defaultFiles(U.T, U.n) * U.spacing()[0]));
      const sumNat = nat.reduce((a, b) => a + b, 0) || 1;
      const avail = Math.max(1, L - gapW * (row.length - 1));
      const placed = row.map((U, i) => {
        const [sx, sy] = U.spacing();
        if (U.mode === 'schiltrom') return { U, w: U.width, d: U.depth, files: null };
        // a lone unit may stretch as the line is drawn; in a crowd keep at least two or three ranks
        const minF = Math.min(U.n, U.T.mounted ? 4 : 6), maxF = units.length === 1 ? U.n : Math.max(minF, Math.ceil(U.n / (U.T.mounted || U.T.mis ? 2 : 3)));
        const files = clamp(Math.round((avail * nat[i]) / sumNat / sx), minF, maxF);
        return { U, w: files * sx, d: Math.ceil(U.n / files) * sy, files };
      });
      const total = placed.reduce((a, p) => a + p.w, 0) + gapW * (placed.length - 1);
      let s = (L - total) / 2;
      const depth = Math.max(...placed.map((p) => p.d));
      placed.forEach((p) => {
        const mid = s + p.w / 2, off = back + p.d / 2;
        out.push({ U: p.U, x: ax + lx * mid - fx * off, y: ay + ly * mid - fy * off, face, files: p.files, w: p.w, d: p.d });
        s += p.w + gapW;
      });
      back += depth + 8;
    });
    return out;
  }
  function applyPlacements(list, run, queue) {
    const B = App.B, cap = capFor(list.map((p) => p.U), run);
    list.forEach((p) => B.orderMove(p.U, p.x, p.y, p.face, p.files, run, { cap, queue }));
    if (B.phase === 'deploy') B.computeVision(0);
    TM.Sfx.tick();
  }
  // re-form the selection where it stands in one of the army formations
  function formInPlace(gform) {
    const units = selected().filter((U) => U.fighting());
    if (units.length < 2) return;
    let cx = 0, cy = 0, sx = 0, sy = 0, wsum = 0;
    units.forEach((U) => { cx += U.cx; cy += U.cy; sx += Math.cos(U.face); sy += Math.sin(U.face); wsum += TM.defaultFiles(U.T, U.n) * U.spacing()[0] + 3; });
    cx /= units.length; cy /= units.length;
    const f = Math.atan2(sy, sx), rx = -Math.sin(f), ry = Math.cos(f);
    const rowsGuess = gform === 'line' ? 1 : gform === 'column' ? units.length : 2;
    const L = gform === 'column' ? Math.max(...units.map((U) => U.width)) : Math.max(40, wsum / (gform === 'line' ? 1 : Math.min(rowsGuess, 2) * 0.75));
    const fx = Math.cos(f), fy = Math.sin(f), ahead = 6;
    applyPlacements(arrange(units, cx - rx * L / 2 + fx * ahead, cy - ry * L / 2 + fy * ahead, cx + rx * L / 2 + fx * ahead, cy + ry * L / 2 + fy * ahead, gform), false);
  }
  function setFlag(id, units) {
    const B = App.B;
    const def = ORDERS.find((o) => o.id === id);
    const able = units.filter((U) => !def.avail || def.avail(U));
    if (!able.length) return;
    const on = !able.every((U) => def.get(U));
    able.forEach((U) => def.set(U, on));
    updateOrders(); updateCardsNow();
    TM.Sfx.tick();
  }
  function setForm(mode, units) {
    const B = App.B, able = units.filter((U) => U.d.forms.indexOf(mode) >= 0 && U.fighting());
    if (!able.length) return;
    const on = !able.every((U) => U.mode === mode);
    able.forEach((U) => B.setMode(U, on ? mode : 'line'));
    updateOrders(); updateCardsNow();
    TM.Sfx.tick();
  }

  // ---------------------------------------------------------------- the order dock
  const ORDERS = [
    { id: 'halt', label: 'Halt', key: 'H', tip: 'Stop where you stand (also <kbd>Backspace</kbd>)', action: true },
    { id: 'run', label: 'Run', key: 'R', tip: 'Run instead of walk. Running tires men, but a charge needs the run-up. Double right-click also runs.', get: (U) => U.run, set: (U, v) => { U.run = v; } },
    { id: 'loose', label: 'Loose', key: 'L', tip: 'Open order: arrows find fewer men, but the line is thinner in melee', get: (U) => U.loose, set: (U, v) => App.B.setLoose(U, v) },
    { id: 'fire', label: 'Fire', key: 'F', tip: 'Fire at will: missile troops choose their own targets', get: (U) => U.fire, set: (U, v) => { U.fire = v; if (!v && !(U.order && U.order.kind === 'attack')) U.missT = null; }, avail: (U) => !!U.T.mis },
    { id: 'skirm', label: 'Skirmish', key: 'K', tip: 'Missile troops fall back from enemies who come too close', get: (U) => U.skirm, set: (U, v) => { U.skirm = v; }, avail: (U) => !!U.T.mis },
    { id: 'guard', label: 'Guard', key: 'U', tip: 'Hold formation: do not chase the beaten or leave the ranks to fight', get: (U) => U.guard, set: (U, v) => { U.guard = v; } },
    { id: 'group', label: 'Group', key: 'G', tip: 'Lock the selected units together: one click selects them all, and they march at the pace of the slowest', action: true },
  ];
  const FORMS = [
    { id: 'shieldwall', label: 'Shield wall', key: 'Z', tip: 'Shields locked: far harder to kill from the front and against arrows; slower and a little weaker in attack' },
    { id: 'schiltrom', label: 'Schiltrom', key: 'X', tip: 'A ring of spears facing every way, with no flank for horsemen to find. The unit cannot move while in it.' },
    { id: 'phalanx', label: 'Pike wall', key: 'C', tip: 'Pikes or halberds lowered: a wall of points that stops a frontal charge. Slow, and weak in the flank.' },
    { id: 'wedge', label: 'Wedge', key: 'V', tip: 'Horsemen in a wedge: a harder charge that drives deeper, at the cost of defence' },
  ];
  const GFORMS = [
    { id: 'keep', label: 'Keep', tip: 'A dragged line keeps your units in their present rows and order' },
    { id: 'line', label: 'Line', tip: 'One long line, every unit side by side' },
    { id: 'double', label: 'Double', tip: 'Foot in front; missiles behind, with horse at the ends' },
    { id: 'screen', label: 'Screen', tip: 'Missiles in front, foot behind them, horse and general in reserve' },
    { id: 'wings', label: 'Wings', tip: 'Missiles in front, foot in the centre and horse on both wings' },
    { id: 'column', label: 'Column', tip: 'One unit behind another: for roads, bridges and passes' },
  ];
  function buildOrders() {
    const box = $('#orders');
    if (App.side < 0) { box.innerHTML = '<div class="lbl">Watching</div><p class="estimate" style="max-width:220px;margin:0">The computer commands both armies. Click a unit to see its state.</p>'; return; }
    const b = (o, attr) => `<button type="button" class="ob" data-${attr}="${o.id}" data-tip="${esc(o.tip)}" aria-pressed="false">${o.label}${o.key ? `<kbd>${o.key}</kbd>` : ''}</button>`;
    box.innerHTML = `<div class="lbl">Orders</div><div class="row">${ORDERS.map((o) => b(o, 'o')).join('')}</div>
      <div class="lbl">Formation</div><div class="row">${FORMS.map((o) => b(o, 'f')).join('')}</div>
      <div class="lbl">Army layout <span style="text-transform:none;letter-spacing:0">(right-drag a line, or click to re-form)</span></div><div class="row">${GFORMS.map((o) => b(o, 'g')).join('')}</div>`;
    updateOrders();
  }
  $('#orders').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const units = selected();
    if (b.dataset.o === 'halt') { units.forEach((U) => App.B.orderHalt(U)); TM.Sfx.tick(); }
    else if (b.dataset.o === 'group') toggleLock();
    else if (b.dataset.o) setFlag(b.dataset.o, units);
    else if (b.dataset.f) setForm(b.dataset.f, units);
    else if (b.dataset.g) { App.gform = b.dataset.g; updateOrders(); formInPlace(b.dataset.g); }
  });
  function updateOrders() {
    if (App.side < 0) return;
    const units = selected();
    document.querySelectorAll('#orders [data-o]').forEach((b) => {
      const o = ORDERS.find((x) => x.id === b.dataset.o);
      const able = units.filter((U) => !o.avail || o.avail(U));
      b.disabled = !able.length;
      if (o.id === 'group') { const l = units.length > 1 && units.every((U) => App.lockOf.get(U) != null && App.lockOf.get(U) === App.lockOf.get(units[0])); b.setAttribute('aria-pressed', String(l)); b.disabled = units.length < 2 && !units.some((U) => App.lockOf.has(U)); return; }
      if (o.action) { b.setAttribute('aria-pressed', 'false'); return; }
      const on = able.filter((U) => o.get(U)).length;
      b.setAttribute('aria-pressed', !able.length || !on ? 'false' : on === able.length ? 'true' : 'mixed');
    });
    document.querySelectorAll('#orders [data-f]').forEach((b) => {
      const able = units.filter((U) => U.d.forms.indexOf(b.dataset.f) >= 0);
      b.disabled = !able.length;
      const on = able.filter((U) => U.mode === b.dataset.f).length;
      b.setAttribute('aria-pressed', !on ? 'false' : on === able.length ? 'true' : 'mixed');
    });
    document.querySelectorAll('#orders [data-g]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.g === App.gform)));
  }

  // unit cards, ordered by control group and then by kind
  function buildCards() {
    const B = App.B, box = $('#cards');
    const side = App.side < 0 ? 0 : App.side;
    const us = B.units.filter((U) => U.side === side);
    const gk = (U) => { const g = App.cgOf.get(U); return g == null ? 99 : g === 0 ? 10 : g; };
    us.sort((a, b) => gk(a) - gk(b) || TM.CLASS_ORDER[a.T.cls] - TM.CLASS_ORDER[b.T.cls] || a.id - b.id);
    const col = B.sides[side];
    App.cards.clear();
    let html = '', lastG = null;
    us.forEach((U) => {
      const g = gk(U);
      if (lastG !== null && g !== lastG) html += '<span class="cardsep"></span>';
      lastG = g;
      html += `<button type="button" class="ucard" data-id="${U.id}" role="option"><span class="top" style="background:${col.color};color:${col.alt}">${iconSvg(U.T.icon)}<i class="grp" hidden></i><i class="lock" hidden>G</i><i class="form" hidden></i></span><span class="nm">${esc(U.T.name)}</span><span class="men"></span><span class="bars"><i class="hp"><b></b></i>${U.T.mis ? '<i class="ammo"><b></b></i>' : ''}</span></button>`;
    });
    box.innerHTML = html;
    box.querySelectorAll('.ucard').forEach((el) => App.cards.set(B.units[+el.dataset.id], el));
    box.classList.toggle('compact', us.length > 40);
    updateCardsNow();
  }
  function updateCardsNow() {
    App.cards.forEach((el, U) => {
      el.querySelector('.men').textContent = fmt(U.n);
      el.querySelector('.hp b').style.width = (100 * U.n / U.men0).toFixed(1) + '%';
      const a = el.querySelector('.ammo b');
      if (a) a.style.width = (U.shots0 ? (100 * U.shots / U.shots0) : 0).toFixed(1) + '%';
      const g = App.cgOf.get(U), gi = el.querySelector('.grp');
      gi.hidden = g == null; if (g != null) gi.textContent = g;
      el.querySelector('.lock').hidden = !App.lockOf.has(U);
      const fm = el.querySelector('.form');
      fm.hidden = U.mode === 'line' || !U.onField(); fm.textContent = FORM_SHORT[U.mode] || '';
      el.classList.toggle('sel', App.sel.has(U));
      el.classList.toggle('waver', U.state === 'waver');
      el.classList.toggle('rout', U.state === 'rout');
      el.classList.toggle('gone', !U.onField());
      el.classList.toggle('fight', U.engaged && U.onField());
      el.title = '';
    });
  }
  const cardsEl = $('#cards');
  let lastCard = { U: null, t: 0 };
  cardsEl.addEventListener('click', (e) => {
    const el = e.target.closest('.ucard');
    if (!el) return;
    const U = App.B.units[+el.dataset.id];
    if (App.side < 0) { App.inspect = U; updateInfo(); return; }
    const now = performance.now();
    if (lastCard.U === U && now - lastCard.t < 350) {
      selectUnits(App.B.units.filter((V) => mine(V) && V.T.id === U.T.id), e.shiftKey);
      centreOn([U]);
    } else if (e.shiftKey || e.ctrlKey || e.metaKey) toggleUnit(U);
    else selectUnits([U], false);
    lastCard = { U, t: now };
  });
  cardsEl.addEventListener('pointerover', (e) => { const el = e.target.closest('.ucard'); App.cardHover = el ? App.B.units[+el.dataset.id] : null; updateInfo(); });
  cardsEl.addEventListener('pointerleave', () => { App.cardHover = null; updateInfo(); });
  cardsEl.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { cardsEl.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

  // ---------------------------------------------------------------- the unit card in the corner
  function updateInfo() {
    const box = $('#info'), B = App.B;
    if (!B) { box.hidden = true; return; }
    let U = App.cardHover || App.hover || App.inspect, slim = false;
    if (!U) { const s = selected(); if (s.length === 1) { U = s[0]; slim = true; } }
    if (!U && App.ground) { box.innerHTML = groundHtml(App.ground.x, App.ground.y); box.classList.remove('slim'); box.hidden = false; return; }
    if (!U || (App.side >= 0 && U.side !== App.side && !B.sees(App.side, U) && U.onField())) { box.hidden = true; return; }
    const T = U.T, d = U.d, fac = TM.FAC[B.sides[U.side].fac], col = B.sides[U.side];
    const st = U.state === 'rout' ? 'st-rout' : U.state === 'waver' ? 'st-waver' : 'st-ok';
    const now = `<div class="now"><span>Men <b>${fmt(U.n)}</b> / ${fmt(U.men0)}</span><span>Kills <b>${fmt(U.kills)}</b></span><span>Morale <b class="${st}">${stateName(U)}</b></span><span>Fatigue <b>${U.fatName()}</b></span>${T.mis ? `<span>Ammunition <b>${U.shots0 ? Math.round(100 * U.shots / U.shots0) : 0}%</b></span>` : ''}${U.mode !== 'line' ? `<span>Formation <b>${FORM_NAME[U.mode]}</b></span>` : ''}${U.queue.length ? `<span>Orders waiting <b>${U.queue.length}</b></span>` : ''}</div>`;
    // a selected unit gets a slim line; the full card shows when you point at a unit or its card
    if (slim) { box.innerHTML = `<h3><span class="flagmark" style="background:${col.color}"></span>${esc(T.name)}</h3>${now}`; box.classList.add('slim'); box.hidden = false; return; }
    box.classList.remove('slim');
    const forms = d.forms.filter((m) => m !== 'line').map((m) => FORM_NAME[m]);
    const tags = [];
    if (T.ap) tags.push('Armour-piercing');
    if (T.spear) tags.push(`+${T.spear} against horse`);
    if (d.braces) tags.push('Braces against a charge');
    if (T.mis && T.mis.ap) tags.push('Missiles pierce armour');
    if (T.hide) tags.push('Hides in woods');
    if (T.hp > 1) tags.push(`${T.hp} hit points`);
    box.innerHTML = `<h3><span class="flagmark" style="background:${col.color}"></span>${esc(T.name)}</h3>
      <div class="cls">${esc(col.name)} · ${esc(TM.CLASS_NAME[T.cls])}${forms.length ? ' · ' + forms.join(', ') : ''}</div>
      <p class="desc">${esc(T.desc || '')}</p>
      <div class="stats">
        <div><span>Attack</span><b>${T.att}</b></div><div><span>Charge</span><b>${T.chg}</b></div><div><span>Missile</span><b>${T.mis ? T.mis.att : '–'}</b></div>
        <div><span>Armour</span><b>${T.arm}</b></div><div><span>Defence</span><b>${T.skill}</b></div><div><span>Shield</span><b>${T.shield}</b></div>
        <div><span>Morale</span><b>${T.morale}</b></div><div><span>Range</span><b>${T.mis ? T.mis.range + ' m' : '–'}</b></div><div><span>Speed</span><b>${d.run.toFixed(1)}</b></div>
      </div>
      <div class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}<span class="tag">Discipline: ${DISC[T.disc] || 'Normal'}</span></div>
      ${now}`;
    box.hidden = false;
  }

  // what a patch of ground does to the men on it, in the simulation's own numbers
  const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  function groundHtml(x, y) {
    const B = App.B, F = B.F, K = TM.K, k = F.kindAt(x, y), KD = TM.KINDS[k], h = F.heightAt(x, y);
    let ring = 0;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ring += F.heightAt(clamp(x + Math.cos(a) * 60, 0, B.W), clamp(y + Math.sin(a) * 60, 0, B.H)); }
    const rel = h - ring / 12;
    const gx = (F.heightAt(x + 5, y) - F.heightAt(x - 5, y)) / 10, gy = (F.heightAt(x, y + 5) - F.heightAt(x, y - 5)) / 10, grade = Math.hypot(gx, gy) * 100;
    const down = COMPASS[(Math.round(Math.atan2(-gy, -gx) / (Math.PI / 4)) + 8) % 8];
    const pct = (v) => Math.round(v * 100) + '%', L = [];
    if (!KD.pass) L.push(['bad', k === K.WATER ? 'Deep water: no one can cross. Armies must use a ford or a bridge.' : 'Cliffs: no one can climb them, and they block the view.']);
    else {
      L.push([KD.foot < 1 ? 'bad' : KD.foot > 1 ? 'good' : '', `Marching speed: foot ${pct(KD.foot)}, horse ${pct(KD.horse)}`]);
      if (KD.tire !== 1) L.push([KD.tire > 1 ? 'bad' : 'good', KD.tire > 1 ? `Tires men ${Math.round((KD.tire - 1) * 100)}% faster` : `Easy going: tires men ${Math.round((1 - KD.tire) * 100)}% less`]);
      if (KD.footing) L.push(['bad', `Poor footing: ${KD.footing} to attack and defence for men fighting in it`]);
      if (KD.cover) L.push(['good', `Cover: ${pct(KD.cover)} of arrows and bolts falling here are stopped`]);
      if (k === K.FOREST) {
        L.push(['', 'Trees block sight: from outside you see only the edge of the wood, and men inside see little']);
        L.push(['good', 'Men in the wood stay hidden until an enemy comes within 45 m, or until they fight or shoot']);
        L.push(['bad', 'Horsemen fight at −2 attack here and charge at half strength']);
      }
      if (k === K.BRIDGE || k === K.FORD) L.push(['', 'A crossing: units narrow into a column to pass']);
    }
    if (Math.abs(rel) > 2) {
      L.push(rel > 0
        ? ['good', `High ground, ${rel.toFixed(0)} m above the ground around: up to +${Math.min(3, rel * 0.3).toFixed(1)} attack against men below, and arrows reach up to ${Math.round(Math.min(60, rel * 1.2))} m further onto lower ground`]
        : ['bad', `Low ground, ${(-rel).toFixed(0)} m below the ground around: men above strike down at you, and their arrows carry further`]);
    }
    if (grade > 4) L.push(['', `Slope of ${grade.toFixed(0)}%, falling to the ${down}: marching up it is up to ${Math.round(Math.min(45, grade * 2.2))}% slower`]);
    const sight = k === K.FOREST ? 110 : 400 + clamp((h - F.hmean) * 3, 0, 220);
    L.push(['', `Foot soldiers here see about ${Math.round(sight)} m${h - F.hmean > 3 && k !== K.FOREST ? ', further than on low ground' : ''}`]);
    return `<h3>${esc(KD.name)}</h3><div class="cls">Height ${h.toFixed(0)} m · ${rel > 2 ? 'a rise' : rel < -2 ? 'a hollow' : grade > 4 ? 'a slope' : 'level ground'}</div>
      <ul class="eff">${L.map(([c, t]) => `<li class="${c}">${esc(t)}</li>`).join('')}</ul>`;
  }

  // ---------------------------------------------------------------- top bar, feed, sound
  function updateHud() {
    const B = App.B;
    const s0 = B.strength(0), s1 = B.strength(1), tot = s0 + s1 || 1;
    $('#bal-a').style.width = (100 * s0 / tot).toFixed(1) + '%'; $('#bal-a').style.background = B.sides[0].color;
    $('#bal-b').style.width = (100 * s1 / tot).toFixed(1) + '%'; $('#bal-b').style.background = B.sides[1].color;
    const men = (s) => B.units.reduce((a, U) => a + (U.side === s && U.fighting() ? U.n : 0), 0);
    const f0 = TM.FAC[B.sides[0].fac], f1 = TM.FAC[B.sides[1].fac];
    $('#bal-l').innerHTML = `${flagImg(f0)}<b>${esc(B.sides[0].name)}</b> ${fmt(men(0))}`;
    $('#bal-r').innerHTML = `${fmt(men(1))} <b>${esc(B.sides[1].name)}</b>${flagImg(f1)}`;
    const t = Math.floor(B.t);
    $('#clock').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    $('#slow').hidden = App.slowT < 1;
    const T = App.turns;
    if (T && !T.planning && !B.result) {
      const left = Math.max(0, T.endT - B.t), el = $('#turnleft'), pr = $('#turnprog');
      if (el) el.textContent = Math.ceil(left) + ' s';
      if (pr) pr.style.width = (100 * (1 - left / T.len)).toFixed(1) + '%';
    }
    for (const U of [...App.sel]) if (!U.onField()) App.sel.delete(U);
    updateCardsNow(); updateOrders(); updateInfo();
  }
  function feedMsg(text, kind, at) {
    const feed = $('#feed');
    const el = document.createElement('div');
    el.className = 'msg ' + (kind || 'info');
    el.textContent = text;
    if (at) { el.dataset.tip = 'Click to look there'; el.addEventListener('click', () => App.R.lookAt(at[0], at[1])); }
    feed.appendChild(el);
    while (feed.children.length > 6) feed.firstChild.remove();
    setTimeout(() => el.classList.add('fade'), 8500);
    setTimeout(() => el.remove(), 9200);
  }
  function pumpEvents() {
    const B = App.B, me = App.side < 0 ? 0 : App.side;
    while (App.evi < B.events.length) {
      const e = B.events[App.evi++];
      if (!e.text || e.kind === 'end') continue;
      if (e.side !== -1 && e.side !== me) continue;
      feedMsg(e.text, e.kind, e.at);
    }
  }
  function sounds(ms) {
    const B = App.B;
    if (B.phase !== 'battle' || App.speed === 0 || (App.turns && App.turns.planning)) { App.snd.blows = B.blows; App.snd.volleys = B.volleys; return; }
    // only what happens on screen is heard
    const R = App.R, [x0, y0] = R.toWorld(0, 0), [x1, y1] = R.toWorld(R.view.w, R.view.h);
    let onScreen = 0, charging = 0;
    for (const U of B.units) {
      if (!U.onField() || U.cx < x0 || U.cx > x1 || U.cy < y0 || U.cy > y1) continue;
      if (U.engaged) onScreen += U.n;
      if (U.T.mounted && U.chargeT > TM.RULES.chargeTime - 0.25) charging++;
    }
    const blows = B.blows - App.snd.blows, vol = B.volleys - App.snd.volleys;
    App.snd.blows = B.blows; App.snd.volleys = B.volleys;
    const share = onScreen / Math.max(1, B.units.reduce((a, U) => a + (U.engaged ? U.n : 0), 0));
    const zoomK = clamp(R.cam.s / 2, 0.25, 1);
    TM.Sfx.clash(clamp((blows * share) / (ms / 1000) / 120, 0, 1) * zoomK);
    if (vol > 4) TM.Sfx.volley(clamp(vol / 150, 0, 1) * zoomK);
    if (charging) TM.Sfx.hooves(Math.min(1, charging / 3) * zoomK);
  }

  // ---------------------------------------------------------------- mouse and touch on the field
  const cv = $('#field');
  const touches = new Map();
  let pinch = null;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('wheel', (e) => { if (!App.B) return; e.preventDefault(); const [x, y] = pos(e); App.R.zoomAt(x, y, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016))); }, { passive: false });
  cv.addEventListener('pointerdown', (e) => {
    if (!App.B) return;
    const [x, y] = pos(e);
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, [x, y]);
      if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 }; App.ptr = null; App.R.box = null; App.R.preview = null; return; }
    }
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* not a live pointer */ }
    let btn = e.button;
    if (e.pointerType === 'touch') btn = App.touchOrders ? 2 : 3;
    let macCtrl = false;
    if (btn === 0 && e.altKey && e.ctrlKey) btn = 2;
    else if (btn === 0 && e.ctrlKey && IS_MAC) { btn = 2; macCtrl = true; } // on a Mac, Ctrl-click is the right click
    App.ptr = { id: e.pointerId, btn, x0: x, y0: y, x, y, mode: 'pending', shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, macCtrl };
    if (btn === 1) { App.ptr.mode = 'pan'; cv.classList.add('pan'); e.preventDefault(); }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!App.B) return;
    const [x, y] = pos(e);
    App.mouse = { x, y };
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      touches.set(e.pointerId, [x, y]);
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const R = App.R;
        R.cam.x -= (mx - pinch.mx) / R.cam.s; R.cam.y -= (my - pinch.my) / R.cam.s;
        R.zoomAt(mx, my, d / (pinch.d || d));
        pinch = { d, mx, my };
        return;
      }
    }
    const p = App.ptr;
    if (!p || p.id !== e.pointerId) { hoverAt(x, y); return; }
    const dx = x - p.x, dy = y - p.y, moved = Math.hypot(x - p.x0, y - p.y0);
    p.x = x; p.y = y;
    if (p.mode === 'pan' || (p.btn === 3 && moved > 8)) {
      p.mode = 'pan';
      App.R.cam.x -= dx / App.R.cam.s; App.R.cam.y -= dy / App.R.cam.s; App.R.clampCam();
      return;
    }
    if (p.btn === 0 && (p.mode === 'box' || moved > 6)) { p.mode = 'box'; App.R.box = [p.x0, p.y0, x, y]; return; }
    if (p.btn === 2 && (p.mode === 'drag' || moved > 10) && selected().some((U) => U.fighting())) {
      p.mode = 'drag';
      const [ax, ay] = App.R.toWorld(p.x0, p.y0), [bx, by] = App.R.toWorld(x, y);
      p.place = arrange(selected().filter((U) => U.fighting()), ax, ay, bx, by, App.gform);
      App.R.preview = p.place;
    }
  });
  const endPointer = (e) => {
    if (e.pointerType === 'touch') { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; }
    const p = App.ptr;
    if (!p || p.id !== e.pointerId) return;
    App.ptr = null; cv.classList.remove('pan');
    App.R.box = null;
    const B = App.B;
    // Shift or Ctrl held while giving an order puts it in the queue
    p.queue = p.shift || e.shiftKey || ((p.ctrl || e.ctrlKey || e.metaKey) && !p.macCtrl);
    if (e.type === 'pointercancel') { App.R.preview = null; return; }
    if (p.mode === 'box') { boxSelect(p.x0, p.y0, p.x, p.y, p.shift || p.ctrl); return; }
    if (p.mode === 'drag') { App.R.preview = null; if (p.place) applyPlacements(p.place, isDouble(p, 'drag'), p.queue); return; }
    if (p.mode === 'pan') return;
    // a click
    if (p.btn === 0 || p.btn === 3) clickSelect(p);
    else if (p.btn === 2) clickOrder(p);
  };
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  cv.addEventListener('pointerleave', () => { App.hover = null; App.mouse = null; });
  let lastClick = { t: 0, x: 0, y: 0, kind: '' };
  function isDouble(p, kind) {
    const now = performance.now(), dbl = lastClick.kind === kind && now - lastClick.t < 380 && Math.hypot(p.x - lastClick.x, p.y - lastClick.y) < 24;
    lastClick = { t: dbl ? 0 : now, x: p.x, y: p.y, kind };
    return dbl;
  }
  function clickSelect(p) {
    const B = App.B, dbl = isDouble(p, 'left');
    const U = pickUnit(p.x, p.y, (V) => V.onField());
    if (!U) {
      // the ground itself: what it does to the men who stand on it
      const [wx, wy] = App.R.toWorld(p.x, p.y);
      if (!p.shift && !p.ctrl) { App.sel.clear(); App.inspect = null; }
      setGround(wx >= 0 && wy >= 0 && wx <= B.W && wy <= B.H ? { x: wx, y: wy } : null);
      selChanged();
      return;
    }
    setGround(null);
    if (!mine(U)) { App.inspect = U; updateInfo(); return; }
    if (dbl) {
      // every unit of that kind on screen
      const [x0, y0] = App.R.toWorld(0, 0), [x1, y1] = App.R.toWorld(App.R.view.w, App.R.view.h);
      selectUnits(B.units.filter((V) => mine(V) && V.T.id === U.T.id && V.cx > x0 && V.cx < x1 && V.cy > y0 && V.cy < y1), p.shift);
      return;
    }
    if (p.shift || p.ctrl) toggleUnit(U); else selectUnits([U], false);
  }
  function clickOrder(p) {
    const B = App.B, units = selected().filter((U) => U.fighting());
    const dbl = isDouble(p, 'right');
    if (!units.length) return;
    const V = B.phase === 'battle' ? pickUnit(p.x, p.y, (W) => W.onField() && W.side !== App.side) : null;
    if (V) { attackWith(units, V, dbl, p.alt, p.queue); flashTarget(V); return; }
    const [wx, wy] = App.R.toWorld(p.x, p.y);
    moveRelative(units, wx, wy, dbl, p.alt, p.queue);
    TM.Sfx.tick();
  }
  function flashTarget(V) { App.inspect = V; updateInfo(); }
  let hoverTimer = 0;
  function hoverAt(x, y) {
    const now = performance.now();
    if (now - hoverTimer < 60) return;
    hoverTimer = now;
    const U = pickUnit(x, y, (V) => V.onField());
    if (U !== App.hover) { App.hover = U; updateInfo(); }
    const enemy = U && App.side >= 0 && U.side !== App.side && selected().length && App.B.phase === 'battle';
    cv.classList.toggle('attack', !!enemy);
  }
  $('#touchmode').addEventListener('click', (e) => { App.touchOrders = !App.touchOrders; e.currentTarget.setAttribute('aria-pressed', String(App.touchOrders)); });

  // minimap: click or drag to look, right-click to send the selection
  const mini = $('#mini');
  mini.addEventListener('contextmenu', (e) => e.preventDefault());
  const miniWorld = (e) => { const r = mini.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * App.B.W, ((e.clientY - r.top) / r.height) * App.B.H]; };
  mini.addEventListener('pointerdown', (e) => {
    if (!App.B) return;
    const [x, y] = miniWorld(e);
    if (e.button === 2) { const units = selected().filter((U) => U.fighting()); moveRelative(units, x, y, false, false); return; }
    try { mini.setPointerCapture(e.pointerId); } catch (err) { /* not a live pointer */ }
    App.R.lookAt(x, y);
    const move = (ev) => { const [a, b] = miniWorld(ev); App.R.lookAt(a, b); };
    const up = () => { mini.removeEventListener('pointermove', move); mini.removeEventListener('pointerup', up); };
    mini.addEventListener('pointermove', move); mini.addEventListener('pointerup', up);
  });

  // ---------------------------------------------------------------- keyboard
  window.addEventListener('keydown', (e) => {
    if (e.target.matches && e.target.matches('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    if (layer.firstElementChild || document.querySelector('body > .overlay')) {
      if (k === 'escape' && App.B && App.modalClose) { App.modalClose(); e.preventDefault(); }
      return;
    }
    if (!App.B) return;
    if (/^Digit[0-9]$/.test(e.code)) {
      const n = +e.code.slice(5);
      if (e.ctrlKey || e.metaKey || e.altKey) { assignGroup(n); e.preventDefault(); }
      else recallGroup(n, e.shiftKey);
      return;
    }
    if (['a', 'd', 'w', 's', 'q', 'e', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k) && !e.ctrlKey && !e.metaKey) { App.keys.add(k); if (k.startsWith('arrow')) e.preventDefault(); return; }
    const units = selected();
    switch (k) {
      case ' ': case 'p':
        if (App.turns && App.turns.planning && App.B.phase === 'battle') endTurn();
        else setSpeed(App.speed === 0 ? (App.prevSpeed || 1) : (App.prevSpeed = App.speed, 0));
        e.preventDefault(); break;
      case 'escape': App.sel.clear(); App.inspect = null; setGround(null); selChanged(); break;
      case 'h': case 'backspace': units.forEach((U) => App.B.orderHalt(U)); e.preventDefault(); break;
      case 'r': setFlag('run', units); break;
      case 'l': setFlag('loose', units); break;
      case 'f': setFlag('fire', units); break;
      case 'k': setFlag('skirm', units); break;
      case 'u': setFlag('guard', units); break;
      case 'g': toggleLock(); break;
      case 'z': setForm('shieldwall', units); break;
      case 'x': setForm('schiltrom', units); break;
      case 'c': setForm('phalanx', units); break;
      case 'v': setForm('wedge', units); break;
      case 'home': case '.': centreOn(units.length ? units : App.B.units.filter(mine)); break;
      case '[': setSpeed(App.speed >= 4 ? 2 : App.speed === 2 ? 1 : 0); break;
      case ']': setSpeed(App.speed === 0 ? 1 : App.speed === 1 ? 2 : 4); break;
      case '+': case '=': App.R.zoomAt(App.R.view.w / 2, App.R.view.h / 2, 1.25); break;
      case '-': case '_': App.R.zoomAt(App.R.view.w / 2, App.R.view.h / 2, 0.8); break;
      case 'enter': if (App.B.phase === 'deploy') begin(); else endTurn(); break;
      default:
        if ((e.ctrlKey || e.metaKey) && k === 'a') { selectUnits(App.B.units.filter(mine), false); e.preventDefault(); }
    }
  });
  window.addEventListener('keyup', (e) => App.keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => App.keys.clear());

  // ---------------------------------------------------------------- menus
  function modal(html, onClose) {
    const prevSpeed = App.speed;
    if (App.B && App.speed) setSpeed(0);
    const wrap = document.createElement('div');
    wrap.className = 'overlay';
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
    const close = () => { wrap.remove(); App.modalClose = null; if (App.B && prevSpeed) setSpeed(prevSpeed); if (onClose) onClose(); };
    App.modalClose = close;
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    return { wrap, close };
  }
  function showHelp(back) {
    const html = `<div class="modal wide" role="dialog" aria-labelledby="hp-h"><h2 id="hp-h">Commanding a battle</h2>
      <div class="keys">
        <section><h3>The camera</h3><dl>
          <dt><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / arrows</dt><dd>Pan</dd>
          <dt>Wheel, <kbd>Q</kbd> <kbd>E</kbd></dt><dd>Zoom out and in</dd>
          <dt>Middle drag</dt><dd>Pan with the mouse</dd>
          <dt>Minimap</dt><dd>Click to look; right-click sends the selection</dd>
          <dt><kbd>Home</kbd></dt><dd>Look at the selected units</dd>
          <dt><kbd>Space</kbd> <kbd>[</kbd> <kbd>]</kbd></dt><dd>Pause (orders still work), slower, faster</dd></dl></section>
        <section><h3>Selecting</h3><dl>
          <dt>Click</dt><dd>A unit, its banner or its card; click open ground to see what it does to men standing there</dd>
          <dt>Drag</dt><dd>A box round several units</dd>
          <dt><kbd>Shift</kbd> + click</dt><dd>Add or remove a unit</dd>
          <dt>Double-click</dt><dd>Every unit of that kind on screen</dd>
          <dt><kbd>Ctrl</kbd>+<kbd>A</kbd></dt><dd>Your whole army</dd>
          <dt><kbd>Ctrl</kbd>/<kbd>Alt</kbd> + <kbd>1</kbd>…<kbd>0</kbd></dt><dd>Make the selection group 1–0</dd>
          <dt><kbd>1</kbd>…<kbd>0</kbd></dt><dd>Select a group (twice: look at it); with <kbd>Shift</kbd>, add it</dd>
          <dt><kbd>G</kbd></dt><dd>Lock units together: they select as one and march at the slowest pace</dd></dl></section>
        <section><h3>Orders</h3><dl>
          <dt>Right-click ground</dt><dd>March there, keeping your shape</dd>
          <dt>Right-drag</dt><dd>Draw the front line: its length sets how wide they stand</dd>
          <dt>Right-click enemy</dt><dd>Attack (archers shoot; <kbd>Alt</kbd> to charge in with them)</dd>
          <dt>Double right-click</dt><dd>Run, or charge</dd>
          <dt><kbd>Alt</kbd> + right-click</dt><dd>Move without turning</dd>
          <dt><kbd>Shift</kbd>/<kbd>Ctrl</kbd> + right</dt><dd>Queue the order after the ones already given (click, drag or enemy)</dd>
          <dt><kbd>H</kbd> <kbd>R</kbd> <kbd>L</kbd></dt><dd>Halt, run, loose order</dd>
          <dt><kbd>F</kbd> <kbd>K</kbd> <kbd>U</kbd></dt><dd>Fire at will, skirmish, guard</dd>
          <dt><kbd>Z</kbd> <kbd>X</kbd> <kbd>C</kbd> <kbd>V</kbd></dt><dd>Shield wall, schiltrom, pike wall, wedge</dd></dl></section>
        <section><h3>How battles go</h3>
          <p><b>Every soldier fights.</b> Each blow is rolled on Medieval II's numbers: attack (plus charge, plus the spear bonus against horse) against armour, defence skill and shield. Armour-piercing weapons halve armour.</p>
          <p><b>Flanks and rear.</b> A shield guards only the front and left; from behind, a man has only his armour. Blows in the flank and rear also shake a unit's nerve.</p>
          <p><b>Charges.</b> A unit that hits at a run fights harder for a few seconds; heavy horse throws men back. Spears and pikes standing still and facing the charge stop it on their points.</p>
          <p><b>Morale.</b> Losses, flanking, a charge, friends fleeing and fatigue wear men down until they waver and run. A general nearby steadies them; his death shakes the whole army. Routed men may rally.</p>
          <p><b>Turns.</b> Choose Turns in the setup, or switch at any time in the top bar, to fight in simultaneous turns: give orders, press <kbd>Enter</kbd>, and both armies act for a few seconds before the next turn.</p>
          <p><b>Advantage.</b> In the setup, give either side more men, the high ground, or better troops.</p>
          <p><b>Missile range.</b> Select archers to see their reach as an outline; it stretches downhill and shrinks uphill.</p>
          <p><b>Sight.</b> You see only what your men see. Hills look over lower ground; woods hide what is inside them, and men in a wood stay unseen until you are close or they fight.</p></section>
      </div>
      <div class="modal-actions"><button class="btn primary" type="button" data-x>Back</button></div></div>`;
    const m = modal(html, back);
    m.wrap.querySelector('[data-x]').addEventListener('click', m.close);
  }
  function showMenu() {
    const c = App.cfg;
    const html = `<div class="modal" role="dialog" aria-labelledby="mn-h"><h2 id="mn-h">Menu</h2>
      <div class="field" style="margin-top:12px"><label for="vol">Sound volume</label><input type="range" id="vol" min="0" max="1" step="0.05" value="${TM.Sfx.vol}"></div>
      <div class="field"><span class="flabel">In turns, each turn plays for</span>${seg('mn-tl', [[5, '5 s'], [10, '10 s'], [20, '20 s'], [30, '30 s']], c.turnLen, 'tl')}</div>
      <label class="check" style="display:flex;gap:8px;align-items:center;margin:4px 0 0"><input type="checkbox" id="edge"${c.edge ? ' checked' : ''}> Scroll the camera when the mouse touches the edge</label>
      <div class="modal-actions"><button class="btn" type="button" data-x="restart">Restart this battle</button><button class="btn" type="button" data-x="new">New battle</button><button class="btn primary" type="button" data-x="resume">Resume</button></div></div>`;
    const m = modal(html);
    m.wrap.querySelector('#vol').addEventListener('input', (e) => { TM.Sfx.setVolume(+e.target.value); c.vol = +e.target.value; store(PREF_KEY, c); });
    m.wrap.querySelector('#edge').addEventListener('change', (e) => { c.edge = e.target.checked; store(PREF_KEY, c); });
    m.wrap.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tl]');
      if (t) {
        c.turnLen = +t.dataset.tl; store(PREF_KEY, c);
        t.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === t)));
        if (App.turns) App.turns.len = c.turnLen;
        return;
      }
      const b = e.target.closest('[data-x]');
      if (!b) return;
      if (b.dataset.x === 'resume') m.close();
      if (b.dataset.x === 'restart') { m.wrap.remove(); App.modalClose = null; startBattle(); }
      if (b.dataset.x === 'new') { m.wrap.remove(); App.modalClose = null; showSetup(); }
    });
  }
  $('#btn-help').addEventListener('click', () => showHelp());
  $('#btn-menu').addEventListener('click', () => { if (App.B) showMenu(); });
  const soundBtn = $('#btn-sound');
  const paintSound = () => { soundBtn.classList.toggle('muted', !TM.Sfx.on); soundBtn.setAttribute('aria-label', TM.Sfx.on ? 'Sound on' : 'Sound off'); };
  soundBtn.addEventListener('click', () => { TM.Sfx.on = !TM.Sfx.on; App.cfg.sound = TM.Sfx.on; store(PREF_KEY, App.cfg); paintSound(); });
  paintSound();

  // ---------------------------------------------------------------- the reckoning
  function showEnd() {
    const B = App.B;
    App.ended = true;
    const me = App.side < 0 ? 0 : App.side, them = 1 - me, w = B.result.winner;
    const loss = (s) => (B.sides[s].dead + B.sides[s].fled) / B.sides[s].men0;
    let title, verdict;
    if (App.side < 0) { title = w < 0 ? 'Neither side holds the field' : `${B.sides[w].name} win the day`; verdict = `After ${Math.round(B.t / 60)} minutes of fighting.`; }
    else if (w === me) {
      const ml = loss(me);
      title = B.sides[them].men0 >= B.sides[me].men0 * 1.5 && ml < 0.4 ? 'Heroic victory' : ml < 0.25 ? 'Decisive victory' : ml < 0.5 ? 'Victory' : 'Pyrrhic victory';
      verdict = 'The enemy has fled the field.';
    } else if (w === them) {
      const tl = loss(them);
      title = tl < 0.25 ? 'Crushing defeat' : tl > 0.5 ? 'Valiant defeat' : 'Defeat';
      verdict = 'Your army is broken.';
    } else { title = 'A bloody draw'; verdict = 'Both armies have left the field.'; }
    TM.Sfx.end(App.side < 0 || w === me);
    const row = (s) => { const S = B.sides[s], left = B.units.reduce((a, U) => a + (U.side === s ? U.n : 0), 0); return `<tr><td>${flagImg(TM.FAC[S.fac])} ${esc(S.name)}</td><td>${fmt(S.men0)}</td><td>${fmt(S.dead)}</td><td>${fmt(S.fled)}</td><td>${fmt(left)}</td><td>${fmt(B.units.reduce((a, U) => a + (U.side === s ? U.kills : 0), 0))}</td></tr>`; };
    const units = B.units.filter((U) => U.side === me).sort((a, b) => b.kills - a.kills);
    const html = `<div class="modal wide result" role="dialog" aria-labelledby="rs-h"><h2 id="rs-h">${esc(title)}</h2><p class="verdict">${esc(verdict)}</p>
      <div class="table-wrap"><table class="rtable"><thead><tr><th>Army</th><th>Fielded</th><th>Fallen</th><th>Fled</th><th>Remaining</th><th>Kills</th></tr></thead><tbody>${row(me)}${row(them)}</tbody></table></div>
      <h3 style="margin-top:14px;color:var(--gilt);font-size:1.05rem;text-align:left">${App.side < 0 ? esc(B.sides[0].name) : 'Your'} units</h3>
      <div class="table-wrap"><table class="rtable"><thead><tr><th>Unit</th><th>Men</th><th>Left</th><th>Kills</th><th>Ended</th></tr></thead><tbody>${units.map((U) => `<tr><td>${esc(U.T.name)}</td><td>${fmt(U.men0)}</td><td>${fmt(U.n)}</td><td>${fmt(U.kills)}</td><td>${esc(stateName(U))}</td></tr>`).join('')}</tbody></table></div>
      <div class="modal-actions"><button class="btn" type="button" data-x="watch">Keep watching</button><button class="btn" type="button" data-x="again">Fight again</button><button class="btn primary" type="button" data-x="new">New battle</button></div></div>`;
    const m = modal(html);
    m.wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      if (b.dataset.x === 'watch') m.close();
      if (b.dataset.x === 'again') { m.wrap.remove(); App.modalClose = null; startBattle(); }
      if (b.dataset.x === 'new') { m.wrap.remove(); App.modalClose = null; showSetup(); }
    });
  }

  // ---------------------------------------------------------------- start
  const ro = new ResizeObserver(() => { if (App.R) App.R.resize(); });
  ro.observe($('#stage'));
  showSetup();
})();
