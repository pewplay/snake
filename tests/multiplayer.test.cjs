// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// snake online relay, finto Firebase semantica RTDB vera, diretto off.
// Due match completi (primo a 3 round, tavola 20x20) + rivincita doppio
// consenso (ospite accetta per primo) giocata fino in fondo, vincitore
// invertito. Il perdente svolta verso il muro vicino (host: sinistra da
// x=4, ospite: destra da x=15, evento turn in relay esercitato) e muore
// in ~5 passi; il vincitore va dritto e sopravvive. Match 1 vince host
// 3-0, match 2 vince ospite 3-0.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
let errCount = 0;
function logErr(s) { errCount++; if (logs.length < 25) logs.push(s); }

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 760 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => { delete window.RTCPeerConnection; });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logErr(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logErr(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');

  const dom = p => p.evaluate(() => ({
    overlay: !document.getElementById('overlay').classList.contains('hidden'),
    title: document.getElementById('ov-title').textContent,
    text: document.getElementById('ov-text').textContent,
    primary: (document.querySelector('#actions .pp-btn.primary') || {}).textContent || '',
    stats: window.__pewplayNetStats ? window.__pewplayNetStats() : null,
    p0: window.__pewplayNetProbes && window.__pewplayNetProbes.p0 ? window.__pewplayNetProbes.p0() : null,
    p1: window.__pewplayNetProbes && window.__pewplayNetProbes.p1 ? window.__pewplayNetProbes.p1() : null,
  }));
  let joinH = null, joinG = null;
  for (let i = 0; i < 80; i++) {
    const [h, g] = await Promise.all([dom(host), dom(guest)]);
    if (!h.overlay && !g.overlay) { joinH = h; joinG = g; break; } // no net probes in this game: overlay gone = match running
    await sleep(150);
  }
  console.log('join HOST p0', JSON.stringify(joinH && joinH.p0), 'p1', JSON.stringify(joinH && joinH.p1),
    'GUEST p0', JSON.stringify(joinG && joinG.p0), 'p1', JSON.stringify(joinG && joinG.p1), 'errors', errCount);
  logs.slice(0, 5).forEach(l => console.log(l));
  for (const p of [host, guest]) await p.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });

  async function playMatch(label, winner) {
    const t0 = Date.now();
    const loserPage = winner === 'host' ? guest : host;
    const loserKey = winner === 'host' ? 'ArrowRight' : 'ArrowLeft'; // verso il muro vicino
    let loserMoved = false;
    for (let i = 0; i < 400; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      if (h.overlay && g.overlay && /win/.test(h.text) && /win/.test(g.text) && h.primary === 'Rematch' && g.primary === 'Rematch') {
        console.log(label, 'finished in', ((Date.now() - t0) / 1000).toFixed(1), 's loserMoved', loserMoved,
          'HOST', h.title, '|', h.text.replace(/\n/g, ' / '),
          ' GUEST', g.title, '|', g.text.replace(/\n/g, ' / '), 'errors', errCount);
        return { h, g, loserMoved };
      }
      // perdente svolta verso il muro a ogni round (ripetere è innocuo:
      // stessa direzione ignorata, in pausa fine round scartata)
      if (!h.overlay && !g.overlay) {
        await loserPage.keyboard.press(loserKey);
        loserMoved = true; // keys sent during play; 3-0 score proves they landed
      }
      await sleep(350);
    }
    console.log(label, 'TIMEOUT', JSON.stringify(await dom(host)), JSON.stringify(await dom(guest)));
    return null;
  }

  const end1 = await playMatch('match1', 'host');

  let rematchStarted = false, end2 = null;
  if (end1) {
    await guest.click('#actions .pp-btn.primary');
    await sleep(900);
    const gWait = await dom(guest);
    console.log('rematch guest waiting:', gWait.overlay, '|', gWait.title, '|', gWait.text.replace(/\n/g, ' / '), 'errors', errCount);
    await host.click('#actions .pp-btn.primary');
    for (const p of [host, guest]) await p.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    for (let i = 0; i < 80 && !rematchStarted; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      if (!h.overlay && !g.overlay) rematchStarted = true;
      else await sleep(150);
    }
    console.log('rematch started:', rematchStarted, 'errors', errCount);
    if (rematchStarted) end2 = await playMatch('match2', 'guest');
  }

  const mirrored = (e, winner) => {
    if (!e || !e.loserMoved) return false;
    // testo: "You win the match!\nYou 3 · Rival 0" (You sempre per primo)
    const mh = e.h.text.match(/^(You win the match!|Your rival wins)\nYou (\d+) · Rival (\d+)$/);
    const mg = e.g.text.match(/^(You win the match!|Your rival wins)\nYou (\d+) · Rival (\d+)$/);
    if (!mh || !mg) return false;
    const scoreOk = mh[2] === mg[3] && mh[3] === mg[2];
    const winOk = winner === 'host'
      ? (mh[1] === 'You win the match!' && mg[1] === 'Your rival wins' && mh[2] === '3' && mh[3] === '0')
      : (mh[1] === 'Your rival wins' && mg[1] === 'You win the match!' && mh[3] === '3' && mh[2] === '0');
    return scoreOk && winOk;
  };
  const statsH = (await dom(host)).stats, statsG = (await dom(guest)).stats;
  console.log('stats HOST', JSON.stringify(statsH), 'GUEST', JSON.stringify(statsG));
  const ok = !!(joinH && joinG && end1 && end2 && rematchStarted && mirrored(end1, 'host') && mirrored(end2, 'guest')
    && (!statsH || statsH.direct === false) && (!statsG || statsG.direct === false)); // no pewplay-net: relay is the only path
  console.log('complete:', ok, 'mirrored1', mirrored(end1, 'host'), 'mirrored2', mirrored(end2, 'guest'));
  console.log('ERRORS', errCount);
  logs.slice(0, 20).forEach(l => console.log(l));
  await browser.close();
  server.close();
  process.exit(ok && errCount === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); logs.slice(0, 20).forEach(l => console.log(l)); process.exit(2); });
