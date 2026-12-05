/* Glowfall game rules. No drawing code here, so the same file runs in the
   browser (window.Logic) and in Node for tests and level tuning. */
(function (root) {
  'use strict';

  let nextId = 1;
  function gem(color, special) {
    return { id: nextId++, color: color, special: special || null, r: 0, c: 0, x: 0, y: 0, vy: 0, scale: 1 };
  }
  const key = (r, c) => r * 32 + c;
  const unkey = k => [k >> 5, k & 31];

  // Small seeded random generator so simulations are repeatable.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- board setup ----------
  function createState(level, rand) {
    const layout = level.layout;
    const rows = layout.length, cols = layout[0].length;
    const s = { rows, cols, colors: level.colors, rand: rand || Math.random, grid: [], hole: [], ice: [] };
    for (let r = 0; r < rows; r++) {
      s.grid.push(new Array(cols).fill(null));
      s.hole.push([]);
      s.ice.push([]);
      for (let c = 0; c < cols; c++) {
        const ch = layout[r][c];
        s.hole[r].push(ch === '#');
        s.ice[r].push(ch === '1' ? 1 : ch === '2' ? 2 : 0);
      }
    }
    fill(s);
    return s;
  }

  function inside(s, r, c) { return r >= 0 && r < s.rows && c >= 0 && c < s.cols && !s.hole[r][c]; }
  function randColor(s) { return Math.floor(s.rand() * s.colors); }
  // Colour used for matching. Prisms and spent specials never match.
  function mc(g) { return g && g.special !== 'prism' && g.special !== 'spent' ? g.color : -1; }
  function isLineOrBomb(g) { return !!g && (g.special === 'h' || g.special === 'v' || g.special === 'bomb'); }
  function place(s, r, c, g) { s.grid[r][c] = g; if (g) { g.r = r; g.c = c; } }

  function makesRun(s, r, c, col) {
    if (c >= 2 && mc(s.grid[r][c - 1]) === col && mc(s.grid[r][c - 2]) === col) return true;
    if (r >= 2 && mc(s.grid[r - 1][c]) === col && mc(s.grid[r - 2][c]) === col) return true;
    return false;
  }

  // Fill with no ready-made matches and at least one possible move.
  function fill(s) {
    for (let attempt = 0; attempt < 200; attempt++) {
      for (let r = 0; r < s.rows; r++) {
        for (let c = 0; c < s.cols; c++) {
          if (s.hole[r][c]) { s.grid[r][c] = null; continue; }
          let col, tries = 0;
          do { col = randColor(s); tries++; } while (tries < 30 && makesRun(s, r, c, col));
          const g = gem(col);
          g.x = c; g.y = r;
          place(s, r, c, g);
        }
      }
      if (findMove(s)) return;
    }
  }

  // ---------- matching ----------
  function findMatches(s) {
    const runs = [];
    for (let r = 0; r < s.rows; r++) {
      let c = 0;
      while (c < s.cols) {
        const col = mc(s.grid[r][c]);
        let e = c + 1;
        if (col >= 0) {
          while (e < s.cols && mc(s.grid[r][e]) === col) e++;
          if (e - c >= 3) {
            const cells = [];
            for (let k = c; k < e; k++) cells.push([r, k]);
            runs.push({ dir: 'h', color: col, cells });
          }
        }
        c = e;
      }
    }
    for (let c = 0; c < s.cols; c++) {
      let r = 0;
      while (r < s.rows) {
        const col = mc(s.grid[r][c]);
        let e = r + 1;
        if (col >= 0) {
          while (e < s.rows && mc(s.grid[e][c]) === col) e++;
          if (e - r >= 3) {
            const cells = [];
            for (let k = r; k < e; k++) cells.push([k, c]);
            runs.push({ dir: 'v', color: col, cells });
          }
        }
        r = e;
      }
    }
    return runs;
  }

  // Turn runs into cells to clear plus special gems to create:
  // 4 in a row -> line gem, L/T shape -> bomb, 5 in a row -> prism.
  function resolveMatches(s, runs, prefer) {
    const parent = runs.map((_, i) => i);
    const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map();
    runs.forEach((run, i) => run.cells.forEach(([r, c]) => {
      const k = key(r, c);
      if (owner.has(k)) parent[find(i)] = find(owner.get(k));
      else owner.set(k, i);
    }));
    const groups = new Map();
    runs.forEach((run, i) => {
      const g = find(i);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(run);
    });

    const clear = new Set();
    const creates = [];
    const preferKeys = (prefer || []).map(p => key(p.r, p.c));
    for (const grp of groups.values()) {
      const cells = new Set();
      let longest = grp[0], hasH = false, hasV = false;
      for (const run of grp) {
        run.cells.forEach(([r, c]) => cells.add(key(r, c)));
        if (run.cells.length > longest.cells.length) longest = run;
        if (run.dir === 'h') hasH = true; else hasV = true;
      }
      cells.forEach(k => clear.add(k));

      let type = null;
      if (longest.cells.length >= 5) type = 'prism';
      else if (hasH && hasV) type = 'bomb';
      else if (longest.cells.length === 4) type = longest.dir === 'h' ? 'v' : 'h';
      if (!type) continue;

      let pos = preferKeys.find(k => cells.has(k));
      if (pos === undefined && type === 'bomb') {
        const count = new Map();
        for (const run of grp) for (const [r, c] of run.cells) {
          const k = key(r, c);
          count.set(k, (count.get(k) || 0) + 1);
        }
        for (const [k, n] of count) if (n > 1) { pos = k; break; }
      }
      if (pos === undefined) {
        const m = longest.cells[Math.floor(longest.cells.length / 2)];
        pos = key(m[0], m[1]);
      }
      const [r, c] = unkey(pos);
      creates.push({ r, c, color: type === 'prism' ? -1 : longest.color, special: type });
    }
    return { clear, creates, effects: [] };
  }

  function commonColor(s, exclude) {
    const n = new Array(s.colors).fill(0);
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
      const col = mc(s.grid[r][c]);
      if (col >= 0 && !exclude.has(key(r, c))) n[col]++;
    }
    let best = 0;
    for (let i = 1; i < n.length; i++) if (n[i] > n[best]) best = i;
    return best;
  }

  // Chain reaction: any special gem inside the clear set fires its area.
  function expand(s, clear, effects) {
    const queue = Array.from(clear);
    const seen = new Set();
    while (queue.length) {
      const k = queue.shift();
      if (seen.has(k)) continue;
      seen.add(k);
      const [r, c] = unkey(k);
      const g = s.grid[r][c];
      if (!g || !g.special || g.special === 'spent') continue;
      const area = [];
      if (g.special === 'h') {
        for (let cc = 0; cc < s.cols; cc++) area.push([r, cc]);
        effects.push({ type: 'row', r, c, color: g.color });
      } else if (g.special === 'v') {
        for (let rr = 0; rr < s.rows; rr++) area.push([rr, c]);
        effects.push({ type: 'col', r, c, color: g.color });
      } else if (g.special === 'bomb') {
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) area.push([r + dr, c + dc]);
        effects.push({ type: 'blast', r, c, radius: 1, color: g.color });
      } else if (g.special === 'prism') {
        const col = commonColor(s, clear);
        for (let rr = 0; rr < s.rows; rr++) for (let cc = 0; cc < s.cols; cc++) {
          if (mc(s.grid[rr][cc]) === col) area.push([rr, cc]);
        }
        effects.push({ type: 'prism', r, c, color: col, targets: area.slice() });
      }
      g.special = 'spent';
      for (const [rr, cc] of area) {
        if (!inside(s, rr, cc) || !s.grid[rr][cc]) continue;
        const kk = key(rr, cc);
        if (!clear.has(kk)) { clear.add(kk); queue.push(kk); }
      }
    }
    return clear;
  }

  function swapCells(s, a, b) {
    const ga = s.grid[a.r][a.c], gb = s.grid[b.r][b.c];
    place(s, a.r, a.c, gb);
    place(s, b.r, b.c, ga);
  }

  // Player swaps a and b. Returns {valid:false} (board unchanged) or the
  // cells to clear, specials to create and visual effects.
  function startSwap(s, a, b) {
    const ga = s.grid[a.r][a.c], gb = s.grid[b.r][b.c];
    if (!ga || !gb) return { valid: false };
    const effects = [];

    if (ga.special === 'prism' || gb.special === 'prism') {
      swapCells(s, a, b);
      const clear = new Set([key(a.r, a.c), key(b.r, b.c)]);
      const p = ga.special === 'prism' ? ga : gb;
      const o = p === ga ? gb : ga;
      if (o.special === 'prism') {
        p.special = 'spent'; o.special = 'spent';
        for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) if (s.grid[r][c]) clear.add(key(r, c));
        effects.push({ type: 'nova', r: p.r, c: p.c });
      } else {
        p.special = 'spent';
        const targets = [];
        const upgrade = isLineOrBomb(o) ? o.special : null;
        for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
          const g2 = s.grid[r][c];
          if (mc(g2) !== o.color) continue;
          targets.push([r, c]);
          if (upgrade && g2 !== o && !g2.special) g2.special = upgrade === 'bomb' ? 'bomb' : (s.rand() < 0.5 ? 'h' : 'v');
          clear.add(key(r, c));
        }
        effects.push({ type: 'prism', r: p.r, c: p.c, color: o.color, targets });
      }
      expand(s, clear, effects);
      return { valid: true, clear, creates: [], effects };
    }

    if (isLineOrBomb(ga) && isLineOrBomb(gb)) {
      swapCells(s, a, b);
      const t1 = ga.special, t2 = gb.special;
      ga.special = 'spent'; gb.special = 'spent';
      const r = b.r, c = b.c;
      const clear = new Set([key(a.r, a.c), key(b.r, b.c)]);
      const area = [];
      const lines = (t1 !== 'bomb' ? 1 : 0) + (t2 !== 'bomb' ? 1 : 0);
      if (lines === 2) {
        for (let k = 0; k < s.cols; k++) area.push([r, k]);
        for (let k = 0; k < s.rows; k++) area.push([k, c]);
        effects.push({ type: 'row', r, c, color: ga.color }, { type: 'col', r, c, color: gb.color });
      } else if (lines === 1) {
        for (let d = -1; d <= 1; d++) {
          for (let k = 0; k < s.cols; k++) area.push([r + d, k]);
          for (let k = 0; k < s.rows; k++) area.push([k, c + d]);
          if (r + d >= 0 && r + d < s.rows) effects.push({ type: 'row', r: r + d, c, color: ga.color });
          if (c + d >= 0 && c + d < s.cols) effects.push({ type: 'col', r, c: c + d, color: gb.color });
        }
      } else {
        for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) area.push([r + dr, c + dc]);
        effects.push({ type: 'blast', r, c, radius: 2, color: ga.color });
      }
      for (const [rr, cc] of area) if (inside(s, rr, cc) && s.grid[rr][cc]) clear.add(key(rr, cc));
      expand(s, clear, effects);
      return { valid: true, clear, creates: [], effects };
    }

    swapCells(s, a, b);
    const runs = findMatches(s);
    if (!runs.length) { swapCells(s, a, b); return { valid: false }; }
    const res = resolveMatches(s, runs, [a, b]);
    expand(s, res.clear, res.effects);
    return { valid: true, clear: res.clear, creates: res.creates, effects: res.effects };
  }

  // Remove cleared gems, crack ice under them, place new specials.
  function applyClear(s, clear, creates) {
    const removed = [], byColor = {};
    let ice = 0;
    for (const k of clear) {
      const [r, c] = unkey(k);
      const g = s.grid[r][c];
      if (!g) continue;
      removed.push(g);
      if (g.color >= 0) byColor[g.color] = (byColor[g.color] || 0) + 1;
      s.grid[r][c] = null;
      if (s.ice[r][c] > 0) { s.ice[r][c]--; ice++; }
    }
    const created = [];
    for (const cr of creates || []) {
      const g = gem(cr.color, cr.special);
      g.x = cr.c; g.y = cr.r;
      place(s, cr.r, cr.c, g);
      created.push(g);
    }
    return { removed, byColor, ice, created };
  }

  // Gems fall straight down (through holes) and new gems drop in from above.
  function collapse(s) {
    const spawned = [];
    for (let c = 0; c < s.cols; c++) {
      const cells = [];
      for (let r = 0; r < s.rows; r++) if (!s.hole[r][c]) cells.push(r);
      if (!cells.length) continue;
      const gems = cells.map(r => s.grid[r][c]).filter(Boolean);
      const missing = cells.length - gems.length;
      const fresh = [];
      for (let i = 0; i < missing; i++) {
        const g = gem(randColor(s));
        g.x = c;
        g.y = cells[0] - missing + i;
        fresh.push(g);
        spawned.push(g);
      }
      const all = fresh.concat(gems);
      cells.forEach((r, i) => place(s, r, c, all[i]));
    }
    // Calm refills: new gems usually avoid lining up by themselves, so one swap
    // doesn't set off a long run of automatic matches. A few lucky chains still happen.
    spawned.forEach(g => {
      if (s.rand() < LUCKY_REFILL) return;
      for (let tries = 0; tries < 12 && runThrough(s, g.r, g.c, g.color); tries++) g.color = randColor(s);
    });
    return spawned;
  }
  const LUCKY_REFILL = 0.12;
  // Would colour col at (r, c) be part of a 3+ line with the gems around it?
  function runThrough(s, r, c, col) {
    let n = 1;
    for (let k = c - 1; k >= 0 && mc(s.grid[r][k]) === col; k--) n++;
    for (let k = c + 1; k < s.cols && mc(s.grid[r][k]) === col; k++) n++;
    if (n >= 3) return true;
    n = 1;
    for (let k = r - 1; k >= 0 && mc(s.grid[k][c]) === col; k--) n++;
    for (let k = r + 1; k < s.rows && mc(s.grid[k][c]) === col; k++) n++;
    return n >= 3;
  }

  function nextCascade(s) {
    const runs = findMatches(s);
    if (!runs.length) return null;
    const res = resolveMatches(s, runs, null);
    expand(s, res.clear, res.effects);
    return res;
  }

  // ---------- moves ----------
  function matchAt(s, r, c) {
    const col = mc(s.grid[r][c]);
    if (col < 0) return false;
    let n = 1;
    for (let k = c - 1; k >= 0 && mc(s.grid[r][k]) === col; k--) n++;
    for (let k = c + 1; k < s.cols && mc(s.grid[r][k]) === col; k++) n++;
    if (n >= 3) return true;
    n = 1;
    for (let k = r - 1; k >= 0 && mc(s.grid[k][c]) === col; k--) n++;
    for (let k = r + 1; k < s.rows && mc(s.grid[k][c]) === col; k++) n++;
    return n >= 3;
  }

  function canSwap(s, a, b) {
    const ga = s.grid[a.r][a.c], gb = s.grid[b.r][b.c];
    if (!ga || !gb) return false;
    if (ga.special === 'prism' || gb.special === 'prism') return true;
    if (isLineOrBomb(ga) && isLineOrBomb(gb)) return true;
    swapCells(s, a, b);
    const ok = matchAt(s, a.r, a.c) || matchAt(s, b.r, b.c);
    swapCells(s, a, b);
    return ok;
  }

  function allMoves(s, firstOnly) {
    const out = [];
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
      if (!inside(s, r, c)) continue;
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        const r2 = r + dr, c2 = c + dc;
        if (!inside(s, r2, c2)) continue;
        const a = { r, c }, b = { r: r2, c: c2 };
        if (canSwap(s, a, b)) {
          out.push([a, b]);
          if (firstOnly) return out;
        }
      }
    }
    return out;
  }
  function findMove(s) { return allMoves(s, true)[0] || null; }

  // Rate a legal swap for the hint: bigger matches, specials, goal colours and
  // ice under the match all count. focus = { colors: [goal colours], ice: bool }.
  function rateMove(s, a, b, focus) {
    const ga = s.grid[a.r][a.c], gb = s.grid[b.r][b.c];
    if (ga.special === 'prism' || gb.special === 'prism') return 60;
    if (isLineOrBomb(ga) && isLineOrBomb(gb)) return 45;
    swapCells(s, a, b);
    const runs = findMatches(s).filter(run => run.cells.some(([r, c]) =>
      (r === a.r && c === a.c) || (r === b.r && c === b.c)));
    const seen = new Map();
    let v = 0;
    runs.forEach(run => {
      if (run.cells.length >= 5) v += 25; else if (run.cells.length === 4) v += 10;
      run.cells.forEach(([r, c]) => {
        const k = key(r, c);
        const n = (seen.get(k) || 0) + 1;
        seen.set(k, n);
        if (n === 2) v += 12; // two runs cross: L/T shape makes a bomb
        if (n > 1) return;
        v += 1;
        if (focus.colors.indexOf(run.color) >= 0) v += 3;
        if (focus.ice && s.ice[r][c]) v += 4 * s.ice[r][c];
        if (isLineOrBomb(s.grid[r][c])) v += 6; // sets off a special already on the board
      });
    });
    swapCells(s, a, b);
    return v;
  }
  function bestMove(s, focus) {
    const f = focus || { colors: [], ice: false };
    let best = null, bestV = -1;
    allMoves(s, false).forEach(m => {
      const v = rateMove(s, m[0], m[1], f);
      if (v > bestV) { bestV = v; best = m; }
    });
    return best;
  }

  function shuffle(s) {
    const cells = [], gems = [];
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
      if (s.grid[r][c]) { cells.push([r, c]); gems.push(s.grid[r][c]); }
    }
    for (let t = 0; t < 300; t++) {
      for (let i = gems.length - 1; i > 0; i--) {
        const j = Math.floor(s.rand() * (i + 1));
        [gems[i], gems[j]] = [gems[j], gems[i]];
      }
      cells.forEach(([r, c], i) => place(s, r, c, gems[i]));
      if (!findMatches(s).length && findMove(s)) return;
    }
    fill(s);
  }

  // ---------- end-of-level bonus ----------
  // Each leftover move turns a random gem into a line gem and fires it.
  function bonusStep(s) {
    const pool = [];
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
      const g = s.grid[r][c];
      if (g && !g.special) pool.push(g);
    }
    if (!pool.length) return null;
    const g = pool[Math.floor(s.rand() * pool.length)];
    g.special = s.rand() < 0.5 ? 'h' : 'v';
    const effects = [];
    const clear = expand(s, new Set([key(g.r, g.c)]), effects);
    return { clear, creates: [], effects, gem: g };
  }
  // Fire one special still sitting on the board, if any.
  function triggerSpecial(s) {
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
      const g = s.grid[r][c];
      if (g && g.special && g.special !== 'spent') {
        const effects = [];
        const clear = expand(s, new Set([key(r, c)]), effects);
        return { clear, creates: [], effects };
      }
    }
    return null;
  }

  // ---------- power-ups (no move used) ----------
  // hammer: one gem. lightning: its row + column. burst: every gem of its colour.
  // Cells a power-up hits directly (before chain reactions). Read-only, so the
  // game can preview it while the player is still aiming.
  function boosterTargets(s, type, r, c) {
    const g = inside(s, r, c) ? s.grid[r][c] : null;
    if (!g) return null;
    const clear = new Set([key(r, c)]);
    const targets = [];
    let color = g.color;
    if (type === 'lightning') {
      for (let k = 0; k < s.cols; k++) if (inside(s, r, k) && s.grid[r][k]) clear.add(key(r, k));
      for (let k = 0; k < s.rows; k++) if (inside(s, k, c) && s.grid[k][c]) clear.add(key(k, c));
    } else if (type === 'burst') {
      color = mc(g) >= 0 ? mc(g) : commonColor(s, new Set());
      for (let rr = 0; rr < s.rows; rr++) for (let cc = 0; cc < s.cols; cc++) {
        if (mc(s.grid[rr][cc]) === color) { clear.add(key(rr, cc)); targets.push([rr, cc]); }
      }
    } else if (type !== 'hammer') return null;
    return { clear, color, targets };
  }

  function useBooster(s, type, r, c) {
    const t = boosterTargets(s, type, r, c);
    if (!t) return null;
    const effects = [];
    if (type === 'hammer') effects.push({ type: 'smash', r, c, color: t.color });
    else if (type === 'lightning') effects.push({ type: 'row', r, c, color: 4 }, { type: 'col', r, c, color: 4 });
    else effects.push({ type: 'prism', r, c, color: t.color, targets: t.targets });
    expand(s, t.clear, effects);
    return { clear: t.clear, creates: [], effects };
  }

  // ---------- goals and score ----------
  function iceLeft(s) {
    let n = 0;
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) n += s.ice[r][c];
    return n;
  }
  function newProgress(s) { return { score: 0, collected: {}, iceTotal: iceLeft(s) }; }
  function addClear(prog, out, cascade) {
    prog.score += scoreFor(out.removed.length, out.created.length, cascade);
    for (const col in out.byColor) prog.collected[col] = (prog.collected[col] || 0) + out.byColor[col];
  }
  function scoreFor(removed, created, cascade) { return removed * 30 * cascade + created * 60; }
  function goalStatus(level, prog, s) {
    return level.goals.map(goal => {
      let have, need;
      if (goal.type === 'score') { have = prog.score; need = goal.target; }
      else if (goal.type === 'collect') { have = prog.collected[goal.color] || 0; need = goal.count; }
      else { need = prog.iceTotal; have = prog.iceTotal - iceLeft(s); }
      return { goal, have: Math.min(have, need), need, done: have >= need };
    });
  }
  function goalsDone(level, prog, s) { return goalStatus(level, prog, s).every(g => g.done); }
  function starsFor(level, score) {
    return score >= level.stars[2] ? 3 : score >= level.stars[1] ? 2 : 1;
  }

  const Logic = {
    rng, createState, inside, findMatches, startSwap, applyClear, collapse, nextCascade,
    canSwap, allMoves, findMove, bestMove, rateMove, shuffle, bonusStep, triggerSpecial, useBooster, boosterTargets, iceLeft, newProgress,
    addClear, scoreFor, goalStatus, goalsDone, starsFor, swapCells, key, unkey
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Logic;
  else root.Logic = Logic;
})(typeof window !== 'undefined' ? window : globalThis);
