// ================================================================
//  SNAKE — PewPlay
//  Griglia che si adatta allo schermo, cibo e frutti dorati a tempo,
//  modalità con muri o senza, velocità che cresce. Campo piatto,
//  tema chiaro/scuro del sito.
// ================================================================
(function () {
  'use strict';
  const { clamp, rand, randInt, sfx, store } = PP;

  const GAME_ID = 'snake';
  PP.id = GAME_ID;   // prefisso dei salvataggi già prima di PP.run

  // colori che cambiano con il tema del sito (chiaro / scuro)
  const THEMES = {
    dark: { bg: '#0a0a0f', board: '#14141d', check: '#181823', edge: '#2c2c3b', wall: '#22a95b', text: '#f2f2f7', muted: '#a1a1b3', bar: '#252532', big: '#f2b632', body: [148, 62, 52], eye: '#0a0a0f' },
    light: { bg: '#f7f7fa', board: '#ffffff', check: '#f4f3f8', edge: '#d6d5df', wall: '#1d9150', text: '#161622', muted: '#5f5f73', bar: '#e2e1e8', big: '#6a4af0', body: [148, 58, 42], eye: '#161622' },
  };
  let COL = THEMES.dark;
  function applyTheme() {
    const t = (window.PewPlayTheme && window.PewPlayTheme.get()) || 'dark';
    COL = THEMES[t] || THEMES.dark;
  }
  const MODES = ['Walls', 'No walls'];
  const SPEEDS = ['Relaxed', 'Normal', 'Fast'];
  const BASE_STEP = [0.16, 0.12, 0.085];

  let mode = 0;
  let speedIdx = 1;
  let cols = 20, rows = 20, cell = 24, ox = 0, oy = 0;
  let snake = [], dir = { x: 1, y: 0 }, queue = [];
  let food = null, bonus = null;
  let score = 0, eaten = 0, stepTimer = 0, stepTime = 0.12;
  let dead = false, deathT = 0;
  let swipe = null;

  function key() { return `best-${mode}-${speedIdx}`; }
  function best() { return store.get(key(), 0); }

  function layout() {
    const W = PP.W, H = PP.H;
    const top = 68;                       // spazio per il punteggio e i pulsanti
    const target = Math.min(W, H - top) / 18;
    cell = clamp(Math.floor(target), 14, 34);
    cols = clamp(Math.floor((W - 16) / cell), 10, 40);
    rows = clamp(Math.floor((H - top - 12) / cell), 10, 40);
    ox = Math.floor((W - cols * cell) / 2);
    oy = Math.floor(top + (H - top - rows * cell) / 2);
  }

  // a partita in corso la griglia resta la stessa: cambia solo la dimensione delle celle
  function refit() {
    const top = 68;
    cell = Math.max(6, Math.floor(Math.min((PP.W - 16) / cols, (PP.H - top - 12) / rows)));
    ox = Math.floor((PP.W - cols * cell) / 2);
    oy = Math.floor(top + (PP.H - top - rows * cell) / 2);
  }

  function freeCell() {
    for (let tries = 0; tries < 500; tries++) {
      const x = randInt(0, cols - 1), y = randInt(0, rows - 1);
      if (!snake.some(s => s.x === x && s.y === y) && !(food && food.x === x && food.y === y)) return { x, y };
    }
    return { x: 0, y: 0 };
  }

  function start() {
    layout();
    const cx = Math.floor(cols / 2), cy = Math.floor(rows / 2);
    snake = [{ x: cx, y: cy }, { x: cx - 1, y: cy }, { x: cx - 2, y: cy }];
    snake.forEach(s => { s.px = s.x; s.py = s.y; });
    dir = { x: 1, y: 0 }; queue = [];
    score = 0; eaten = 0; dead = false; deathT = 0;
    stepTime = BASE_STEP[speedIdx]; stepTimer = 0;
    food = freeCell(); bonus = null;
  }

  function turn(x, y) {
    const lastDir = queue.length ? queue[queue.length - 1] : dir;
    if ((x === -lastDir.x && y === -lastDir.y) || (x === lastDir.x && y === lastDir.y)) return;
    if (queue.length < 3) queue.push({ x, y });
  }

  function step() {
    if (queue.length) dir = queue.shift();
    const head = snake[0];
    let nx = head.x + dir.x, ny = head.y + dir.y;
    if (mode === 1) { nx = (nx + cols) % cols; ny = (ny + rows) % rows; }
    const hitsWall = nx < 0 || ny < 0 || nx >= cols || ny >= rows;
    const willGrow = (food && nx === food.x && ny === food.y) || (bonus && nx === bonus.x && ny === bonus.y);
    const body = willGrow ? snake : snake.slice(0, -1);
    if (hitsWall || body.some(s => s.x === nx && s.y === ny)) return die();

    snake.forEach(s => { s.px = s.x; s.py = s.y; });
    const newHead = { x: nx, y: ny, px: head.x, py: head.y };
    // con il passaggio dall'altro lato niente scivolata animata
    if (Math.abs(nx - head.x) > 1 || Math.abs(ny - head.y) > 1) { newHead.px = nx; newHead.py = ny; }
    snake.unshift(newHead);

    const cx = ox + (nx + 0.5) * cell, cy = oy + (ny + 0.5) * cell;
    if (food && nx === food.x && ny === food.y) {
      eaten++;
      const pts = 10;
      score += pts;
      PP.burst(cx, cy, ['#e5484d', '#f59a9d'], 12, 160, 3, 0.5, 0);
      PP.floatText(`+${pts}`, cx, cy - 10, COL.text, 18);
      sfx.tone(520 + Math.min(eaten, 30) * 12, 0.08, 'square', 0.12);
      food = freeCell();
      stepTime = Math.max(0.045, BASE_STEP[speedIdx] * Math.pow(0.985, eaten));
      if (!bonus && eaten % 5 === 0) bonus = { ...freeCell(), t: 6, max: 6 };
    } else if (bonus && nx === bonus.x && ny === bonus.y) {
      const pts = 20 + Math.ceil(bonus.t) * 10;
      score += pts;
      PP.burst(cx, cy, ['#f2b632', '#f8d77a'], 22, 220, 4, 0.7, 0);
      PP.floatText(`+${pts}`, cx, cy - 10, COL.big, 24);
      sfx.chord([660, 880, 1100], 0.15, 'triangle', 0.14, 0.05);
      bonus = null;
    } else {
      snake.pop();
    }
  }

  function die() {
    dead = true; deathT = 0;
    PP.shake = 10;
    const h = snake[0];
    PP.burst(ox + (h.x + 0.5) * cell, oy + (h.y + 0.5) * cell, ['#22a95b', '#7fd6a2'], 36, 260, 4, 0.9, 0);
    sfx.noise(0.35, 0.3, 900); sfx.lose();
    const b = best();
    const record = score > b;
    if (record) store.set(key(), score);
    PP.over(record && score > 0 ? 'New record' : 'Game over',
      `${MODES[mode]} · ${SPEEDS[speedIdx]} · ${score} points\nLength ${snake.length} · best ${Math.max(score, b)}`, 900);
  }

  function update(dt) {
    if (dead) { deathT += dt; return; }
    if (bonus) { bonus.t -= dt; if (bonus.t <= 0) bonus = null; }
    stepTimer += dt;
    while (stepTimer >= stepTime && !dead) { stepTimer -= stepTime; step(); }
  }

  // ── DISEGNO ──────────────────────────────────────
  function drawBoard(ctx) {
    ctx.fillStyle = COL.bg;
    ctx.fillRect(0, 0, PP.W, PP.H);
    PP.rr(ox - 6, oy - 6, cols * cell + 12, rows * cell + 12, 14);
    ctx.fillStyle = COL.board; ctx.fill();
    ctx.lineWidth = mode === 0 ? 3 : 1.5; ctx.strokeStyle = mode === 0 ? COL.wall : COL.edge;
    if (mode === 1) ctx.setLineDash([6, 8]);
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = COL.check;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if ((x + y) % 2) continue;
      ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
    }
  }

  function drawFood(ctx, f, color, glow, pulse) {
    const cx = ox + (f.x + 0.5) * cell, cy = oy + (f.y + 0.5) * cell;
    const r = cell * 0.36 * (1 + Math.sin(PP.time * 6) * 0.06 * pulse);
    PP.circle(cx, cy + 1, r, color);
    PP.circle(cx - r * 0.35, cy - r * 0.3, r * 0.24, 'rgba(255,255,255,.45)');
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(2, cell * 0.08); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.9); ctx.lineTo(cx + r * 0.25, cy - r * 1.35); ctx.stroke();
  }

  function drawSnake(ctx) {
    const t = dead ? 1 : clamp(stepTimer / stepTime, 0, 1);
    const n = snake.length;
    const pts = snake.map(s => ({ x: ox + (PP.lerp(s.px, s.x, t) + 0.5) * cell, y: oy + (PP.lerp(s.py, s.y, t) + 0.5) * cell }));
    ctx.save();
    if (dead) ctx.globalAlpha = Math.max(0.25, 1 - deathT * 1.5);
    for (let i = n - 1; i >= 0; i--) {
      const k = i / Math.max(1, n - 1);
      const r = cell * (0.44 - k * 0.12);
      const [hue, sat, lum] = COL.body;
      ctx.fillStyle = `hsl(${hue - k * 14}, ${sat}%, ${lum - k * 10}%)`;
      ctx.beginPath(); ctx.arc(pts[i].x, pts[i].y, r, 0, Math.PI * 2); ctx.fill();
      if (i > 0) {
        // collega i segmenti (salta il passaggio dall'altro lato)
        const a = pts[i], b = pts[i - 1];
        if (Math.abs(a.x - b.x) <= cell * 1.1 && Math.abs(a.y - b.y) <= cell * 1.1) {
          ctx.lineWidth = r * 2; ctx.lineCap = 'round'; ctx.strokeStyle = ctx.fillStyle;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
    }
    ctx.restore();
    // occhi
    const h = pts[0];
    const d = queue.length && !dead ? dir : dir;
    const ex = -d.y, ey = d.x;
    for (const s of [-1, 1]) {
      const x = h.x + d.x * cell * 0.12 + ex * s * cell * 0.18;
      const y = h.y + d.y * cell * 0.12 + ey * s * cell * 0.18;
      PP.circle(x, y, cell * 0.12, '#fff');
      PP.circle(x + d.x * cell * 0.04, y + d.y * cell * 0.04, cell * 0.06, dead ? '#c8323a' : COL.eye);
    }
  }

  function drawHud(ctx) {
    PP.text(`${score}`, 18, 32, 26, COL.text, 'left', 800);
    PP.text(`Best ${Math.max(best(), score)}`, 18 + ctx.measureText(`${score}`).width + 16, 33, 13, COL.muted, 'left', 700);
    if (bonus) {
      const w = Math.min(140, PP.W * 0.32);
      PP.rr(18, 50, w, 6, 3); ctx.fillStyle = COL.bar; ctx.fill();
      PP.rr(18, 50, w * (bonus.t / bonus.max), 6, 3); ctx.fillStyle = '#f2b632'; ctx.fill();
    }
  }

  function draw(ctx) {
    drawBoard(ctx);
    if (PP.state === 'menu') return;
    if (food) drawFood(ctx, food, '#e5484d', '#e5484d', 1);
    if (bonus) {
      ctx.save(); ctx.globalAlpha = bonus.t < 2 ? (Math.sin(PP.time * 20) > 0 ? 1 : 0.35) : 1;
      drawFood(ctx, bonus, '#f2b632', '#f2b632', 2.5); ctx.restore();
    }
    drawSnake(ctx);
    PP.drawFx();
    drawHud(ctx);
  }

  // ── INPUT ────────────────────────────────────────
  const KEYS = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  function keyDown(code) { const k = KEYS[code]; if (k && !dead) turn(k[0], k[1]); }
  function pointerDown(p) { swipe = { x: p.x, y: p.y, used: false }; }
  function pointerMove(p) {
    if (!swipe || swipe.used || dead) return;
    const dx = p.x - swipe.x, dy = p.y - swipe.y;
    if (Math.hypot(dx, dy) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) turn(Math.sign(dx), 0); else turn(0, Math.sign(dy));
    swipe = { x: p.x, y: p.y, used: false }; // permette di concatenare le svolte nello stesso trascinamento
  }
  function pointerUp(p) {
    if (swipe && !dead && Math.hypot(p.x - swipe.x, p.y - swipe.y) < 12) {
      // tocco: gira verso il punto toccato, rispetto alla testa
      const h = snake[0];
      const hx = ox + (h.x + 0.5) * cell, hy = oy + (h.y + 0.5) * cell;
      const dx = p.x - hx, dy = p.y - hy;
      if (dir.x !== 0) turn(0, Math.sign(dy) || 1); else turn(Math.sign(dx) || 1, 0);
    }
    swipe = null;
  }

  // ── SCREENSHOT ───────────────────────────────────
  function demo(n) {
    layout();
    const path = [];
    const cx = Math.floor(cols / 2), cy = Math.floor(rows / 2);
    const len = n === 1 ? 14 : n === 2 ? 26 : 9;
    // serpente a zig-zag
    let x = cx + 4, y = cy, d = -1;
    for (let i = 0; i < len; i++) {
      path.push({ x, y, px: x, py: y });
      if (i % 6 === 5) { y += 1; d = -d; } else x += d;
    }
    path.forEach(p => { p.x = clamp(p.x, 0, cols - 1); p.y = clamp(p.y, 0, rows - 1); p.px = p.x; p.py = p.y; });
    snake = path; dir = { x: 1, y: 0 };
    score = n === 1 ? 180 : n === 2 ? 470 : 90; eaten = len;
    food = { x: clamp(cx + 7, 0, cols - 1), y: clamp(cy - 2, 0, rows - 1) };
    bonus = n !== 3 ? { x: clamp(cx - 6, 0, cols - 1), y: clamp(cy + 3, 0, rows - 1), t: 4.2, max: 6 } : null;
    stepTime = 999;
    if (n === 2) PP.burst(ox + (food.x + 0.5) * cell, oy + (food.y + 0.5) * cell, ['#e5484d', '#f59a9d'], 14, 140, 3, 0.9, 0);
  }

  // ── SCHERMATA INIZIALE ───────────────────────────
  const segBtns = Array.from(document.querySelectorAll('.seg-btn'));
  const recordEl = document.getElementById('record');
  function paintMenu() {
    segBtns.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === speedIdx)));
    const parts = [];
    for (let m = 0; m < 2; m++) { const v = store.get(`best-${m}-${speedIdx}`, 0); if (v) parts.push(`${MODES[m]} best ${v}`); }
    recordEl.textContent = parts.length ? `${SPEEDS[speedIdx]}: ${parts.join(' · ')}` : '';
  }
  segBtns.forEach(b => b.addEventListener('click', () => { b.blur(); sfx.click(); speedIdx = Number(b.dataset.speed); store.set('speed', speedIdx); paintMenu(); }));
  [['btn-walls', 0], ['btn-nowalls', 1]].forEach(([id, m]) => {
    document.getElementById(id).addEventListener('click', e => { e.currentTarget.blur(); PP.start({ mode: m }); });
  });
  window.addEventListener('pewplay-theme', applyTheme);
  applyTheme();

  const game = {
    id: GAME_ID,
    lastOpts: { mode: 0 },
    menu: paintMenu,
    pauseText: () => `${MODES[mode]} · ${SPEEDS[speedIdx]} · ${score} points`,
    init() { speedIdx = clamp(store.get('speed', 1), 0, 2); },
    start(opts) { if (opts && opts.mode !== undefined) { mode = opts.mode; game.lastOpts = opts; store.set('mode', mode); } start(); },
    resize() { if (PP.state === 'menu') layout(); else refit(); },
    update, draw, keyDown, pointerDown, pointerMove, pointerUp, demo,
  };
  PP.run(game);
})();
