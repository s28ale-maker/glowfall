/* Glowfall: screens, drawing, animation and input. Rules live in logic.js. */
(function () {
  'use strict';

  const COLORS = ['#ff3d6e', '#ff9a1f', '#ffe23d', '#33f08a', '#2fb8ff', '#b45cff'];
  const SHAPES = ['diamond', 'circle', 'star', 'hex', 'square', 'tri'];
  const $ = id => document.getElementById(id);
  const canvas = $('board');
  const ctx = canvas.getContext('2d');

  // ---------- saved progress (this phone only) ----------
  const SAVE_KEY = 'glowfall-save-v1';
  const defaults = () => ({
    unlocked: 1, stars: {}, best: {}, streak: 0, lastWinDay: null, muted: false, music: true,
    coins: 150, boosters: { hammer: 3, lightning: 2, burst: 2 }, lastGiftDay: null
  });
  // Icons come from the SVG set in index.html (one stroke weight, no emoji).
  const ic = (name, cls) => '<svg class="ic' + (cls ? ' ' + cls : '') + '"><use href="#i-' + name + '"/></svg>';
  const coinIc = () => ic('coin', 'ic-coin');
  const BOOSTERS = {
    hammer: { icon: 'hammer', name: 'Hammer', price: 40, aim: 'Hold a gem to smash it' },
    lightning: { icon: 'bolt', name: 'Lightning', price: 60, aim: 'Hold a gem: its row and column go' },
    burst: { icon: 'prism', name: 'Color Burst', price: 90, aim: 'Hold a gem to clear its colour' }
  };
  const PLUS5_PRICE = 60;
  let save = defaults();
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s) {
      save = Object.assign(defaults(), s); save.boosters = Object.assign(defaults().boosters, s.boosters || {});
      if (s.music === undefined) save.music = !s.muted; // old saves: "sound off" meant everything off
    }
  } catch (e) { /* private mode */ }
  function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }
  const dayKey = d => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  const todayKey = () => dayKey(new Date());
  const yesterdayKey = () => dayKey(new Date(Date.now() - 864e5));
  function liveStreak() {
    return save.lastWinDay === todayKey() || save.lastWinDay === yesterdayKey() ? save.streak : 0;
  }
  Sfx.setMuted(save.muted);

  // ---------- colour helpers ----------
  function rgbOf(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mix(h, t, amt) { return 'rgb(' + rgbOf(h).map((v, i) => Math.round(v + (t[i] - v) * amt)).join(',') + ')'; }
  const lighten = (h, a) => mix(h, [255, 255, 255], a);
  const darken = (h, a) => mix(h, [0, 0, 0], a);
  function rgba(h, a) { const c = rgbOf(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  const colorOf = g => (g.color >= 0 ? COLORS[g.color] : '#ffffff');

  // ---------- gem art ----------
  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function poly(g, pts) {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.closePath();
  }
  function shapePath(g, shape, x, y, R) {
    if (shape === 'circle') { g.beginPath(); g.arc(x, y, R * 0.92, 0, Math.PI * 2); return; }
    if (shape === 'square') { roundRect(g, x - R * 0.82, y - R * 0.82, R * 1.64, R * 1.64, R * 0.38); return; }
    if (shape === 'diamond') { poly(g, [[x, y - R * 1.02], [x + R * 0.9, y], [x, y + R * 1.02], [x - R * 0.9, y]]); return; }
    if (shape === 'tri') { poly(g, [[x, y - R * 0.98], [x + R * 1.0, y + R * 0.78], [x - R * 1.0, y + R * 0.78]]); return; }
    if (shape === 'hex') {
      const pts = [];
      for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; pts.push([x + Math.cos(a) * R * 0.98, y + Math.sin(a) * R * 0.98]); }
      poly(g, pts); return;
    }
    const pts = []; // star
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? R * 0.52 : R * 1.05;
      pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
    }
    poly(g, pts);
  }

  // Brand art used inside the gems: the eye is the Prism gem, and a grey copy
  // of the liquid swirl marbles every gem in its own colour.
  const eyeImg = new Image();
  let marbleGrey = null;
  function artReady() { sprites = {}; for (const k in iconCache) delete iconCache[k]; }
  eyeImg.onload = artReady;
  eyeImg.src = 'img/eye.webp';
  const marbleImg = new Image();
  marbleImg.onload = () => {
    const c = document.createElement('canvas');
    c.width = marbleImg.naturalWidth; c.height = marbleImg.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(marbleImg, 0, 0);
    try {
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
      for (let i = 0; i < p.length; i += 4) {
        const l = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
        p[i] = p[i + 1] = p[i + 2] = l;
      }
      g.putImageData(d, 0, 0);
      marbleGrey = c;
    } catch (e) { marbleGrey = null; }
    artReady();
  };
  marbleImg.src = 'img/marble.webp';

  function makeSprite(color, special, px) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = px;
    const g = cv.getContext('2d');
    g.lineJoin = 'round';
    const x = px / 2, y = px / 2, R = px * 0.39;
    const drop = () => { g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowOffsetY = px * 0.04; g.shadowBlur = px * 0.07; };
    if (special === 'prism') {
      // The Aluzions eye
      g.save(); drop();
      g.beginPath(); g.arc(x, y, R * 1.02, 0, Math.PI * 2); g.fillStyle = '#000'; g.fill();
      g.restore();
      g.save(); g.beginPath(); g.arc(x, y, R * 1.02, 0, Math.PI * 2); g.clip();
      if (eyeImg.complete && eyeImg.naturalWidth) g.drawImage(eyeImg, x - R * 1.08, y - R * 1.08, R * 2.16, R * 2.16);
      else {
        const f = g.createLinearGradient(x - R, y - R, x + R, y + R);
        COLORS.forEach((c, i) => f.addColorStop(i / 5, c));
        g.fillStyle = f; g.fillRect(0, 0, px, px);
      }
      g.restore();
      g.beginPath(); g.arc(x, y, R * 1.02, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = px * 0.028; g.stroke();
      return cv;
    }
    const base = COLORS[color], shape = SHAPES[color];
    // body with a real drop shadow (no coloured halo)
    g.save(); drop();
    shapePath(g, shape, x, y, R); g.fillStyle = base; g.fill();
    g.restore();
    g.save(); shapePath(g, shape, x, y, R); g.clip();
    // liquid marbling from the brand swirl, a different part of it for each colour
    if (marbleGrey) {
      g.save();
      g.globalCompositeOperation = 'overlay';
      g.globalAlpha = 0.8;
      g.translate(x, y); g.rotate(color * 1.05);
      const s = R * 1.9, ox = -s * (0.45 + 0.12 * (color % 4)), oy = -s * (0.4 + 0.08 * (color % 2));
      g.drawImage(marbleGrey, ox, oy, s * 1.5, s);
      g.restore();
    }
    // form: lit from above, darker underneath
    const form = g.createLinearGradient(0, y - R, 0, y + R);
    form.addColorStop(0, 'rgba(255,255,255,0.22)'); form.addColorStop(0.5, 'rgba(255,255,255,0)'); form.addColorStop(1, 'rgba(0,0,0,0.38)');
    g.fillStyle = form; g.fillRect(0, 0, px, px);
    // one small, sharp highlight
    g.beginPath(); g.ellipse(x - R * 0.3, y - R * 0.52, R * 0.3, R * 0.11, -0.5, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fill();
    g.restore();
    // crisp edge in the gem's own darker tone
    shapePath(g, shape, x, y, R);
    g.lineWidth = px * 0.03; g.strokeStyle = darken(base, 0.5); g.stroke();
    if (special === 'h' || special === 'v') {
      g.save(); shapePath(g, shape, x, y, R * 0.98); g.clip();
      for (let k = -1; k <= 1; k++) {
        const o = k * R * 0.44, w = px * 0.075;
        g.fillStyle = 'rgba(0,0,0,0.35)';
        if (special === 'h') g.fillRect(x - R * 1.1, y + o - w / 2 + px * 0.012, R * 2.2, w);
        else g.fillRect(x + o - w / 2 + px * 0.012, y - R * 1.1, w, R * 2.2);
        g.fillStyle = 'rgba(255,255,255,0.95)';
        if (special === 'h') g.fillRect(x - R * 1.1, y + o - w / 2, R * 2.2, w);
        else g.fillRect(x + o - w / 2, y - R * 1.1, w, R * 2.2);
      }
      g.restore();
    }
    if (special === 'bomb') {
      g.save();
      g.lineWidth = px * 0.075; g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.beginPath(); g.arc(x, y, R * 1.1, 0, Math.PI * 2); g.stroke();
      g.lineWidth = px * 0.04; g.strokeStyle = '#fff';
      g.beginPath(); g.arc(x, y, R * 1.1, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, R * 0.22, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = px * 0.02; g.stroke();
      g.restore();
    }
    return cv;
  }

  let sprites = {}, spritePx = 0;
  function sprite(color, special) {
    const k = color + '|' + (special || '');
    if (!sprites[k]) sprites[k] = makeSprite(color, special, spritePx);
    return sprites[k];
  }
  const iconCache = {};
  function gemIcon(color) {
    if (!iconCache[color]) iconCache[color] = makeSprite(color, null, 72).toDataURL();
    return iconCache[color];
  }

  // ---------- state ----------
  let LV = null, lvIdx = 0, S = null, prog = null, moves = 0, phase = 'off', cascade = 1;
  let dying = [], particles = [], effects = [], floats = [];
  let selected = null, drag = null, swapAnim = null, timer = 0, onTimer = null;
  let hint = null, idleT = 0, shake = 0, bonus = false, ended = false, time = 0;
  let W = 0, H = 0, dpr = 1, cs = 0, ox = 0, oy = 0;

  function layout() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (!S) return;
    cs = Math.floor(Math.min(W / S.cols, H / S.rows));
    ox = (W - cs * S.cols) / 2;
    oy = (H - cs * S.rows) / 2;
    const px = Math.round(cs * dpr);
    if (px !== spritePx) { spritePx = px; sprites = {}; }
  }
  window.addEventListener('resize', layout);

  function wait(sec, fn) { phase = 'wait'; timer = sec; onTimer = fn; }

  // ---------- screens ----------
  function show(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
    document.body.dataset.screen = id;
    Music.setMode(id === 'game' ? 'level' : 'map');
  }
  document.body.dataset.screen = 'splash';
  const modal = $('modal'), card = $('card');
  let modalActs = {};
  function openModal(html, acts) { card.innerHTML = html; modalActs = acts || {}; modal.hidden = false; }
  function closeModal() { modal.hidden = true; }
  card.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (b && modalActs[b.dataset.act]) { Sfx.tap(); modalActs[b.dataset.act](); }
  });

  function fmt(n) { return n.toLocaleString('en-US'); }
  function goalChip(st, id) {
    const g = st.goal;
    let icon, num;
    if (g.type === 'collect') { icon = '<img class="gi" src="' + gemIcon(g.color) + '" alt="">'; num = Math.max(0, st.need - st.have); }
    else if (g.type === 'ice') { icon = '<span class="gi">' + ic('ice') + '</span>'; num = Math.max(0, st.need - st.have); }
    else { icon = '<span class="gi">' + ic('target', 'ic-target') + '</span>'; num = fmt(g.target); }
    const shown = st.done ? ic('check') : num;
    return '<div class="goal' + (st.done ? ' done' : '') + '"' + (id ? ' id="' + id + '"' : '') + '>' + icon + '<span class="gnum">' + shown + '</span></div>';
  }

  // ---------- map ----------
  function buildMap() {
    const inner = $('mapInner'), scroll = $('mapScroll');
    inner.querySelectorAll('.node,.map-end,.map-foot').forEach(n => n.remove());
    const Wm = inner.clientWidth || 360;
    const N = LEVELS.length, gap = 100, top = 150, bottom = 140;
    const Hm = top + (N - 1) * gap + bottom;
    inner.style.height = Hm + 'px';
    const pts = [];
    for (let i = 0; i < N; i++) {
      pts.push([Wm / 2 + Math.sin(i * 0.9) * Wm * 0.27, Hm - bottom - i * gap]);
    }
    // smooth path through the level nodes
    let d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (let i = 1; i < N; i++) {
      const p = pts[i - 1], q = pts[i], my = (p[1] + q[1]) / 2;
      d += ' C' + p[0] + ' ' + my + ' ' + q[0] + ' ' + my + ' ' + q[0] + ' ' + q[1];
    }
    const doneUpTo = Math.min(save.unlocked - 1, N - 1);
    let dDone = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (let i = 1; i <= doneUpTo; i++) {
      const p = pts[i - 1], q = pts[i], my = (p[1] + q[1]) / 2;
      dDone += ' C' + p[0] + ' ' + my + ' ' + q[0] + ' ' + my + ' ' + q[0] + ' ' + q[1];
    }
    const svg = $('mapPath');
    svg.setAttribute('viewBox', '0 0 ' + Wm + ' ' + Hm);
    // The road ahead is a quiet dotted line; the road travelled runs with the eye's liquid colour.
    svg.innerHTML =
      '<defs><pattern id="liquid" patternUnits="userSpaceOnUse" width="384" height="95">' +
      '<image href="img/swirl-strip.webp" width="384" height="95" preserveAspectRatio="none"/></pattern></defs>' +
      '<path d="' + d + '" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2" stroke-dasharray="1 9" stroke-linecap="round"/>' +
      (doneUpTo > 0 ? '<path d="' + dDone + '" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round"/>' +
        '<path d="' + dDone + '" fill="none" stroke="url(#liquid)" stroke-width="6" stroke-linecap="round"/>' : '');

    const current = Math.min(save.unlocked, N) - 1;
    for (let i = 0; i < N; i++) {
      const b = document.createElement('button');
      const stars = save.stars[i] || 0;
      const state = i < current || (i === current && stars) ? 'done' : i === current ? 'current' : 'locked';
      b.className = 'node ' + (i === current ? 'current' : state) + (LEVELS[i].tier === 'h' ? ' hard' : '');
      b.style.left = pts[i][0] + 'px';
      b.style.top = pts[i][1] + 'px';
      b.innerHTML = (state === 'locked' ? ic('lock') : i + 1) +
        (i < save.unlocked ? '<span class="nstars">' + [0, 1, 2].map(k => '<span class="' + (k < stars ? 'on' : '') + '">' + ic('star') + '</span>').join('') + '</span>' : '');
      b.setAttribute('aria-label', 'Level ' + (i + 1));
      b.addEventListener('click', () => {
        if (i >= save.unlocked) { Sfx.bad(); return; }
        Sfx.tap(); openLevel(i);
      });
      inner.appendChild(b);
    }
    const end = document.createElement('div');
    end.className = 'map-end';
    end.style.top = (top - 110) + 'px';
    end.textContent = 'More levels coming soon';
    inner.appendChild(end);
    const foot = document.createElement('div');
    foot.className = 'map-foot';
    foot.textContent = 'an Aluzions game';
    inner.appendChild(foot);

    $('streakNum').textContent = liveStreak();
    $('coinNum').textContent = fmt(save.coins);
    $('giftBtn').hidden = save.lastGiftDay === todayKey();
    $('starTotal').textContent = Object.values(save.stars).reduce((a, b) => a + b, 0);
    soundIcon();
    requestAnimationFrame(() => { scroll.scrollTop = pts[current][1] - scroll.clientHeight * 0.6; });
  }

  // ---------- rewards ----------
  const BOOSTER_KEYS = Object.keys(BOOSTERS);
  function randomBooster() {
    // Hammer is common, Color Burst is rare: makes the rare one feel special.
    const x = Math.random();
    return x < 0.5 ? 'hammer' : x < 0.85 ? 'lightning' : 'burst';
  }
  function rewardChip(text, gold, delay) {
    return '<div class="reward' + (gold ? ' gold' : '') + '" style="animation-delay:' + (delay || 0) + 's">' + text + '</div>';
  }

  // Once a day: a gift that grows with the streak.
  // Gift size by streak day (day 7 and later = top gift). Coins grow every day,
  // a second power-up joins on day 3, and day 7 adds a guaranteed Color Burst.
  const giftCoins = day => 30 + 10 * Math.min(day, 7);
  function giftLadder(day) {
    // The track shows the 7-day week the player is in, today highlighted.
    const start = day <= 7 ? 1 : day - 6;
    let html = '<div class="ladder">';
    for (let d = start; d < start + 7; d++) {
      const cls = d < day ? 'past' : d === day ? 'today' : 'next';
      html += '<div class="rung ' + cls + (Math.min(d, 7) === 7 ? ' top' : '') + '">' +
        '<small>Day ' + d + '</small>' + ic(d < day ? 'check' : Math.min(d, 7) === 7 ? 'prism' : 'coin') +
        '<span>' + giftCoins(d) + '</span></div>';
    }
    return html + '</div>';
  }
  function openGift() {
    if (save.lastGiftDay === todayKey()) return;
    const streak = Math.max(1, liveStreak());
    const coins = giftCoins(streak) + Math.floor(Math.random() * 4) * 10;
    const items = [randomBooster()];
    if (streak >= 3 || Math.random() < 0.3) items.push(randomBooster());
    if (streak >= 7) items.push('burst');
    save.coins += coins;
    items.forEach(k => { save.boosters[k]++; });
    save.lastGiftDay = todayKey();
    persist();
    Sfx.win();
    const wonToday = save.lastWinDay === todayKey();
    openModal(
      '<div class="chest">' + ic('gift') + '</div><h2>Daily gift</h2>' +
      '<p class="sub">' + (streak > 1 ? 'Day ' + streak + ' of your streak' : 'Day 1. It grows every day you come back.') + '</p>' +
      '<div class="rewards">' + rewardChip(ic('coin') + '+' + coins, true, 0.1) +
      items.map((k, i) => rewardChip(ic(BOOSTERS[k].icon) + '+1', false, 0.25 + i * 0.15)).join('') + '</div>' +
      giftLadder(streak) +
      '<p class="sub ladder-note">' + (wonToday
        ? 'Streak safe for today. Tomorrow: ' + giftCoins(streak + 1) + '+ coins.'
        : 'Win any level today to keep your streak. Tomorrow: ' + giftCoins(streak + 1) + '+ coins.') + '</p>' +
      '<div class="row"><button class="btn btn-big" data-act="ok">Collect</button></div>',
      { ok: () => { closeModal(); buildMap(); } }
    );
  }
  // First map visit of the day: open the gift by itself (skipped during the
  // very first tutorial level so it doesn't cover the "Level 1" card).
  function autoGift() {
    if (save.lastGiftDay === todayKey() || !modal.hidden) return;
    if (save.unlocked === 1 && !save.stars[0]) return;
    setTimeout(() => { if (modal.hidden && $('map').classList.contains('active')) openGift(); }, 450);
  }
  $('giftBtn').addEventListener('click', () => { Sfx.tap(); openGift(); });

  function goMap() {
    closeModal();
    phase = 'off'; S = null;
    show('map');
    buildMap();
    autoGift();
  }

  function openLevel(i) {
    const lv = LEVELS[i];
    const st = lv.goals.map(goal => ({ goal, have: 0, need: goal.type === 'collect' ? goal.count : goal.type === 'score' ? goal.target : iceCount(lv), done: false }));
    openModal(
      (lv.tier === 'h' ? '<div class="tag-hard">Hard level</div>' : '') +
      '<h2>Level ' + (i + 1) + '</h2><p class="sub">' + lv.moves + ' moves</p>' +
      '<div class="goals-big">' + st.map(s => goalChip(s)).join('') + '</div>' +
      (lv.tip ? '<div class="tip">' + ic('tip') + '<span>' + lv.tip + '</span></div>' : '') +
      '<div class="row"><button class="btn btn-big" data-act="play">Play</button></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn btn-ghost" data-act="close">Back</button></div>',
      { play: () => { closeModal(); startLevel(i); }, close: closeModal }
    );
  }
  function iceCount(lv) { let n = 0; lv.layout.forEach(row => { for (const ch of row) n += ch === '1' ? 1 : ch === '2' ? 2 : 0; }); return n; }

  // ---------- level flow ----------
  function startLevel(i) {
    lvIdx = i; LV = LEVELS[i];
    S = Logic.createState(LV);
    prog = Logic.newProgress(S);
    moves = LV.moves; cascade = 1;
    dying = []; particles = []; effects = []; floats = [];
    selected = null; drag = null; swapAnim = null; hint = null; idleT = 0; bonus = false; ended = false;
    aim = null; aimCell = null; aimPointer = null; hintT = 0;
    turnRank = 0; plusUsed = 0; shownScore = 0; lastMoves = null;
    $('scoreNum').textContent = '0';
    show('game');
    $('levelLabel').textContent = 'Level ' + (i + 1);
    $('hardTag').hidden = LV.tier !== 'h';
    $('aimHint').hidden = true;
    updateTray();
    layout();
    // gems rain in at the start
    for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) {
      const g = S.grid[r][c];
      if (g) { g.x = c; g.y = r - S.rows - 1 - (S.cols - c) * 0.15; g.vy = 0; }
    }
    buildHudGoals();
    updateHud();
    phase = 'fall';
  }

  function buildHudGoals() {
    $('goals').innerHTML = Logic.goalStatus(LV, prog, S).map((st, i) => goalChip(st, 'goal' + i)).join('');
    lastGoalText = [];
  }
  let lastGoalText = [], lastMoves = null, shownScore = 0;
  function setOn(el, on) { if (el.classList.contains('on') !== on) el.classList.toggle('on', on); }
  function updateHud() {
    const mb = $('movesBox');
    if (lastMoves !== null && lastMoves !== moves) { mb.classList.remove('tick'); void mb.offsetWidth; mb.classList.add('tick'); }
    lastMoves = moves;
    $('movesNum').textContent = moves;
    mb.classList.toggle('low', moves <= 5 && !bonus);
    if (!ended) Music.setMode(bonus ? 'bonus' : moves <= 5 ? 'tense' : 'level');
    $('coinNumGame').textContent = fmt(save.coins);
    const s3 = LV.stars[2];
    $('scoreFill').style.width = Math.min(100, (prog.score / s3) * 100) + '%';
    const m1 = Math.max(LV.stars[0], LV.stars[1] * 0.35);
    $('mark1').style.left = (m1 / s3) * 100 + '%';
    $('mark2').style.left = (LV.stars[1] / s3) * 100 + '%';
    $('mark3').style.left = '97%';
    const status = Logic.goalStatus(LV, prog, S);
    setOn($('mark1'), status.every(s => s.done));
    setOn($('mark2'), prog.score >= LV.stars[1]);
    setOn($('mark3'), prog.score >= s3);
    status.forEach((st, i) => {
      const el = $('goal' + i);
      if (!el) return;
      const txt = st.done ? '✓' : st.goal.type === 'score' ? fmt(st.goal.target) : String(Math.max(0, st.need - st.have));
      if (lastGoalText[i] !== undefined && lastGoalText[i] !== txt) {
        el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
      }
      if (lastGoalText[i] !== txt) el.querySelector('.gnum').innerHTML = st.done ? ic('check') : txt;
      lastGoalText[i] = txt;
      el.classList.toggle('done', st.done);
    });
  }
  // Score counts up instead of jumping.
  function tickScore(dt) {
    if (!prog) return;
    if (shownScore === prog.score) return;
    const diff = prog.score - shownScore;
    shownScore = diff > 0 ? Math.min(prog.score, shownScore + Math.max(10, Math.ceil(diff * dt * 8))) : prog.score;
    $('scoreNum').textContent = fmt(shownScore);
  }

  // ---------- power-ups ----------
  let aim = null;
  function updateTray() {
    BOOSTER_KEYS.forEach(k => {
      const n = save.boosters[k] || 0;
      const badge = $('pw-' + k);
      badge.innerHTML = n > 0 ? n : ic('coin') + BOOSTERS[k].price;
      badge.classList.toggle('buy', n <= 0);
      const btn = document.querySelector('.pw[data-pw="' + k + '"]');
      btn.classList.toggle('active', aim === k);
    });
  }
  function nope(btn) { btn.classList.remove('nope'); void btn.offsetWidth; btn.classList.add('nope'); Sfx.bad(); }
  document.querySelectorAll('.pw').forEach(btn => btn.addEventListener('click', () => {
    Sfx.unlock();
    const k = btn.dataset.pw;
    if (!S || ended) return;
    if (aim === k) { aim = null; aimCell = null; aimPointer = null; $('aimHint').hidden = true; updateTray(); Sfx.tap(); return; }
    if (phase !== 'idle') { nope(btn); return; }
    if ((save.boosters[k] || 0) <= 0) {
      if (save.coins < BOOSTERS[k].price) { nope(btn); showCombo('Need coins', 1); return; }
      save.coins -= BOOSTERS[k].price;
      save.boosters[k] = 1;
      persist();
      Sfx.coin();
    } else Sfx.tap();
    aim = k;
    selected = null; hint = null; idleT = 0;
    aimCell = null; aimPointer = null;
    setAimText();
    $('aimHint').hidden = false;
    updateTray(); updateHud();
  }));
  function setAimText() {
    if (!aim) return;
    const b = BOOSTERS[aim];
    $('aimHint').innerHTML = ic(b.icon) + (aimPointer === null ? b.aim
      : aimCell ? 'Let go to use it' : 'Slide back onto the board, or let go to cancel');
  }
  function fireBooster(cell) {
    const k = aim;
    const res = Logic.useBooster(S, k, cell.r, cell.c);
    if (res) res.booster = k;
    aim = null; aimCell = null; aimPointer = null;
    $('aimHint').hidden = true;
    if (!res) { updateTray(); return; }
    save.boosters[k]--;
    persist();
    updateTray();
    hint = null; idleT = 0; cascade = 1; turnRank = 0;
    if (k === 'hammer') { Sfx.boom(); shake = 0.5; }
    beginClear(res);
  }

  function showCombo(text, rank) {
    const el = $('combo');
    el.textContent = text;
    el.className = 'combo r' + (rank || 3);
    void el.offsetWidth;
    el.classList.add('show');
  }

  // Praise for good moves. Only ever goes UP within one move, so a long
  // chain climbs Nice -> Great -> Awesome -> ...
  const PRAISE = ['', 'Nice!', 'Great!', 'Awesome!', 'Brilliant!', 'Unreal!', 'GLOWING!'];
  let turnRank = 0;
  function praise(rank, text) {
    if (rank <= turnRank) return;
    turnRank = rank;
    showCombo(text || PRAISE[Math.min(rank, 6)], Math.min(rank, 6));
    Sfx.praise(Math.min(rank, 6));
  }

  // ---------- input ----------
  function cellAt(e) {
    const rect = canvas.getBoundingClientRect();
    const c = Math.floor((e.clientX - rect.left - ox) / cs);
    const r = Math.floor((e.clientY - rect.top - oy) / cs);
    return S && Logic.inside(S, r, c) ? { r, c } : null;
  }
  canvas.addEventListener('pointerdown', e => {
    Sfx.unlock();
    if (phase !== 'idle' || ended) return;
    const cell = cellAt(e);
    if (aim) {
      // Aim mode: finger down shows the preview, lifting fires, sliding off cancels.
      aimPointer = e.pointerId; aimCell = cell;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      setAimText();
      if (cell) Sfx.tap();
      return;
    }
    if (!cell) { selected = null; return; }
    drag = { start: cell, x: e.clientX, y: e.clientY, moved: false };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  canvas.addEventListener('pointermove', e => {
    if (aim && aimPointer === e.pointerId) {
      const cell = cellAt(e);
      if ((cell && aimCell && cell.r === aimCell.r && cell.c === aimCell.c) || (!cell && !aimCell)) return;
      aimCell = cell; setAimText();
      if (cell) Sfx.tap();
      return;
    }
    if (!drag || drag.moved) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < cs * 0.3) return;
    drag.moved = true;
    const a = drag.start;
    const b = Math.abs(dx) > Math.abs(dy) ? { r: a.r, c: a.c + Math.sign(dx) } : { r: a.r + Math.sign(dy), c: a.c };
    selected = null;
    trySwap(a, b);
  });
  canvas.addEventListener('pointerup', e => {
    if (aim && aimPointer === e.pointerId) {
      const cell = aimCell;
      aimPointer = null; aimCell = null;
      if (cell && phase === 'idle' && !ended) fireBooster(cell);
      else setAimText();
      return;
    }
    if (!drag) return;
    if (!drag.moved) {
      const p = drag.start;
      if (selected && Math.abs(selected.r - p.r) + Math.abs(selected.c - p.c) === 1) { const a = selected; selected = null; trySwap(a, p); }
      else if (selected && selected.r === p.r && selected.c === p.c) selected = null;
      else { selected = p; Sfx.tap(); }
    }
    drag = null;
  });
  canvas.addEventListener('pointercancel', () => { drag = null; aimPointer = null; aimCell = null; if (aim) setAimText(); });

  function trySwap(a, b) {
    if (phase !== 'idle' || ended) return;
    if (!Logic.inside(S, b.r, b.c) || Math.abs(a.r - b.r) + Math.abs(a.c - b.c) !== 1) return;
    const ga = S.grid[a.r][a.c], gb = S.grid[b.r][b.c];
    if (!ga || !gb) return;
    hint = null; idleT = 0; turnRank = 0;
    const res = Logic.startSwap(S, a, b);
    swapAnim = { ga, gb, a, b, t: 0, res, bounced: false };
    phase = 'swap';
    Sfx.swap();
  }

  function updateSwap(dt) {
    const A = swapAnim, T = 0.15;
    A.t += dt;
    let p;
    if (A.res.valid) p = Math.min(1, A.t / T);
    else { const u = A.t / T; p = u < 1 ? u : Math.max(0, 2 - u); if (u >= 1 && !A.bounced) { A.bounced = true; Sfx.bad(); } }
    const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    A.ga.x = A.a.c + (A.b.c - A.a.c) * e; A.ga.y = A.a.r + (A.b.r - A.a.r) * e;
    A.gb.x = A.b.c + (A.a.c - A.b.c) * e; A.gb.y = A.b.r + (A.a.r - A.b.r) * e;
    if (A.res.valid && A.t >= T) {
      [A.ga, A.gb].forEach(g => { g.x = g.c; g.y = g.r; });
      swapAnim = null;
      moves--; cascade = 1;
      beginClear(A.res);
    } else if (!A.res.valid && A.t >= 2 * T) {
      [A.ga, A.gb].forEach(g => { g.x = g.c; g.y = g.r; });
      swapAnim = null;
      phase = 'idle';
    }
  }

  // ---------- clearing and falling ----------
  function beginClear(res) {
    const iceBefore = [];
    res.clear.forEach(k => { const [r, c] = Logic.unkey(k); if (S.ice[r][c] > 0 && S.grid[r][c]) iceBefore.push([r, c]); });
    const out = Logic.applyClear(S, res.clear, res.creates);
    const pts = Logic.scoreFor(out.removed.length, out.created.length, cascade);
    Logic.addClear(prog, out, cascade);

    let sx = 0, sy = 0;
    out.removed.forEach(g => {
      dying.push({ g, t: 0, x: g.x, y: g.y });
      burst(g.x, g.y, colorOf(g), g.special && g.special !== 'spent' ? 14 : 7);
      sx += g.x; sy += g.y;
    });
    iceBefore.forEach(([r, c]) => burst(c, r, '#bff4ff', 10, true));
    out.created.forEach(g => { g.pop = 0.3; });
    if (out.removed.length) {
      floats.push({ x: sx / out.removed.length, y: sy / out.removed.length, text: '+' + fmt(pts), life: 0.9, max: 0.9, color: colorOf(out.removed[0]) });
    }

    let big = false;
    res.effects.forEach(ef => {
      effects.push(Object.assign({ life: 0.5, max: 0.5 }, ef));
      if (ef.type === 'row' || ef.type === 'col') { shake = Math.max(shake, 0.25); }
      if (ef.type === 'blast' || ef.type === 'nova') { shake = Math.max(shake, ef.type === 'nova' ? 1 : 0.6); big = true; }
      if (ef.type === 'prism') { shake = Math.max(shake, 0.5); big = true; }
    });
    if (res.effects.some(e => e.type === 'prism' || e.type === 'nova')) Sfx.prism();
    if (res.effects.some(e => e.type === 'blast' || e.type === 'nova')) Sfx.boom();
    else if (res.effects.some(e => e.type === 'row' || e.type === 'col')) Sfx.line();
    Sfx.pop(cascade);
    if (out.created.length) Sfx.make();
    if (big && navigator.vibrate) { try { navigator.vibrate(18); } catch (e) { /* ignore */ } }
    if (!bonus) {
      const made = out.created.map(g => g.special);
      if (cascade >= 2) praise(cascade - 1);
      if (made.includes('prism')) praise(3, 'Prism!');
      else if (made.includes('bomb')) praise(2);
      else if (made.length) praise(1);
      if (cascade === 1 && res.effects.length >= 2 && !res.booster) praise(3, 'Mega combo!');
      if (out.removed.length >= 15) praise(Math.min(5, 2 + Math.floor(out.removed.length / 15)));
    }

    updateHud();
    wait(res.effects.length ? 0.3 : 0.18, () => {
      Logic.collapse(S);
      phase = 'fall';
    });
  }

  function updateFall(dt) {
    let moving = false;
    for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) {
      const g = S.grid[r][c];
      if (!g) continue;
      g.x = g.c;
      if (g.y < g.r) {
        g.vy = Math.min((g.vy || 0) + 70 * dt, 24);
        g.y += g.vy * dt;
        if (g.y >= g.r) { g.y = g.r; g.vy = 0; g.land = 0.14; } else moving = true;
      } else if (g.y > g.r) g.y = g.r;
    }
    if (!moving) afterFall();
  }

  function afterFall() {
    const res = Logic.nextCascade(S);
    if (res) { cascade++; beginClear(res); return; }
    settle();
  }

  function settle() {
    cascade = 1;
    if (Logic.goalsDone(LV, prog, S)) {
      if (!bonus) {
        bonus = true;
        showCombo(moves > 0 ? 'Bonus time!' : 'Level complete!');
        Sfx.win();
        updateHud();
        return wait(0.9, settle);
      }
      if (moves > 0) {
        moves--;
        updateHud();
        const res = Logic.bonusStep(S);
        if (res) return wait(0.08, () => beginClear(res));
        return wait(0.05, settle);
      }
      const sp = Logic.triggerSpecial(S);
      if (sp) return wait(0.12, () => beginClear(sp));
      return wait(0.6, showWin);
    }
    if (moves <= 0) return wait(0.45, showLose);
    if (!Logic.findMove(S)) {
      showCombo('Shuffle!');
      Sfx.shuffle();
      Logic.shuffle(S);
      for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) {
        const g = S.grid[r][c];
        if (g) { g.x = c; g.y = r - S.rows - 1 - Math.random() * 0.6; g.vy = 0; }
      }
      phase = 'fall';
      return;
    }
    phase = 'idle'; idleT = 0;
  }

  function showWin() {
    ended = true; phase = 'off';
    Music.setMode('bonus'); Music.duck(2.2);
    const wonBefore = (save.stars[lvIdx] || 0) > 0;
    const stars = Logic.starsFor(LV, prog.score);
    const best = Math.max(save.best[lvIdx] || 0, prog.score);
    const newBest = prog.score > (save.best[lvIdx] || 0) && save.best[lvIdx];
    save.stars[lvIdx] = Math.max(save.stars[lvIdx] || 0, stars);
    save.best[lvIdx] = best;
    save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, lvIdx + 2));
    const t = todayKey();
    if (save.lastWinDay !== t) {
      save.streak = save.lastWinDay === yesterdayKey() ? save.streak + 1 : 1;
      save.lastWinDay = t;
    }
    // Rewards: coins every win, plus a random power-up gift some of the time.
    const firstClear = !wonBefore;
    const coins = 10 + stars * 10 + (firstClear ? 20 : 0) + (LV.tier === 'h' ? 20 : 0);
    save.coins += coins;
    const gift = Math.random() < (LV.tier === 'h' ? 0.9 : 0.45) ? randomBooster() : null;
    if (gift) save.boosters[gift]++;
    persist();
    const last = lvIdx === LEVELS.length - 1;
    openModal(
      '<h2>Level ' + (lvIdx + 1) + '</h2><p class="sub">Complete</p>' +
      '<div class="big-stars"><span>' + ic('star') + '</span><span>' + ic('star') + '</span><span>' + ic('star') + '</span></div>' +
      '<div class="final-score"><small>Score</small>' + fmt(prog.score) + (newBest ? '<div class="best">New best</div>' : '') + '</div>' +
      '<div class="rewards">' + rewardChip(ic('coin') + '+' + coins, true, 1.3) + (gift ? rewardChip(ic('gift') + ic(BOOSTERS[gift].icon) + '+1', false, 1.5) : '') + '</div>' +
      (last ? '<p class="sub">You beat every level. More are coming soon.</p>' : '') +
      '<div class="row"><button class="btn btn-big" data-act="next">' + (last ? 'Map' : 'Next level') + '</button></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn btn-ghost" data-act="replay">Replay</button><button class="btn btn-ghost" data-act="map">Map</button></div>',
      {
        next: () => (last ? goMap() : openLevel(lvIdx + 1)),
        replay: () => { closeModal(); startLevel(lvIdx); },
        map: goMap
      }
    );
    const spans = card.querySelectorAll('.big-stars span');
    for (let i = 0; i < stars; i++) {
      setTimeout(() => { spans[i].classList.add('on'); Sfx.star(i); }, 350 + i * 380);
    }
  }

  function showLose() {
    ended = true; phase = 'off';
    const st = Logic.goalStatus(LV, prog, S);
    const left = st.filter(s => !s.done);
    const ratio = Math.min.apply(null, left.map(s => s.have / s.need));
    const remaining = left.reduce((a, s) => a + (s.goal.type === 'score' ? 0 : s.need - s.have), 0);
    const near = ratio >= 0.75 || (remaining > 0 && remaining <= 4 && left.every(s => s.goal.type !== 'score'));
    const chips = left.map(s => s.goal.type === 'score'
      ? '<div class="goal"><span class="gi">' + ic('target', 'ic-target') + '</span><span class="gnum">' + fmt(s.need - s.have) + ' pts</span></div>'
      : goalChip(s)).join('');
    Sfx.lose();
    Music.setMode('map'); Music.duck(1.4);
    // Keep going: 5 more moves for coins. Price rises each time on the same attempt.
    const price = PLUS5_PRICE * (plusUsed + 1);
    const canPay = save.coins >= price;
    openModal(
      '<h2>' + (near ? 'So close' : 'Out of moves') + '</h2>' +
      '<p class="sub">' + (near ? 'You were almost there. Still needed:' : 'Still needed:') + '</p>' +
      '<div class="goals-big">' + chips + '</div>' +
      '<div class="row"><button class="btn btn-big btn-coin" data-act="plus5"' + (canPay ? '' : ' disabled') + '>+5 moves ' + ic('coin') + price + '</button></div>' +
      (canPay ? '' : '<p class="sub" style="margin:10px 0 0">You have ' + fmt(save.coins) + ' coins. Win levels to earn more.</p>') +
      '<div class="row" style="margin-top:10px"><button class="btn' + (near ? ' btn-alt' : '') + '" data-act="retry">Retry</button><button class="btn btn-ghost" data-act="map">Map</button></div>',
      {
        plus5: () => {
          if (save.coins < price) return;
          save.coins -= price; persist();
          plusUsed++;
          moves = 5; ended = false;
          closeModal();
          Sfx.coin();
          showCombo('+5 moves!', 2);
          updateHud();
          phase = 'idle'; idleT = 0;
        },
        retry: () => { closeModal(); startLevel(lvIdx); },
        map: goMap
      }
    );
  }

  $('backBtn').addEventListener('click', () => {
    if (!S || ended) return;
    Sfx.tap();
    openModal(
      '<h2>Paused</h2><p class="sub">Leaving ends this level.</p>' +
      soundToggles() +
      '<div class="row"><button class="btn btn-big" data-act="resume">Keep playing</button></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn btn-ghost" data-act="quit">Quit level</button></div>',
      Object.assign({ resume: closeModal, quit: goMap }, soundActs())
    );
  });

  // ---------- particles and effects ----------
  function burst(cx, cy, color, n, ice) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (0.8 + Math.random() * 2.6) * (ice ? 0.8 : 1);
      particles.push({ x: cx + 0.5, y: cy + 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.2, life: 0.5 + Math.random() * 0.4, max: 0.9, color, size: 0.05 + Math.random() * 0.07, sq: !!ice });
    }
  }

  let plusUsed = 0;
  // Hint: after a short pause, point at the move that helps the goals most.
  const HINT_AFTER = 4;
  let hintT = 0;
  function hintFocus() {
    const st = Logic.goalStatus(LV, prog, S).filter(x => !x.done);
    return {
      colors: st.filter(x => x.goal.type === 'collect').map(x => x.goal.color),
      ice: st.some(x => x.goal.type === 'ice')
    };
  }
  function update(dt) {
    time += dt;
    tickScore(dt);
    shake = Math.max(0, shake - dt * 2.5);
    particles = particles.filter(p => {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 7 * dt; p.vx *= 0.985;
      return p.life > 0;
    });
    effects = effects.filter(e => (e.life -= dt) > 0);
    floats = floats.filter(f => { f.life -= dt; f.y -= dt * 0.9; return f.life > 0; });
    dying = dying.filter(d => (d.t += dt) < 0.26);
    if (S) for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) {
      const g = S.grid[r][c];
      if (!g) continue;
      if (g.pop > 0) g.pop = Math.max(0, g.pop - dt);
      if (g.land > 0) g.land = Math.max(0, g.land - dt);
    }
    if (phase === 'swap') updateSwap(dt);
    else if (phase === 'fall') updateFall(dt);
    else if (phase === 'wait') {
      timer -= dt;
      if (timer <= 0) { phase = 'busy'; const f = onTimer; onTimer = null; f(); }
    } else if (phase === 'idle') {
      idleT += dt;
      if (idleT > HINT_AFTER && !hint && !aim) { hint = Logic.bestMove(S, hintFocus()); hintT = 0; }
      if (hint) hintT += dt;
    }
  }

  // ---------- drawing ----------
  function drawBoard() {
    // panel behind the cells
    ctx.fillStyle = '#0c0c0f';
    for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) {
      if (S.hole[r][c]) continue;
      roundRect(ctx, ox + c * cs - 4, oy + r * cs - 4, cs + 8, cs + 8, cs * 0.2);
      ctx.fill();
    }
    for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) {
      if (S.hole[r][c]) continue;
      ctx.fillStyle = (r + c) % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.065)';
      roundRect(ctx, ox + c * cs + 2, oy + r * cs + 2, cs - 4, cs - 4, cs * 0.18);
      ctx.fill();
      const ice = S.ice[r][c];
      if (ice) {
        const x = ox + c * cs + 3, y = oy + r * cs + 3, w = cs - 6;
        const g = ctx.createLinearGradient(x, y, x + w, y + w);
        g.addColorStop(0, ice > 1 ? 'rgba(200,245,255,0.75)' : 'rgba(170,235,255,0.45)');
        g.addColorStop(1, ice > 1 ? 'rgba(80,170,255,0.6)' : 'rgba(60,150,255,0.3)');
        ctx.fillStyle = g;
        roundRect(ctx, x, y, w, w, cs * 0.16); ctx.fill();
        ctx.strokeStyle = 'rgba(220,250,255,0.85)'; ctx.lineWidth = ice > 1 ? 2.5 : 1.5; ctx.stroke();
        if (ice > 1) {
          ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(x + w * 0.2, y + w * 0.15); ctx.lineTo(x + w * 0.45, y + w * 0.4); ctx.lineTo(x + w * 0.38, y + w * 0.7);
          ctx.moveTo(x + w * 0.45, y + w * 0.4); ctx.lineTo(x + w * 0.8, y + w * 0.5); ctx.stroke();
        }
      }
    }
  }

  function drawGem(g, x, y, scale, alpha) {
    const cx = ox + (x + 0.5) * cs, cy = oy + (y + 0.5) * cs;
    const look = g.special === 'spent' ? (g.color < 0 ? 'prism' : null) : g.special;
    let s = cs * scale;
    if (look === 'bomb') s *= 1 + 0.05 * Math.sin(time * 7);
    ctx.globalAlpha = alpha;
    if (look === 'prism') {
      const b = s * (1 + 0.04 * Math.sin(time * 3));
      ctx.drawImage(sprite(-1, 'prism'), cx - b / 2, cy - b / 2, b, b);
    } else {
      let sxs = s, sys = s;
      if (g.land > 0) { const k = g.land / 0.14; sxs = s * (1 + 0.1 * k); sys = s * (1 - 0.1 * k); }
      ctx.drawImage(sprite(g.color, look), cx - sxs / 2, cy - sys / 2 + (s - sys) / 2, sxs, sys);
    }
    ctx.globalAlpha = 1;
  }

  function drawEffects() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    effects.forEach(e => {
      const k = e.life / e.max;
      const col = e.color >= 0 ? COLORS[e.color] : '#ffffff';
      if (e.type === 'row' || e.type === 'col') {
        const thick = cs * (0.25 + 0.6 * k);
        const g = e.type === 'row'
          ? ctx.createLinearGradient(0, oy + (e.r + 0.5) * cs - thick / 2, 0, oy + (e.r + 0.5) * cs + thick / 2)
          : ctx.createLinearGradient(ox + (e.c + 0.5) * cs - thick / 2, 0, ox + (e.c + 0.5) * cs + thick / 2, 0);
        g.addColorStop(0, rgba(col, 0)); g.addColorStop(0.5, 'rgba(255,255,255,' + k + ')'); g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g;
        if (e.type === 'row') ctx.fillRect(ox - cs * 0.3, oy + (e.r + 0.5) * cs - thick / 2, cs * (S.cols + 0.6), thick);
        else ctx.fillRect(ox + (e.c + 0.5) * cs - thick / 2, oy - cs * 0.3, thick, cs * (S.rows + 0.6));
      } else if (e.type === 'blast' || e.type === 'nova' || e.type === 'smash') {
        const cx = ox + (e.c + 0.5) * cs, cy = oy + (e.r + 0.5) * cs;
        const maxR = e.type === 'nova' ? cs * Math.max(S.rows, S.cols) : e.type === 'smash' ? cs * 1.1 : cs * (e.radius + 0.7) * 1.4;
        const rad = maxR * (1 - k * k);
        const g = ctx.createRadialGradient(cx, cy, rad * 0.3, cx, cy, rad);
        g.addColorStop(0, rgba(col, 0)); g.addColorStop(0.8, 'rgba(255,255,255,' + 0.7 * k + ')'); g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
      } else if (e.type === 'prism') {
        const cx = ox + (e.c + 0.5) * cs, cy = oy + (e.r + 0.5) * cs;
        ctx.strokeStyle = rgba(col, k); ctx.lineWidth = 3 * k + 1; ctx.shadowColor = col; ctx.shadowBlur = 12;
        ctx.beginPath();
        (e.targets || []).forEach(([r, c]) => { ctx.moveTo(cx, cy); ctx.lineTo(ox + (c + 0.5) * cs, oy + (r + 0.5) * cs); });
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    });
    particles.forEach(p => {
      const k = p.life / p.max;
      ctx.fillStyle = p.sq ? 'rgba(220,250,255,' + k + ')' : rgba(p.color, k);
      const px = ox + p.x * cs, py = oy + p.y * cs, sz = p.size * cs * (0.5 + k);
      if (p.sq) ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
      else { ctx.beginPath(); ctx.arc(px, py, sz, 0, Math.PI * 2); ctx.fill(); }
    });
    ctx.restore();
    floats.forEach(f => {
      const k = f.life / f.max;
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.font = Math.round(cs * 0.48) + 'px Anton, "Arial Narrow", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      const x = ox + (f.x + 0.5) * cs, y = oy + (f.y + 0.5) * cs;
      ctx.strokeText(f.text, x, y);
      ctx.fillStyle = '#fff';
      ctx.fillText(f.text, x, y);
      ctx.globalAlpha = 1;
    });
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!S || !cs) return;
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 12, (Math.random() - 0.5) * shake * 12);
    drawBoard();

    // selection ring
    if (selected) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      roundRect(ctx, ox + selected.c * cs + 2, oy + selected.r * cs + 2, cs - 4, cs - 4, cs * 0.2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath(); ctx.rect(ox - cs, oy - 2, cs * (S.cols + 2), cs * (S.rows + 1)); ctx.clip();
    const showHint = hint && phase === 'idle' && !aim && !selected && !drag;
    // The two hint gems glow and nudge toward each other, showing which way to swipe.
    let nudge = 0;
    if (showHint) {
      const cyc = (hintT % 1.4) / 1.4;
      nudge = cyc < 0.5 ? Math.sin(cyc * 2 * Math.PI) * 0.16 : 0;
      const a = hint[0], b = hint[1];
      const fade = Math.min(1, hintT * 2);
      ctx.save();
      roundRect(ctx, ox + Math.min(a.c, b.c) * cs + 2, oy + Math.min(a.r, b.r) * cs + 2,
        (Math.abs(a.c - b.c) + 1) * cs - 4, (Math.abs(a.r - b.r) + 1) * cs - 4, cs * 0.22);
      ctx.fillStyle = 'rgba(255,255,255,' + 0.1 * fade + ')'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.6 + 0.3 * Math.sin(time * 5)) * fade + ')';
      ctx.lineWidth = 2.5; ctx.stroke();
      ctx.restore();
    }
    const aimSet = aimView();
    for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) {
      const g = S.grid[r][c];
      if (!g) continue;
      let sc = 1, dx = 0, dy = 0;
      if (g.pop > 0) sc = 1 + g.pop * 1.4;
      if (showHint) {
        const [a, b] = hint;
        if (a.r === r && a.c === c) { dx = (b.c - a.c) * nudge; dy = (b.r - a.r) * nudge; sc = 1.06; }
        else if (b.r === r && b.c === c) { dx = (a.c - b.c) * nudge; dy = (a.r - b.r) * nudge; sc = 1.06; }
      }
      if (selected && selected.r === r && selected.c === c) sc = 1.08 + 0.04 * Math.sin(time * 8);
      let alpha = 1;
      if (aimSet) {
        if (aimSet.has(Logic.key(r, c))) { sc = 1.08 + 0.05 * Math.sin(time * 12); dx = (Math.random() - 0.5) * 0.04; }
        else alpha = 0.35;
      }
      drawGem(g, g.x + dx, g.y + dy, sc, alpha);
    }
    dying.forEach(d => {
      const k = d.t / 0.26;
      drawGem(d.g, d.x, d.y, 1 + k * 0.35, 1 - k);
    });
    ctx.restore();
    if (aimSet) drawAim(aimSet);
    drawEffects();
  }

  // ---------- power-up aim preview ----------
  // While a finger is down in aim mode, show exactly which gems the power-up hits.
  let aimCell = null, aimPointer = null;
  function aimView() {
    if (!aim || !aimCell || phase !== 'idle') return null;
    const t = Logic.boosterTargets(S, aim, aimCell.r, aimCell.c);
    return t ? t.clear : null;
  }
  function drawAim(set) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    set.forEach(k => {
      const [r, c] = Logic.unkey(k);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.12 + 0.06 * Math.sin(time * 10)) + ')';
      roundRect(ctx, ox + c * cs + 2, oy + r * cs + 2, cs - 4, cs - 4, cs * 0.18); ctx.fill();
    });
    ctx.restore();
    const x = ox + (aimCell.c + 0.5) * cs, y = oy + (aimCell.r + 0.5) * cs, R = cs * 0.62;
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([u, v]) => { ctx.moveTo(x + u * R * 0.7, y + v * R * 0.7); ctx.lineTo(x + u * R * 1.25, y + v * R * 1.25); });
    ctx.stroke();
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (S) { update(dt); draw(); }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------- start ----------
  $('playBtn').addEventListener('click', () => {
    Sfx.unlock(); Sfx.tap();
    Music.setEnabled(save.music);
    show('map');
    buildMap();
    if (save.unlocked === 1 && !save.stars[0]) openLevel(0);
    else autoGift();
  });
  // ---------- sound settings: music and effects switch separately ----------
  function soundToggles() {
    const row = (act, icon, label, on) =>
      '<button class="toggle" data-act="' + act + '" aria-pressed="' + on + '">' + ic(icon) +
      '<span>' + label + '</span><i class="switch" aria-hidden="true"></i></button>';
    return '<div class="toggles">' + row('tgMusic', 'music', 'Music', save.music) + row('tgSfx', 'sound', 'Sound effects', !save.muted) + '</div>';
  }
  function soundIcon() { $('soundBtn').innerHTML = ic(!save.music && save.muted ? 'mute' : 'sound'); }
  function soundActs() {
    const mark = (act, on) => { const b = card.querySelector('[data-act="' + act + '"]'); if (b) b.setAttribute('aria-pressed', on); };
    return {
      tgMusic: () => { save.music = !save.music; persist(); Music.setEnabled(save.music); mark('tgMusic', save.music); soundIcon(); },
      tgSfx: () => { save.muted = !save.muted; Sfx.setMuted(save.muted); persist(); mark('tgSfx', !save.muted); soundIcon(); if (!save.muted) Sfx.tap(); }
    };
  }
  $('soundBtn').addEventListener('click', () => {
    Sfx.unlock(); Sfx.tap();
    openModal('<h2>Sound</h2><p class="sub">Music plays quietly under the game.</p>' + soundToggles() +
      '<div class="row"><button class="btn btn-big" data-act="done">Done</button></div>',
      Object.assign({ done: closeModal }, soundActs()));
  });
  window.addEventListener('resize', () => { if ($('map').classList.contains('active')) buildMap(); });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  // Small hook so automated checks can read the game state.
  window.__glowfall = { get state() { return S; }, get geom() { return { ox, oy, cs }; }, get phase() { return phase; }, step(n) { for (let i = 0; i < n && S; i++) update(1 / 60); if (S) draw(); }, get moves() { return moves; }, get score() { return prog && prog.score; }, startLevel, openLevel };
})();
