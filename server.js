// 賽馬 PK 伺服器 — 不需安裝任何套件：node server.js
const http = require('http'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const PIN = process.env.ADMIN_PIN || '1234';                       // 後台密碼
const GROUPS = (process.env.GROUPS || '第1組,第2組,第3組,第4組,第5組').split(','); // 組別名稱 = 賽道
const CAP = 10;          // 每組人數上限
const TARGET = 50;       // 每位組員平均點擊幾次，馬就抵達終點
const COUNTDOWN = 5000;  // 倒數毫秒

let S = { phase: 'lobby', cdEnd: 0, winner: null };
const players = new Map(), clients = new Set();
let dirty = false;

function groupStats() {
  return GROUPS.map((name, i) => {
    const m = [...players.values()].filter(p => p.g === i);
    const t = m.reduce((a, p) => a + p.taps, 0);
    return { name, count: m.length, progress: m.length ? Math.min(1, t / (m.length * TARGET)) : 0 };
  });
}
function snap() {
  return JSON.stringify({
    phase: S.phase, cdEnd: S.cdEnd, now: Date.now(), winner: S.winner, cap: CAP,
    groups: groupStats(), players: [...players.values()].map(p => ({ n: p.name, g: p.g }))
  });
}
function push() { dirty = false; const d = 'data: ' + snap() + '\n\n'; clients.forEach(r => r.write(d)); }
function mark() { if (!dirty) { dirty = true; setTimeout(push, 80); } }

function api(u, j) {
  if (u === '/join') {
    const name = String(j.name || '').trim().slice(0, 12), g = Number(j.group);
    if (!name || !(g >= 0 && g < GROUPS.length)) return { err: '請填寫姓名並選擇組別' };
    if (S.phase !== 'lobby') return { err: '比賽已開始，無法加入' };
    if ([...players.values()].filter(p => p.g === g).length >= CAP) return { err: '此組已滿（' + CAP + '人）' };
    const id = crypto.randomUUID(); players.set(id, { name, g, taps: 0 }); mark(); return { id };
  }
  if (u === '/tap') {
    const p = players.get(j.id); if (!p) return { gone: 1 };
    if (S.phase === 'racing') {
      p.taps += Math.min(20, Math.max(0, (+j.n) | 0));
      const gs = groupStats(), best = gs.reduce((a, g, i) => g.progress > gs[a].progress ? i : a, 0);
      if (gs[best].progress >= 1) { S.phase = 'finished'; S.winner = best; }
      mark();
    }
    return { ok: 1 };
  }
  if (u === '/admin') {
    if (j.pin !== PIN) return { err: 'PIN 錯誤' };
    if (j.action === 'start' && S.phase === 'lobby' && players.size) {
      S.phase = 'countdown'; S.cdEnd = Date.now() + COUNTDOWN;
      setTimeout(() => { if (S.phase === 'countdown') { S.phase = 'racing'; mark(); } }, COUNTDOWN);
      mark();
    }
    if (j.action === 'reset') { S = { phase: 'lobby', cdEnd: 0, winner: null }; players.forEach(p => p.taps = 0); mark(); }
    if (j.action === 'clear') { S = { phase: 'lobby', cdEnd: 0, winner: null }; players.clear(); mark(); }
    return { ok: 1 };
  }
  return { err: 'unknown' };
}

http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (q.method === 'GET' && u === '/events') {
    r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    r.write('data: ' + snap() + '\n\n'); clients.add(r); q.on('close', () => clients.delete(r)); return;
  }
  if (q.method === 'POST') {
    let b = ''; q.on('data', c => b += c);
    q.on('end', () => {
      let j = {}; try { j = JSON.parse(b); } catch {}
      const out = api(u, j);
      r.writeHead(out.err ? 400 : 200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(out));
    });
    return;
  }
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  r.end(fs.readFileSync(__dirname + '/index.html'));
}).listen(PORT, () => {
  console.log('賽馬 PK 已啟動，後台 PIN：' + PIN);
  Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal)
    .forEach(i => console.log(`主持/大螢幕畫面： http://${i.address}:${PORT}/host`));
});
