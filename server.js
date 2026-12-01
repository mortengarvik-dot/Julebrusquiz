// Julebrus-quiz: ingen avhengigheter. Start med: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const PORT = process.env.PORT || 3000;
const HOST_KEY = process.env.HOST_KEY || ''; // valgfri vert-nøkkel (settes på Render)
const PUB = path.join(__dirname, 'public');
const loadQ = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'sporsmal.json'), 'utf8'));

let G;
const clients = { host: new Set(), players: new Map() }; // players: id -> res
function reset() {
  G = { phase: 'lobby', q: -1, questions: loadQ(), players: {}, startedAt: 0, timer: null };
}
reset();

const pub = (q) => ({ tekst: q.tekst, valg: q.valg, bilde: q.bilde || null, tid: q.tid || 20 });
const board = () => Object.values(G.players).map(p => ({ navn: p.navn, poeng: p.poeng, id: p.id }))
  .sort((a, b) => b.poeng - a.poeng);

function stateFor(role, pid) {
  const q = G.questions[G.q];
  const s = { phase: G.phase, nr: G.q + 1, antall: G.questions.length,
    spillere: Object.values(G.players).map(p => p.navn), brett: board() };
  if (q && (G.phase === 'question' || G.phase === 'reveal')) {
    s.q = pub(q);
    s.svart = Object.values(G.players).filter(p => p.svar !== null).length;
    s.startet = G.startedAt;
  }
  if (G.phase === 'reveal') {
    s.riktig = q.riktig; s.forklaring = q.forklaring || '';
    s.fordeling = q.valg.map((_, i) => Object.values(G.players).filter(p => p.svar === i).length);
  }
  if (role === 'player') {
    const p = G.players[pid];
    if (p) { s.meg = { navn: p.navn, poeng: p.poeng, svar: p.svar, sist: p.sist };
      s.plass = board().findIndex(x => x.id === pid) + 1; }
  }
  return s;
}
function push() {
  for (const r of clients.host) r.write(`data: ${JSON.stringify(stateFor('host'))}\n\n`);
  for (const [id, r] of clients.players) r.write(`data: ${JSON.stringify(stateFor('player', id))}\n\n`);
}
function startQuestion() {
  G.q++; clearTimeout(G.timer);
  if (G.q >= G.questions.length) { G.phase = 'end'; return push(); }
  G.phase = 'question'; G.startedAt = Date.now();
  Object.values(G.players).forEach(p => { p.svar = null; p.sist = 0; });
  const t = (G.questions[G.q].tid || 20) * 1000;
  G.timer = setTimeout(reveal, t + 300);
  push();
}
function reveal() {
  if (G.phase !== 'question') return;
  clearTimeout(G.timer);
  const q = G.questions[G.q], tot = (q.tid || 20) * 1000;
  Object.values(G.players).forEach(p => {
    if (p.svar === q.riktig) {
      const left = Math.max(0, 1 - p.tid / tot);
      p.sist = Math.round(500 + 500 * left); p.poeng += p.sist;
    }
  });
  G.phase = 'reveal'; push();
}

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const body = (req) => new Promise(r => { let d = ''; req.on('data', c => d += c);
  req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } }); });
const json = (res, o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const id = u.searchParams.get('id');
    if (u.searchParams.get('rolle') === 'host') { clients.host.add(res); res.write(`data: ${JSON.stringify(stateFor('host'))}\n\n`); req.on('close', () => clients.host.delete(res)); }
    else { clients.players.set(id, res); res.write(`data: ${JSON.stringify(stateFor('player', id))}\n\n`); req.on('close', () => { if (clients.players.get(id) === res) clients.players.delete(id); }); }
    return;
  }
  if (req.method === 'POST') {
    const b = await body(req);
    if (u.pathname === '/api/join') {
      const navn = String(b.navn || '').trim().slice(0, 14);
      if (!navn) return json(res, { feil: 'Skriv et navn' }, 400);
      if (G.phase !== 'lobby' && !b.id) return json(res, { feil: 'Spillet har startet' }, 400);
      if (b.id && G.players[b.id]) return json(res, { id: b.id });
      if (Object.values(G.players).some(p => p.navn.toLowerCase() === navn.toLowerCase())) return json(res, { feil: 'Navnet er tatt' }, 400);
      const id = Math.random().toString(36).slice(2, 10);
      G.players[id] = { id, navn, poeng: 0, svar: null, sist: 0, tid: 0 };
      push(); return json(res, { id });
    }
    if (u.pathname === '/api/svar') {
      const p = G.players[b.id], q = G.questions[G.q];
      if (p && G.phase === 'question' && p.svar === null && Number.isInteger(b.valg) && b.valg >= 0 && b.valg < q.valg.length) {
        p.svar = b.valg; p.tid = Date.now() - G.startedAt;
        if (Object.values(G.players).every(x => x.svar !== null)) setTimeout(reveal, 600);
        push();
      }
      return json(res, { ok: true });
    }
    if ((u.pathname === '/api/neste' || u.pathname === '/api/nullstill') && HOST_KEY && req.headers['x-key'] !== HOST_KEY) return json(res, { feil: 'Feil vertsnøkkel' }, 403);
    if (u.pathname === '/api/neste') {  // vert: start / neste / vis fasit
      if (G.phase === 'lobby' && Object.keys(G.players).length === 0) return json(res, { feil: 'Ingen spillere' }, 400);
      if (G.phase === 'question') reveal(); else if (G.phase !== 'end') startQuestion();
      return json(res, { ok: true });
    }
    if (u.pathname === '/api/nullstill') { clearTimeout(G.timer); reset(); push(); return json(res, { ok: true }); }
    return json(res, {}, 404);
  }
  if (u.pathname === '/api/state') {
    const id = u.searchParams.get('id');
    return json(res, stateFor(u.searchParams.get('rolle') === 'host' ? 'host' : 'player', id));
  }
  if (u.pathname === '/api/info') {
    const ips = Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address);
    return json(res, { adresser: ips.map(ip => `http://${ip}:${PORT}`) });
  }
  let f = u.pathname === '/' ? '/spill.html' : u.pathname;
  const fp = path.normalize(path.join(PUB, f));
  if (!fp.startsWith(PUB) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('Ikke funnet'); }
  res.writeHead(200, { 'Content-Type': mime[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
}).listen(PORT, '0.0.0.0', () => {
  console.log('\nJulebrus-quiz kjører!\n  Vert (TV/laptop): http://localhost:' + PORT + '/host.html');
  Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal)
    .forEach(i => console.log('  Spillere (mobil): http://' + i.address + ':' + PORT));
});
setInterval(() => { for (const r of clients.host) r.write(': hb\n\n'); for (const r of clients.players.values()) r.write(': hb\n\n'); }, 20000);
