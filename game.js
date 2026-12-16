// ================================================================
//  SNAKE — PewPlay
//  Da soli: griglia che si adatta allo schermo, cibo e frutti dorati
//  a tempo, con muri o senza, velocità che cresce.
//  Duello: due serpenti sulla stessa tavola, contro il computer,
//  in due sullo stesso dispositivo oppure online (modulo comune
//  multiplayer/: l'host fa da arbitro, l'altro manda le svolte).
//  Giardino (crema/prato/mela rossa), HUD DOM zero-barre: modalità
//  alto-sinistra, tabellone grande alto-centro, fullscreen rosso
//  alto-destra, ping mini basso-sinistra solo online. Touch: swipe
//  ovunque con stick fantasma sotto il dito, niente croce direzionale.
// ================================================================
(function () {
  'use strict';
  const { clamp, randInt, sfx, store } = PP;

  const GAME_ID = 'snake';
  PP.id = GAME_ID;   // prefisso dei salvataggi già prima di PP.run

  // colori che cambiano con il tema del sito (chiaro / scuro)
  const THEMES = {
    dark: {
      bg: '#14231a', bg2: '#1d3323', board: '#24402a', check: '#2a4a30', edge: '#3d6b45', wall: '#4c8a55', text: '#f0f4e4', muted: '#a9bda0',
      bar: '#33503a', big: '#f2b632', eye: '#14231a', chip: '#1d3323', chipLine: '#3d6b45',
      snakes: [[140, 55, 42], [212, 72, 58]], dot: ['#4ade80', '#6db3f2'],
      pingG: '#4ade80', pingY: '#f2b632', pingR: '#ff6b5e',
    },
    light: {
      bg: '#dcecc8', bg2: '#c4dfa4', board: '#a9d67e', check: '#9ccc6e', edge: '#7fb85c', wall: '#2e4a2a', text: '#22331f', muted: '#5c6e57',
      bar: '#cfe3b4', big: '#c98a12', eye: '#22331f', chip: '#fffbee', chipLine: '#b9d99a',
      snakes: [[140, 58, 36], [212, 72, 48]], dot: ['#1d7a3a', '#1f63c7'],
      pingG: '#1d7a3a', pingY: '#8a6100', pingR: '#c22f33',
    },
  };
  let COL = THEMES.dark;
  function applyTheme() {
    const t = (window.PewPlayTheme && window.PewPlayTheme.get()) || 'dark';
    COL = THEMES[t] || THEMES.dark;
  }
  const MODES = ['Walls', 'No walls'];
  const SPEEDS = ['Relaxed', 'Normal', 'Fast'];
  const LEVELS = ['Easy', 'Normal', 'Hard'];
  const BASE_STEP = [0.16, 0.12, 0.085];

  // che cosa si sta giocando: 'solo' | 'cpu' | 'duo' | 'online'
  let play = 'solo';
  let mode = 0;
  let speedIdx = 1;
  let level = 1;
  let cols = 20, rows = 20, cell = 24, ox = 0, oy = 0;
  let snake = [], dir = { x: 1, y: 0 }, queue = [];
  let food = null, bonus = null;
  let score = 0, eaten = 0, stepTimer = 0, stepTime = 0.12;
  let dead = false, deathT = 0;
  const swipes = new Map();

  function key() { return `best-${mode}-${speedIdx}`; }
  function best() { return store.get(key(), 0); }

  // spazio in alto per HUD (modalità + tabellone + pulsanti):
  // in verticale il tabellone va in seconda riga, serve più spazio
  function topReserve() {
    if (PP.W <= 640) return 152;
    if (PP.H <= 520) return 98;
    return 124;
  }
  const EDGE = 16;
  let SAFE = { t: 0, r: 0, b: 0, l: 0 };
  function readSafe() {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(d);
    const cs = getComputedStyle(d);
    SAFE = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    d.remove();
  }
  // rettangolo libero per il campo: sotto l'HUD, lontano dai bordi e
  // dalla zona sicura del telefono. Niente spazio riservato ai comandi:
  // si svolta con swipe ovunque, il campo non viene mai coperto.
  function freeArea() {
    readSafe();
    const y = topReserve() + SAFE.t;
    return {
      x: SAFE.l + EDGE, y,
      w: Math.max(60, PP.W - SAFE.l - SAFE.r - EDGE * 2),
      h: Math.max(60, PP.H - y - SAFE.b - EDGE),
    };
  }

  function layout() {
    if (play !== 'solo') { cols = DC; rows = DR; refit(); return; }
    const A = freeArea();
    const target = Math.min(A.w, A.h) / 18;
    cell = clamp(Math.floor(target), 14, 34);
    cols = clamp(Math.floor((A.w - 12) / cell), 10, 40);
    rows = clamp(Math.floor((A.h - 12) / cell), 10, 40);
    refit();
  }

  // a partita in corso la griglia resta la stessa: cambia solo la dimensione delle celle
  function refit() {
    const A = freeArea();
    // il bordo del campo sporge di 6 px intorno alle celle: resta dentro l'area libera
    cell = Math.max(6, Math.floor(Math.min((A.w - 12) / cols, (A.h - 12) / rows)));
    ox = Math.floor(A.x + (A.w - cols * cell) / 2);
    oy = Math.floor(A.y + (A.h - rows * cell) / 2);
  }

  // ════════════════════════════════════════════════
  //  DA SOLI
  // ════════════════════════════════════════════════
  function freeCell() {
    for (let tries = 0; tries < 500; tries++) {
      const x = randInt(0, cols - 1), y = randInt(0, rows - 1);
      if (!snake.some(s => s.x === x && s.y === y) && !(food && food.x === x && food.y === y)) return { x, y };
    }
    return { x: 0, y: 0 };
  }

  function startSolo() {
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

  function updateSolo(dt) {
    if (dead) { deathT += dt; return; }
    if (bonus) { bonus.t -= dt; if (bonus.t <= 0) bonus = null; }
    stepTimer += dt;
    while (stepTimer >= stepTime && !dead) { stepTimer -= stepTime; step(); }
  }

  // ════════════════════════════════════════════════
  //  DUELLO (vs computer, 2 giocatori, online)
  // ════════════════════════════════════════════════
  const DC = 20, DR = 20;                 // tavola fissa: uguale per i due giocatori online
  const ROUND_TIME = 60;                  // secondi; allo scadere vince il serpente più lungo
  const WIN_ROUNDS = 3;                   // vince la partita chi arriva a 3 round
  const COUNTDOWN = 1.6;
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const dirIdx = d => DIRS.findIndex(v => v[0] === d.x && v[1] === d.y);
  let D = null;                           // stato del duello

  function duelStepTime() { return 0.12 - 0.03 * clamp(1 - D.left / ROUND_TIME, 0, 1); }

  function makeSnake(i) {
    const body = i === 0
      ? [{ x: 4, y: DR - 6 }, { x: 4, y: DR - 5 }, { x: 4, y: DR - 4 }]
      : [{ x: DC - 5, y: 5 }, { x: DC - 5, y: 4 }, { x: DC - 5, y: 3 }];
    return { body, dir: i === 0 ? { x: 0, y: -1 } : { x: 0, y: 1 }, queue: [], alive: true, apples: 0, deadT: 0 };
  }
  function duelFree() {
    for (let tries = 0; tries < 800; tries++) {
      const x = randInt(1, DC - 2), y = randInt(1, DR - 2);
      if (D.snakes.some(s => s.body.some(b => b.x === x && b.y === y))) continue;
      if (D.foods.some(f => f.x === x && f.y === y)) continue;
      return { x, y };
    }
    return { x: 0, y: 0 };
  }
  function newMatch() {
    D = { wins: [0, 0], round: 0, rid: (D ? D.rid : 0) + 1, over: -2 };
    newRound();
  }
  function newRound() {
    D.round++;
    D.rid = (D.rid || 0) + 1;
    D.snakes = [makeSnake(0), makeSnake(1)];
    D.foods = [];
    D.foods.push(duelFree()); D.foods.push(duelFree());
    D.k = 0; D.acc = 0; D.left = ROUND_TIME; D.cd = COUNTDOWN; D.end = null;
    for (const s of D.snakes) s.ai = null;
  }
  function duelTurn(s, x, y) {
    const lastDir = s.queue.length ? s.queue[s.queue.length - 1] : s.dir;
    if ((x === -lastDir.x && y === -lastDir.y) || (x === lastDir.x && y === lastDir.y)) return;
    if (s.queue.length < 3) s.queue.push({ x, y });
  }

  // ── IA: cammino più breve verso una mela, evitando le trappole ──
  function aiChoose(i) {
    const me = D.snakes[i], op = D.snakes[1 - i];
    const blocked = new Uint8Array(DC * DR);
    for (const s of D.snakes) for (let j = 0; j < s.body.length - 1; j++) blocked[s.body[j].y * DC + s.body[j].x] = 1;
    const h = me.body[0];
    const opH = op.body[0];
    const inside = (x, y) => x >= 0 && y >= 0 && x < DC && y < DR;
    const area = (sx, sy, cap) => {
      const seen = new Uint8Array(DC * DR); seen[sy * DC + sx] = 1;
      const q = [sx, sy]; let n = 0;
      while (q.length && n < cap) {
        const y = q.pop(), x = q.pop(); n++;
        for (const [dx, dy] of DIRS) {
          const nx = x + dx, ny = y + dy;
          if (!inside(nx, ny)) continue;
          const id = ny * DC + nx;
          if (seen[id] || blocked[id]) continue;
          seen[id] = 1; q.push(nx, ny);
        }
      }
      return n;
    };
    const foodDist = (sx, sy) => {
      const dist = new Int16Array(DC * DR).fill(-1); dist[sy * DC + sx] = 0;
      const q = [sx, sy]; let qi = 0;
      while (qi < q.length) {
        const x = q[qi++], y = q[qi++];
        const d = dist[y * DC + x];
        if (D.foods.some(f => f.x === x && f.y === y)) return d;
        for (const [dx, dy] of DIRS) {
          const nx = x + dx, ny = y + dy;
          if (!inside(nx, ny)) continue;
          const id = ny * DC + nx;
          if (dist[id] >= 0 || blocked[id]) continue;
          dist[id] = d + 1; q.push(nx, ny);
        }
      }
      return 99;
    };
    const opts = [];
    for (const [dx, dy] of DIRS) {
      if (dx === -me.dir.x && dy === -me.dir.y) continue;
      const nx = h.x + dx, ny = h.y + dy;
      if (!inside(nx, ny) || blocked[ny * DC + nx]) continue;
      const near = op.alive && Math.abs(nx - opH.x) + Math.abs(ny - opH.y) === 1;
      let sc = -foodDist(nx, ny);
      if (level >= 1) { const a = area(nx, ny, me.body.length * 2 + 12); if (a < me.body.length + 3) sc -= 1000 - a * 10; }
      if (near && level >= 1) sc -= level === 2 ? 400 : 60;
      if (dx === me.dir.x && dy === me.dir.y) sc += 0.3;      // a parità, va dritto
      opts.push({ d: { x: dx, y: dy }, sc });
    }
    if (!opts.length) return;
    const sloppy = [0.28, 0.08, 0.02][level];
    let pick;
    if (Math.random() < sloppy) pick = opts[randInt(0, opts.length - 1)];
    else pick = opts.reduce((a, b) => (b.sc > a.sc ? b : a));
    if (pick.d.x !== me.dir.x || pick.d.y !== me.dir.y) me.queue = [pick.d];
  }

  function duelStep() {
    const S = D.snakes;
    if (play === 'cpu') aiChoose(1);
    const heads = S.map(s => {
      if (s.queue.length) s.dir = s.queue.shift();
      const h = s.body[0];
      return { x: h.x + s.dir.x, y: h.y + s.dir.y };
    });
    const grows = heads.map(n => D.foods.some(f => f.x === n.x && f.y === n.y));
    const occupied = (x, y) => S.some((s, j) => {
      const b = grows[j] ? s.body : s.body.slice(0, -1);
      return b.some(c => c.x === x && c.y === y);
    });
    const dies = heads.map(n => n.x < 0 || n.y < 0 || n.x >= DC || n.y >= DR || occupied(n.x, n.y));
    // testa contro testa, o i due che si passano attraverso
    if (heads[0].x === heads[1].x && heads[0].y === heads[1].y) { dies[0] = dies[1] = true; }
    if (heads[0].x === S[1].body[0].x && heads[0].y === S[1].body[0].y && heads[1].x === S[0].body[0].x && heads[1].y === S[0].body[0].y) dies[0] = dies[1] = true;
    D.k++;
    S.forEach((s, i) => {
      if (dies[i]) { s.alive = false; s.deadT = 0; return; }
      s.body.unshift(heads[i]);
      if (grows[i]) {
        s.apples++;
        D.foods = D.foods.filter(f => !(f.x === heads[i].x && f.y === heads[i].y));
        const cx = ox + (heads[i].x + 0.5) * cell, cy = oy + (heads[i].y + 0.5) * cell;
        PP.burst(cx, cy, ['#e5484d', '#f59a9d'], 10, 150, 3, 0.45, 0);
        if (isMine(i) || play === 'duo') sfx.tone(520 + Math.min(s.apples, 30) * 12, 0.08, 'square', 0.12);
      } else s.body.pop();
    });
    while (D.foods.length < 2) D.foods.push(duelFree());
    if (dies[0] || dies[1]) {
      const w = dies[0] && dies[1] ? -1 : dies[0] ? 1 : 0;
      endRound(w);
    }
  }

  function endRound(w) {
    if (D.end) return;
    if (w >= 0) D.wins[w]++;
    D.end = { w, t: 0 };
    roundFx();
  }
  function roundFx() {
    const w = D.end.w;
    PP.shake = 8;
    D.snakes.forEach((s, i) => {
      if (s.alive) return;
      const h = s.body[0];
      PP.burst(ox + (h.x + 0.5) * cell, oy + (h.y + 0.5) * cell, [COL.dot[colorOf(i)], '#ffffff'], 30, 240, 4, 0.8, 0);
    });
    if (w < 0) sfx.noise(0.3, 0.25, 900);
    else if (play === 'duo' || isMine(w)) sfx.chord([523, 659, 784], 0.18, 'triangle', 0.14, 0.06);
    else { sfx.noise(0.3, 0.25, 900); sfx.lose(); }
  }

  // un round: conto alla rovescia → gioco → fine (pausa breve) → round successivo o fine partita
  function updateDuel(dt) {
    if (!D) return;
    for (const s of D.snakes) if (!s.alive) s.deadT += dt;
    if (D.over > -2) return;
    if (D.end) {
      D.end.t += dt;
      if (D.end.t > 1.9) {
        if (D.wins[0] >= WIN_ROUNDS || D.wins[1] >= WIN_ROUNDS) { D.over = D.wins[0] > D.wins[1] ? 0 : 1; matchOver(); }
        else newRound();
      }
      return;
    }
    if (D.cd > 0) { D.cd -= dt; if (D.cd <= 0) sfx.tone(880, 0.09, 'triangle', 0.12); return; }
    D.left -= dt;
    if (D.left <= 0) {
      D.left = 0;
      const a = D.snakes[0].body.length, b = D.snakes[1].body.length;
      endRound(a === b ? -1 : a > b ? 0 : 1);
      D.end.time = true;
      return;
    }
    D.acc += dt;
    const st = duelStepTime();
    while (D.acc >= st && !D.end) { D.acc -= st; duelStep(); if (net && net.host) hostSend(true); }
  }

  // ── chi è chi ──
  const myIdx = () => (play === 'online' && net && !net.host ? 1 : 0);
  const isMine = i => (play === 'online' ? i === myIdx() : play === 'cpu' ? i === 0 : false);
  // online io sono sempre verde
  const colorOf = i => (play === 'online' && net && !net.host ? 1 - i : i);
  const ord = () => (play === 'online' && myIdx() === 1 ? [1, 0] : [0, 1]);   // "You" sempre per primo
  const scoreLine = () => ord().map(i => `${pname(i)} ${D.wins[i]}`).join(' · ');
  function pname(i) {
    if (play === 'duo') return `Player ${i + 1}`;
    if (play === 'cpu') return i === 0 ? 'You' : 'CPU';
    return i === myIdx() ? 'You' : 'Rival';
  }

  function matchOver() {
    PP.state = 'over';
    const w = D.over;
    const sc = scoreLine();
    let title;
    if (play === 'duo') title = `${pname(w)} wins the match!`;
    else title = isMine(w) ? 'You win the match!' : play === 'cpu' ? 'The computer wins' : 'Your rival wins';
    let txt = sc;
    if (play === 'cpu') {
      const st = store.get('duel-' + level, { w: 0, l: 0 });
      if (w === 0) st.w++; else st.l++;
      store.set('duel-' + level, st);
      txt += `\n${LEVELS[level]}: ${st.w} won · ${st.l} lost`;
    }
    if (play === 'duo' || isMine(w)) sfx.win(); else sfx.lose();
    setTimeout(() => {
      if (PP.state !== 'over') return;
      if (play === 'online') {
        PP.panel('Match over', txt ? `${title}\n${txt}` : title, [
          { label: 'Rematch', primary: true, onClick: askRematch },
          { label: 'Leave', onClick: () => { leaveOnline(); PP.showMain(); } },
        ]);
      } else {
        PP.panel('Match over', `${title}\n${txt}`, [
          { label: 'Play again', primary: true, onClick: PP.restart },
          { label: 'Main menu', onClick: PP.showMain },
        ]);
      }
    }, 500);
  }

  // ════════════════════════════════════════════════
  //  ONLINE
  //  L'host (giocatore 1, verde per lui) calcola tutto: passi, mele, round.
  //  L'ospite manda solo le sue svolte (messaggio affidabile) e disegna lo
  //  stato dell'host facendo scivolare le teste fino al passo successivo.
  // ════════════════════════════════════════════════
  let room = null, net = null;
  const NET_HZ_DIRECT = 60, NET_HZ = 30, WAIT_AFTER = 4000, GIVE_UP_AFTER = 15000;

  function startOnline(r) {
    room = r;
    play = 'online';
    net = {
      host: r.isHost, acc: 0, seq: 0, again: new Set(), last: null, recvAt: 0, lastK: -1,
      lastSeen: performance.now(), waiting: false, mineSeq: 0, sentAt: {}, rtt: 0, peerSeq: 0,
      direct: !!r.direct, ended: false, hiddenAt: 0,
    };
    PP.clearFx();
    PP.hidePanel();
    document.getElementById('start').classList.add('hidden');
    PP.state = 'playing';
    D = null; newMatch();
    if (!net.host) D.rid = -1;        // aspetta lo stato dell'host
    cols = DC; rows = DR; refit();
    if (net.host) r.markPlaying().catch(() => {});

    const onMine = d => {
      if (!net || !net.host || !d) return;
      if (typeof d.n === 'number') { if (d.n <= net.peerSeq) return; net.peerSeq = d.n; }
      heard();
      if (typeof d.e === 'number') rttSample(d.e);
    };
    const onTurn = d => {
      if (!net || !net.host || !d || !D || d.r !== D.rid) return;
      if (!Number.isInteger(d.x) || !Number.isInteger(d.y) || Math.abs(d.x) + Math.abs(d.y) !== 1) return;
      heard();
      duelTurn(D.snakes[1], d.x, d.y);
    };
    r.on('players-data', all => { for (const uid in all) if (uid !== r.uid && all[uid]) onMine(all[uid]); });
    r.on('state', s => { if (net && !net.host && s) guestState(s); });
    r.on('direct-message', m => {
      if (!net || !m) return;
      if (m.k === 's' && !net.host && m.s) guestState(m.s);
      else if (m.k === 'm' && net.host) onMine(m.d);
      else if (m.k === 't' && net.host) onTurn(m.d);
    });
    r.on('direct', open => { if (net) net.direct = open; });
    r.on('event', e => {
      if (!net) return;
      if (e.type === 'turn' && !e.mine) onTurn(e.d);
      if (e.type === 'again' && net.host) {
        net.again.add(e.from);
        if (net.again.size >= 2) { net.again.clear(); PP.hidePanel(); PP.state = 'playing'; newMatch(); hostSend(true); }
      }
    });
    r.on('player-left', () => leftAlone('Your rival left the match.'));
    r.on('closed', ev => { if (ev && ev.reason !== 'left') leftAlone('The match was closed.'); });
  }

  const flat = body => { const a = []; for (const b of body) a.push(b.x, b.y); return a; };
  const unflat = a => { const out = []; for (let i = 0; i + 1 < a.length; i += 2) out.push({ x: a[i], y: a[i + 1] }); return out; };
  const arr = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).sort((a, b) => a - b).map(k => v[k]) : []);

  function packState() {
    const S = D.snakes;
    return {
      n: net.seq, e: net.peerSeq, r: D.rid, k: D.k,
      ph: Math.round(clamp(D.acc / duelStepTime(), 0, 1) * 100),
      b: flat(S[0].body), c: flat(S[1].body),
      d: [dirIdx(S[0].dir), dirIdx(S[1].dir)], a: [S[0].alive ? 1 : 0, S[1].alive ? 1 : 0],
      ap: [S[0].apples, S[1].apples],
      f: flat(D.foods), w: D.wins.slice(), rd: D.round,
      lf: Math.round(D.left * 10), cd: Math.round(Math.max(0, D.cd) * 10),
      en: D.end ? D.end.w : -9, et: D.end && D.end.time ? 1 : 0, o: D.over,
    };
  }
  function hostSend(force) {
    if (!net || !room) return;
    if (!force) {
      const gap = 1 / (net.direct ? NET_HZ_DIRECT : NET_HZ);
      if (performance.now() - (net.sentT || 0) < gap * 1000) return;
    }
    net.sentT = performance.now();
    net.seq++;
    net.sentAt[net.seq % 128] = { n: net.seq, t: performance.now() };
    const st = packState();
    if (!room.sendDirect({ k: 's', s: st })) room.replaceState(st).catch(() => {});
    else if (net.seq % 30 === 0) room.replaceState(st).catch(() => {});
  }

  function guestState(s) {
    if (!s || typeof s.r !== 'number' || !s.b) return;
    if (net.last && typeof s.n === 'number' && s.n <= net.last.n && s.n > net.last.n - 1000) return;
    net.last = s; net.recvAt = performance.now();
    heard();
    if (typeof s.e === 'number') rttSample(s.e);
    const newR = s.r !== D.rid;
    const prevEnd = D.end ? D.end.w : -9;
    const prevOver = D.over;
    D.rid = s.r; D.round = s.rd;
    D.left = s.lf / 10; D.cd = s.cd / 10;
    const ap = arr(s.ap);
    const da = arr(s.d), al = arr(s.a);
    D.snakes.forEach((sn, i) => {
      const body = unflat(arr(i === 0 ? s.b : s.c));
      if (body.length) sn.body = body;
      const dd = DIRS[da[i]] || DIRS[0];
      sn.dir = { x: dd[0], y: dd[1] };
      const alive = al[i] === 1;
      if (!alive && sn.alive) sn.deadT = 0;
      sn.alive = alive;
      if (!newR && (ap[i] || 0) > sn.apples && sn.body[0]) {
        const h = sn.body[0];
        PP.burst(ox + (h.x + 0.5) * cell, oy + (h.y + 0.5) * cell, ['#e5484d', '#f59a9d'], 10, 150, 3, 0.45, 0);
        if (isMine(i)) sfx.tone(520 + Math.min(ap[i], 30) * 12, 0.08, 'square', 0.12);
      }
      sn.apples = ap[i] || 0;
    });
    D.foods = unflat(arr(s.f));
    const w = arr(s.w); D.wins = [w[0] || 0, w[1] || 0];
    if (s.k !== D.k) { D.k = s.k; net.phase = s.ph / 100; net.phaseAt = performance.now(); }
    if (s.en !== -9) {
      if (!D.end || newR) { D.end = { w: s.en, t: 0, time: s.et === 1 }; if (prevEnd === -9 || newR) roundFx(); }
    } else D.end = null;
    D.over = typeof s.o === 'number' ? s.o : -2;
    if (D.over > -2 && prevOver === -2 && !net.ended) { net.ended = true; matchOver(); }
    if (D.over === -2 && net.ended) { net.ended = false; PP.hidePanel(); PP.state = 'playing'; }
  }

  // l'ospite: tiene vivo il collegamento e manda le svolte
  function guestTick(dt) {
    net.acc += dt;
    if (net.acc >= 0.2) {
      net.acc = 0;
      net.mineSeq++;
      net.sentAt[net.mineSeq % 128] = { n: net.mineSeq, t: performance.now() };
      const mine = { n: net.mineSeq, e: net.last ? net.last.n : 0 };
      if (!room.sendDirect({ k: 'm', d: mine }) || net.mineSeq % 30 === 0) room.setMine(mine).catch(() => {});
    }
  }
  function guestTurn(x, y) {
    if (!D || D.rid < 0 || D.end || D.over > -2) return;
    const d = { r: D.rid, x, y };
    if (!room.sendDirect({ k: 't', d }, { reliable: true })) room.send('turn', d).catch(() => {});
  }
  function askRematch() {
    if (!room) return;
    room.send('again', null).catch(() => {});
    PP.panel('Match over', 'Waiting for your rival…', [
      { label: 'Leave', onClick: () => { leaveOnline(); PP.showMain(); } },
    ]);
  }
  function rttSample(seq) {
    const rec = net.sentAt[seq % 128];
    if (!rec || rec.n !== seq || rec.used) return;
    rec.used = true;
    const ms = performance.now() - rec.t;
    if (ms > 0 && ms < 3000) net.rtt = net.rtt ? net.rtt * 0.85 + ms * 0.15 : ms;
  }
  function heard() {
    if (!net) return;
    net.lastSeen = performance.now();
    if (net.waiting) {
      net.waiting = false;
      if (net.restore) net.restore(); else PP.hidePanel();
    }
  }
  function watchdog() {
    if (!net) return;
    const silent = performance.now() - net.lastSeen;
    if (silent > GIVE_UP_AFTER) { leftAlone('Your rival lost the connection or closed the game.'); return; }
    if (silent > WAIT_AFTER && !net.waiting) {
      net.waiting = true;
      const wasOpen = PP.overlayOpen;
      const eyebrow = document.getElementById('ov-title').textContent, txt = document.getElementById('ov-text').textContent;
      net.restore = wasOpen && PP.state === 'over' ? () => matchOverPanelAgain(eyebrow, txt) : null;
      PP.panel('Connection', 'Waiting for your rival…\nThe match ends if they do not come back.', [
        { label: 'Leave match', primary: true, onClick: () => { leaveOnline(); PP.showMain(); } },
      ]);
    }
  }
  function matchOverPanelAgain(eyebrow, txt) {
    PP.panel(eyebrow, txt, [
      { label: 'Rematch', primary: true, onClick: askRematch },
      { label: 'Leave', onClick: () => { leaveOnline(); PP.showMain(); } },
    ]);
  }
  function leftAlone(msg) {
    if (!net) return;
    leaveOnline();
    PP.state = 'over';
    PP.panel('Match over', msg, [{ label: 'Main menu', primary: true, onClick: PP.showMain }]);
  }
  function leaveOnline() {
    const r = room;
    net = null; room = null;
    if (r) r.leave().catch(() => {});
  }
  function onlinePause() {
    PP.panel('Online match', 'The match keeps running while this is open.', [
      { label: 'Back to the game', primary: true, onClick: () => PP.hidePanel() },
      { label: 'Leave match', onClick: () => { leaveOnline(); PP.showMain(); } },
    ]);
  }

  // ════════════════════════════════════════════════
  //  DISEGNO
  // ════════════════════════════════════════════════
  // pseudo-random deterministico per decorazioni stabili
  function hash2(x, y) {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = (h ^ (h >> 13)) | 0; h = Math.imul(h, 1274126177);
    return ((h ^ (h >> 16)) >>> 0) / 4294967296;
  }
  function drawBoard(ctx, walls) {
    // giardino intorno al prato: gradiente crema-verde, fiori e ciuffi
    const g = ctx.createLinearGradient(0, 0, 0, PP.H);
    g.addColorStop(0, COL.bg); g.addColorStop(1, COL.bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, PP.W, PP.H);
    const bw = cols * cell, bh = rows * cell;
    const dark = COL.bg === '#14231a';
    for (let i = 0; i < 260; i++) {
      const gx = i % 26, gy = Math.floor(i / 26);
      const fx = (gx + 0.15 + hash2(i, 7) * 0.7) * (PP.W / 26);
      const fy = (gy + 0.15 + hash2(i, 13) * 0.7) * (PP.H / 10);
      if (hash2(i, 21) > 0.55) continue;
      if (fx > ox - 26 && fx < ox + bw + 26 && fy > oy - 26 && fy < oy + bh + 26) continue;
      if (fy < topReserve() - 6) continue;
      const r = 2.5 + hash2(i, 3) * 2.5;
      ctx.fillStyle = ['#ffffff', '#ffd7e0', '#ffe9a8', '#f6b8c8'][i % 4];
      ctx.globalAlpha = dark ? 0.5 : 0.9;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.arc(fx + Math.cos(k * 1.57) * r, fy + Math.sin(k * 1.57) * r, r * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f2b632';
      ctx.beginPath(); ctx.arc(fx, fy, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    // siepe intorno al prato (muri) o bordo tratteggiato (no walls)
    PP.rr(ox - 9, oy - 9, bw + 18, bh + 18, 16);
    ctx.fillStyle = walls ? COL.wall : COL.edge; ctx.fill();
    if (walls) {
      ctx.fillStyle = dark ? 'rgba(255,255,255,.14)' : 'rgba(255,255,255,.22)';
      const step = Math.max(14, cell * 0.7);
      for (let x = ox - 4; x < ox + bw + 6; x += step) {
        ctx.beginPath(); ctx.arc(x, oy - 5 + hash2(x, 1) * 3, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x, oy + bh + 5 - hash2(x, 2) * 3, 4.5, 0, Math.PI * 2); ctx.fill();
      }
      for (let y = oy - 4; y < oy + bh + 6; y += step) {
        ctx.beginPath(); ctx.arc(ox - 5 + hash2(y, 3) * 3, y, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ox + bw + 5 - hash2(y, 4) * 3, y, 4.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    // prato a scacchi
    PP.rr(ox, oy, bw, bh, 8);
    ctx.fillStyle = COL.board; ctx.fill();
    ctx.save();
    PP.rr(ox, oy, bw, bh, 8); ctx.clip();
    ctx.fillStyle = COL.check;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if ((x + y) % 2) continue;
      ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
    }
    // ciuffi d'erba sparsi sul prato
    ctx.strokeStyle = dark ? 'rgba(140,220,150,.35)' : 'rgba(46,110,40,.35)';
    ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (hash2(x, y) > 0.16) continue;
      const gx = ox + (x + 0.25 + hash2(y, x) * 0.5) * cell;
      const gy = oy + (y + 0.78) * cell;
      const s = Math.max(3, cell * 0.22);
      ctx.beginPath();
      ctx.moveTo(gx, gy); ctx.lineTo(gx - s * 0.5, gy - s);
      ctx.moveTo(gx + s * 0.4, gy); ctx.lineTo(gx + s * 0.8, gy - s * 0.8);
      ctx.stroke();
    }
    ctx.restore();
    if (!walls) {
      PP.rr(ox - 9, oy - 9, bw + 18, bh + 18, 16);
      ctx.lineWidth = 2; ctx.strokeStyle = COL.edge;
      ctx.setLineDash([7, 8]); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  function drawFood(ctx, f, color, pulse) {
    const cx = ox + (f.x + 0.5) * cell, cy = oy + (f.y + 0.5) * cell;
    const r = cell * 0.36 * (1 + Math.sin(PP.time * 6) * 0.06 * pulse);
    PP.circle(cx, cy + 1, r, color);
    PP.circle(cx - r * 0.35, cy - r * 0.3, r * 0.24, 'rgba(255,255,255,.45)');
    ctx.fillStyle = '#3f9e35';
    ctx.beginPath();
    ctx.ellipse(cx + r * 0.42, cy - r * 1.05, r * 0.42, r * 0.2, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(2, cell * 0.08); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.9); ctx.lineTo(cx + r * 0.25, cy - r * 1.35); ctx.stroke();
  }

  // pts: centri dei segmenti in pixel (testa per prima)
  function drawBody(ctx, pts, hsl, d, deadNow, alpha) {
    const n = pts.length;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = n - 1; i >= 0; i--) {
      const k = i / Math.max(1, n - 1);
      const r = cell * (0.44 - k * 0.12);
      const [hue, sat, lum] = hsl;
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
    // occhi
    const h = pts[0];
    const ex = -d.y, ey = d.x;
    for (const s of [-1, 1]) {
      const x = h.x + d.x * cell * 0.12 + ex * s * cell * 0.18;
      const y = h.y + d.y * cell * 0.12 + ey * s * cell * 0.18;
      PP.circle(x, y, cell * 0.12, '#fff');
      PP.circle(x + d.x * cell * 0.04, y + d.y * cell * 0.04, cell * 0.06, deadNow ? '#c8323a' : COL.eye);
    }
    ctx.restore();
  }

  function drawSoloSnake(ctx) {
    const t = dead ? 1 : clamp(stepTimer / stepTime, 0, 1);
    const pts = snake.map(s => ({ x: ox + (PP.lerp(s.px, s.x, t) + 0.5) * cell, y: oy + (PP.lerp(s.py, s.y, t) + 0.5) * cell }));
    drawBody(ctx, pts, COL.snakes[0], dir, dead, dead ? Math.max(0.25, 1 - deathT * 1.5) : 1);
  }

  function duelPhase() {
    if (!D || D.end || D.cd > 0 || D.over > -2) return 0;
    if (play === 'online' && net && !net.host) {
      if (net.phaseAt === undefined) return 0;
      const st = duelStepTime();
      return clamp(net.phase + ((performance.now() - net.phaseAt) / 1000 + (net.rtt || 0) / 2000) / st, 0, 1);
    }
    return clamp(D.acc / duelStepTime(), 0, 1);
  }

  function drawDuel(ctx) {
    drawBoard(ctx, true);
    for (const f of D.foods) drawFood(ctx, f, '#e5484d', 1);
    const t = duelPhase();
    // disegno prima l'avversario, poi il mio serpente sopra
    const order = [0, 1].sort((a, b) => (isMine(a) ? 1 : 0) - (isMine(b) ? 1 : 0));
    for (const i of order) {
      const s = D.snakes[i];
      if (!s.body.length) continue;
      const pts = s.body.map(c => ({ x: ox + (c.x + 0.5) * cell, y: oy + (c.y + 0.5) * cell }));
      // la testa scivola dalla cella precedente (body[1]) verso la successiva
      if (s.alive && s.body.length > 1 && t > 0) {
        const h = s.body[0];
        pts[0] = { x: ox + (h.x + s.dir.x * t + 0.5) * cell, y: oy + (h.y + s.dir.y * t + 0.5) * cell };
        const hx = h.x + s.dir.x, hy = h.y + s.dir.y;
        if (hx < 0 || hy < 0 || hx >= DC || hy >= DR) pts[0] = { x: ox + (h.x + 0.5) * cell, y: oy + (h.y + 0.5) * cell };
        pts.splice(1, 0, { x: ox + (h.x + 0.5) * cell, y: oy + (h.y + 0.5) * cell });
        // la coda si accorcia piano (se non sta per mangiare)
        const eats = D.foods.some(f => f.x === hx && f.y === hy);
        const tail = pts[pts.length - 1], prev = pts[pts.length - 2];
        if (!eats) pts[pts.length - 1] = { x: PP.lerp(tail.x, prev.x, t), y: PP.lerp(tail.y, prev.y, t) };
      }
      drawBody(ctx, pts, COL.snakes[colorOf(i)], s.dir, !s.alive, s.alive ? 1 : Math.max(0.3, 1 - s.deadT * 1.4));
      // etichetta sopra la testa nel primo secondo del round
      if (D.cd > 0 || (D.k < 6 && !D.end)) {
        const h = pts[0];
        const lab = play === 'duo' ? `P${i + 1}` : pname(i);
        chip(ctx, lab, h.x, h.y - cell * 1.1, COL.dot[colorOf(i)]);
      }
    }
    PP.drawFx();
    drawBanner(ctx);
  }

  function chip(ctx, label, x, y, color) {
    ctx.font = '800 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const w = ctx.measureText(label).width + 16;
    PP.rr(x - w / 2, y - 11, w, 22, 6); ctx.fillStyle = COL.chip; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.stroke();
    PP.text(label, x, y + 1, 12, COL.text, 'center', 800);
  }

  function drawBanner(ctx) {
    let msg = null;
    if (D.over > -2) return;
    if (D.end) {
      const w = D.end.w;
      if (w < 0) msg = D.end.time ? 'Time is up: draw' : 'Draw!';
      else if (play === 'duo') msg = `${pname(w)} wins the round`;
      else msg = isMine(w) ? 'You win the round!' : play === 'cpu' ? 'The computer wins the round' : 'Your rival wins the round';
      if (D.end.time && w >= 0) msg = 'Time is up: ' + msg.charAt(0).toLowerCase() + msg.slice(1);
    } else if (D.cd > 0) msg = D.cd > 0.6 ? `Round ${D.round}` : 'Go!';
    if (!msg) return;
    ctx.font = '800 18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const w = Math.min(cols * cell - 16, ctx.measureText(msg).width + 40);
    const cx = ox + cols * cell / 2, cy = oy + rows * cell / 2;
    PP.rr(cx - w / 2, cy - 24, w, 48, 9); ctx.fillStyle = COL.chip; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = COL.chipLine; ctx.stroke();
    PP.text(msg, cx, cy + 1, 18, COL.text, 'center', 800);
  }

  function draw(ctx) {
    syncHud();
    if (play !== 'solo' && D && PP.state !== 'menu') { drawDuel(ctx); return; }
    drawBoard(ctx, mode === 0);
    if (PP.state === 'menu') return;
    if (food) drawFood(ctx, food, '#e5484d', 1);
    if (bonus) {
      ctx.save(); ctx.globalAlpha = bonus.t < 2 ? (Math.sin(PP.time * 20) > 0 ? 1 : 0.35) : 1;
      drawFood(ctx, bonus, '#f2b632', 2.5); ctx.restore();
    }
    drawSoloSnake(ctx);
    PP.drawFx();
  }

  // ════════════════════════════════════════════════
  //  HUD DOM (zero-barre) + fullscreen
  // ════════════════════════════════════════════════
  const hudModeEl = document.getElementById('hud-mode');
  const hudModeName = document.getElementById('hud-mode-name');
  const hudModeSub = document.getElementById('hud-mode-sub');
  const scoreEl = document.getElementById('scoreboard');
  const sbNameL = document.getElementById('sb-name-l'), sbNameR = document.getElementById('sb-name-r');
  const sbScoreL = document.getElementById('sb-score-l'), sbScoreR = document.getElementById('sb-score-r');
  const sbMidTop = document.getElementById('sb-mid-top'), sbMidSub = document.getElementById('sb-mid-sub');
  const sbServe = document.getElementById('sb-serve');
  const bonusBar = document.getElementById('bonus-bar'), bonusFill = document.getElementById('bonus-fill');
  const pingEl = document.getElementById('ping'), pingMs = document.getElementById('ping-ms');
  const hudCache = {};
  function setText(el, key, val) {
    if (hudCache[key] !== val) { hudCache[key] = val; el.textContent = val; }
  }
  function syncHud() {
    const on = PP.state !== 'menu';
    hudModeEl.classList.toggle('hidden', !on);
    scoreEl.classList.toggle('hidden', !on);
    const online = on && play === 'online' && !!net;
    pingEl.classList.toggle('hidden', !online);
    if (!on) return;
    scoreEl.classList.toggle('solo', play === 'solo');
    if (play === 'solo') {
      setText(hudModeName, 'mn', 'Solo');
      setText(hudModeSub, 'ms', 'Eat apples, grow longer');
      setText(sbNameL, 'nl', 'Score');
      setText(sbScoreL, 'sl', String(score));
      setText(sbNameR, 'nr', 'Best');
      setText(sbScoreR, 'sr', String(Math.max(best(), score)));
      setText(sbMidTop, 'mt', MODES[mode].toUpperCase());
      setText(sbMidSub, 'mb', SPEEDS[speedIdx].toUpperCase());
      setText(sbServe, 'sv', bonus ? 'Golden fruit!' : '');
      bonusBar.classList.toggle('hidden', !bonus);
      if (bonus) bonusFill.style.width = Math.round(clamp(bonus.t / bonus.max, 0, 1) * 100) + '%';
    } else if (D) {
      const names = { cpu: ['vs Computer', LEVELS[level] + ' · first to ' + WIN_ROUNDS],
        duo: ['2 players', 'W A S D vs arrows · first to ' + WIN_ROUNDS],
        online: ['Online', 'First to ' + WIN_ROUNDS + ' rounds'] };
      setText(hudModeName, 'mn', names[play][0]);
      setText(hudModeSub, 'ms', names[play][1]);
      const [a, b] = ord();
      setText(sbNameL, 'nl', pname(a));
      setText(sbScoreL, 'sl', String(D.wins[a]));
      setText(sbNameR, 'nr', pname(b));
      setText(sbScoreR, 'sr', String(D.wins[b]));
      const secs = Math.ceil(Math.max(0, D.left));
      setText(sbMidTop, 'mt', 'ROUND ' + D.round);
      setText(sbMidSub, 'mb', Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'));
      setText(sbServe, 'sv', 'first to ' + WIN_ROUNDS);
      bonusBar.classList.add('hidden');
    }
    if (online) {
      const ms = net.rtt ? Math.round(net.rtt) : null;
      setText(pingMs, 'pg', ms === null ? '– ms' : ms + ' ms');
      pingEl.className = ms === null || ms <= 100 ? '' : ms <= 200 ? 'warn' : 'bad';
    }
  }

  const btnFs = document.getElementById('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    const el = document.documentElement;
    return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
      !!(el.requestFullscreen || el.webkitRequestFullscreen);
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', () => {
    btnFs.blur();
    try {
      let pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        const el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(() => btnFs.classList.add('hidden'));
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  btnFs.addEventListener('pointerdown', e => e.stopPropagation());

  // ════════════════════════════════════════════════
  //  INPUT
  // ════════════════════════════════════════════════
  const KEYS = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  // who: indice del serpente da girare
  function steer(who, x, y) {
    if (play === 'solo') { if (!dead) turn(x, y); return; }
    if (!D || D.end || D.over > -2) return;
    if (play === 'online' && net && !net.host) { guestTurn(x, y); return; }
    const s = D.snakes[who];
    if (s && s.alive) duelTurn(s, x, y);
  }
  function keyDown(code) {
    const k = KEYS[code];
    if (!k) return;
    let who = myIdx();
    if (play === 'duo') who = code.startsWith('Arrow') ? 1 : 0;
    steer(who, k[0], k[1]);
  }
  // in due sullo stesso schermo: orizzontale → metà sinistra P1, destra P2; verticale → sotto P1, sopra P2
  function sideOf(p) {
    if (play !== 'duo') return myIdx();
    if (PP.W >= PP.H) return p.x < PP.W / 2 ? 0 : 1;
    return p.y > PP.H / 2 ? 0 : 1;
  }
  function headOf(who) {
    if (play === 'solo') return snake[0];
    return D && D.snakes[who] ? D.snakes[who].body[0] : null;
  }
  function dirOf(who) { return play === 'solo' ? dir : D.snakes[who].dir; }
  // Swipe ovunque: la direzione è quella del trascinamento e si possono
  // concatenare le svolte senza alzare il dito. Su touch/pen compare un
  // piccolo stick fantasma dove il dito è appoggiato (verde P1/you, blu
  // P2), poco invasivo; col mouse niente viene disegnato.
  const sticksEl = document.getElementById('sticks');
  function makeStick(who, x, y) {
    const el = document.createElement('div');
    el.className = 'stick' + (who === 1 ? ' p2' : '');
    el.innerHTML = '<div class="knob"></div>';
    el.style.left = x + 'px'; el.style.top = y + 'px';
    sticksEl.appendChild(el);
    return el;
  }
  function clearSticks() {
    for (const sw of swipes.values()) if (sw.stick) sw.stick.remove();
    swipes.clear();
  }
  function pointerDown(p) {
    const who = sideOf(p);
    const sw = { x: p.x, y: p.y, sx: p.x, sy: p.y, who, moved: false, stick: null };
    if (p.type !== 'mouse') {
      sw.stick = makeStick(play === 'duo' ? who : (play === 'online' ? 0 : who), p.x, p.y);
    }
    swipes.set(p.id, sw);
  }
  function pointerMove(p) {
    const sw = swipes.get(p.id);
    if (!sw) return;
    if (sw.stick) {
      const dx = clamp(p.x - sw.sx, -30, 30), dy = clamp(p.y - sw.sy, -30, 30);
      sw.stick.firstChild.style.transform =
        'translate(calc(-50% + ' + Math.round(dx * 0.7) + 'px), calc(-50% + ' + Math.round(dy * 0.7) + 'px))';
    }
    const dx = p.x - sw.x, dy = p.y - sw.y;
    if (Math.hypot(dx, dy) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) steer(sw.who, Math.sign(dx), 0); else steer(sw.who, 0, Math.sign(dy));
    sw.x = p.x; sw.y = p.y; sw.moved = true;   // permette di concatenare le svolte nello stesso trascinamento
  }
  function pointerUp(p) {
    const sw = swipes.get(p.id);
    swipes.delete(p.id);
    if (!sw) return;
    if (sw.stick) sw.stick.remove();
    if (sw.moved || Math.hypot(p.x - sw.sx, p.y - sw.sy) >= 12) return;
    // tocco: gira verso il punto toccato, rispetto alla testa
    const h = headOf(sw.who);
    if (!h) return;
    const hx = ox + (h.x + 0.5) * cell, hy = oy + (h.y + 0.5) * cell;
    const dx = p.x - hx, dy = p.y - hy;
    const d = dirOf(sw.who);
    if (d.x !== 0) steer(sw.who, 0, Math.sign(dy) || 1); else steer(sw.who, Math.sign(dx) || 1, 0);
  }

  // ════════════════════════════════════════════════
  //  SCREENSHOT
  // ════════════════════════════════════════════════
  function demo(n) {
    if (play !== 'solo') {
      // duello a metà round
      D.cd = 0; D.round = 2; D.wins = [1, 0]; D.left = 38;
      D.snakes[0].body = [[9, 9], [8, 9], [7, 9], [6, 9], [5, 9], [5, 10], [5, 11], [5, 12], [5, 13], [5, 14]].map(([x, y]) => ({ x, y }));
      D.snakes[0].dir = { x: 1, y: 0 };
      D.snakes[1].body = [[12, 6], [13, 6], [14, 6], [15, 6], [15, 7], [15, 8], [15, 9], [15, 10]].map(([x, y]) => ({ x, y }));
      D.snakes[1].dir = { x: -1, y: 0 };
      D.foods = [{ x: 11, y: 12 }, { x: 4, y: 4 }];
      D.acc = 0; D.k = 40;
      return;
    }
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

  // ════════════════════════════════════════════════
  //  SCHERMATA INIZIALE
  // ════════════════════════════════════════════════
  const recordEl = document.getElementById('record');
  const speedBtns = Array.from(document.querySelectorAll('[data-speed]'));
  const wallBtns = Array.from(document.querySelectorAll('[data-walls]'));
  const levelBtns = Array.from(document.querySelectorAll('[data-level]'));
  function paintMenu() {
    speedBtns.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === speedIdx)));
    wallBtns.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.walls) === mode)));
    levelBtns.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.level) === level)));
    const parts = [];
    const v = store.get(`best-${mode}-${speedIdx}`, 0);
    if (v) parts.push(`${MODES[mode]} · ${SPEEDS[speedIdx]} best ${v}`);
    const st = store.get('duel-' + level, { w: 0, l: 0 });
    if (st.w + st.l) parts.push(`vs ${LEVELS[level]}: ${st.w} won · ${st.l} lost`);
    recordEl.textContent = parts.join('  ·  ');
  }
  const onPick = (list, fn) => list.forEach(b => b.addEventListener('click', () => { b.blur(); sfx.click(); fn(b); paintMenu(); }));
  onPick(speedBtns, b => { speedIdx = Number(b.dataset.speed); store.set('speed', speedIdx); });
  onPick(wallBtns, b => { mode = Number(b.dataset.walls); store.set('mode', mode); });
  onPick(levelBtns, b => { level = Number(b.dataset.level); store.set('level', level); });
  const go = (id, opts) => document.getElementById(id).addEventListener('click', e => { e.currentTarget.blur(); PP.start(opts); });
  go('btn-solo', { play: 'solo' });
  go('btn-cpu', { play: 'cpu' });
  go('btn-duo', { play: 'duo' });
  document.getElementById('btn-online').addEventListener('click', e => {
    e.currentTarget.blur();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Snake', onReady: startOnline, onCancel: PP.showMain });
  });
  window.addEventListener('pewplay-theme', applyTheme);
  applyTheme();

  // chi tiene il gioco nascosto per 15 s esce dalla partita online
  document.addEventListener('visibilitychange', () => {
    if (!net) return;
    if (document.hidden) net.hiddenAt = performance.now();
    else net.hiddenAt = 0;
  });
  window.addEventListener('pagehide', () => leaveOnline());
  window.addEventListener('beforeunload', () => leaveOnline());

  const game = {
    id: GAME_ID,
    lastOpts: { play: 'solo' },
    menu() { leaveOnline(); if (play === 'online') play = 'solo'; clearSticks(); paintMenu(); },
    pauseText() {
      if (play === 'solo') return `${MODES[mode]} · ${SPEEDS[speedIdx]} · ${score} points`;
      return `Round ${D.round} · ${scoreLine()}`;
    },
    pause() {
      clearSticks();
      if (play !== 'online') return false;
      onlinePause();
      return true;
    },
    init() {
      speedIdx = clamp(store.get('speed', 1), 0, 2);
      mode = clamp(store.get('mode', 0), 0, 1);
      level = clamp(store.get('level', 1), 0, 2);
    },
    start(opts) {
      leaveOnline();
      if (opts && opts.play) { play = opts.play; game.lastOpts = opts; }
      clearSticks();
      if (play === 'solo') { D = null; startSolo(); }
      else { cols = DC; rows = DR; refit(); D = null; newMatch(); }
    },
    resize() { if (PP.state === 'menu') layout(); else refit(); },
    update(dt) {
      if (play === 'solo') updateSolo(dt);
      else if (play === 'online') { if (net && net.host && !net.waiting) updateDuel(dt); }
      else updateDuel(dt);
    },
    tick(dt) {
      if (play !== 'online' || !net) return;
      if (net.hiddenAt && performance.now() - net.hiddenAt > 15000) {
        leaveOnline();
        PP.state = 'over';
        PP.panel('Match over', 'You were away too long and left the online match.', [{ label: 'Main menu', primary: true, onClick: PP.showMain }]);
        return;
      }
      if (net.host) {
        // a partita finita o in pausa l'host continua a mandare lo stato (e il ping)
        if (PP.state !== 'playing' || net.waiting) { for (const s of D.snakes) if (!s.alive) s.deadT += dt; }
        hostSend(false);
      } else {
        for (const s of D.snakes) if (!s.alive) s.deadT += dt;
        guestTick(dt);
      }
      watchdog();
    },
    draw, keyDown, pointerDown, pointerMove, pointerUp, demo,
  };
  PP.run(game);
})();
