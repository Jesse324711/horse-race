// 賽馬 PK 伺服器 — 不需安裝任何套件：node server.js
const http = require('http'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const PIN = process.env.ADMIN_PIN || '1234';                       // 後台密碼
let GROUPS = (process.env.GROUPS || '第1組,第2組,第3組,第4組,第5組').split(','); // 組別名稱 = 賽道（可在後台修改）
let HORSES = GROUPS.map(() => '🐎');                                            // 各賽道馬的圖案（可在後台修改）
const CAP = 10;          // 每組人數上限
let TARGET = +process.env.TARGET || 300; // 每位組員平均點擊次數，馬才到終點（滿10人全力點約1分鐘；可在後台修改）
const MAX_CPS = 12;      // 每人每秒最多計入的點擊數（防連點器）
const COUNTDOWN = 5000;  // 倒數毫秒

let S = { phase: 'lobby', cdEnd: 0, winner: null };
const players = new Map(), clients = new Set();
let dirty = false;

function groupStats() {
  return GROUPS.map((name, i) => {
    const m = [...players.values()].filter(p => p.g === i);
    const t = m.reduce((a, p) => a + p.taps, 0);
    return { name, horse: HORSES[i], count: m.length, progress: m.length ? Math.min(1, t / (m.length * TARGET)) : 0 };
  });
}
function snap() {
  return JSON.stringify({
    phase: S.phase, target: TARGET, cdEnd: S.cdEnd, now: Date.now(), winner: S.winner, cap: CAP,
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
      const t0 = Date.now(); if (t0 - (p.ws || 0) > 1000) { p.ws = t0; p.wc = 0; }
      const add = Math.min(20, Math.max(0, (+j.n) | 0), MAX_CPS - p.wc); p.wc += add; p.taps += add;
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
    if (j.action === 'config') {
      if (S.phase !== 'lobby') return { err: '比賽中無法修改設定' };
      const cut = (s, n) => [...String(s).trim()].slice(0, n).join('');
      const names = (j.names || []).map(s => cut(s, 8)), horses = (j.horses || []).map(s => cut(s, 2));
      if (names.length !== GROUPS.length || names.some(s => !s) || new Set(names).size !== names.length) return { err: '組別名稱不可空白或重複' };
      GROUPS = names; HORSES = horses.map(h => h || '🐎');
      const t = Math.round(+j.target); if (t >= 10 && t <= 5000) TARGET = t;
      mark();
    }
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
