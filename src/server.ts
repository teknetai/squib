// HTTP API + static UI + WebSocket live stream, on one port.
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import db from './db.js';
import { seedIfEmpty } from './seed.js';
import { pollOnce, onUpdate, getHostsSummary, getHostDetail, getIncidents, reconcileIncidents } from './poller.js';
import { discover, suggestRanges } from './discovery.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, '..', 'public');

// ---- access gate (optional) ----
// When GATE_PASSWORD is set, the stealth page (public/gate.html) guards the
// dashboard, API, and WebSocket. A correct password sets an httpOnly cookie.
// Unset = no gate (handy for local dev).
const GATE_PASSWORD = process.env.GATE_PASSWORD || '';
const GATE_TOKEN = GATE_PASSWORD
  ? crypto.createHash('sha256').update(GATE_PASSWORD + '::squib-gate-v1').digest('hex')
  : '';
function readCookies(req: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function isAuthed(req: any): boolean {
  if (!GATE_PASSWORD) return true;
  return readCookies(req).squib_auth === GATE_TOKEN;
}

const app = express();
app.use(express.json());

// gate middleware — runs before static + routes
app.use((req, res, next) => {
  if (isAuthed(req)) return next();
  if (req.method === 'POST' && req.path === '/api/login') return next();       // allow login attempt
  if (req.method === 'GET' && (req.path === '/' || (req.headers.accept || '').includes('text/html')))
    return res.sendFile(path.join(PUBLIC, 'gate.html'));                       // show the stealth gate
  return res.status(401).json({ error: 'unauthorized' });                     // block API/assets
});

app.post('/api/login', (req, res) => {
  if (!GATE_PASSWORD) return res.json({ ok: true });
  const pw = (req.body && req.body.password) || '';
  if (typeof pw === 'string' && crypto.timingSafeEqual(Buffer.from(pw.padEnd(64).slice(0, 64)), Buffer.from(GATE_PASSWORD.padEnd(64).slice(0, 64))) && pw === GATE_PASSWORD) {
    res.setHeader('Set-Cookie', `squib_auth=${GATE_TOKEN}; HttpOnly; Path=/; Max-Age=2592000; SameSite=Lax`);
    return res.json({ ok: true });
  }
  return res.status(401).json({ error: 'invalid access key' });
});
app.post('/api/logout', (_req, res) => {
  res.setHeader('Set-Cookie', 'squib_auth=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
  res.json({ ok: true });
});
app.use(express.static(PUBLIC));

// ---- API ----
app.get('/api/hosts', (_req, res) => res.json(getHostsSummary()));

app.get('/api/host/:id', (req, res) => {
  const h = getHostDetail(req.params.id);
  if (!h) return res.status(404).json({ error: 'not found' });
  res.json(h);
});

app.post('/api/hosts', (req, res) => {
  const { name, address, group, type } = req.body || {};
  if (!name || !address) return res.status(400).json({ error: 'name and address required' });
  const info = db.prepare('INSERT INTO hosts(name,address,grp,type,created_at) VALUES(?,?,?,?,?)')
    .run(name, address, group || 'Ungrouped', type || 'server', Date.now());
  pollOnce();
  res.json({ id: Number(info.lastInsertRowid) });
});

app.post('/api/hosts/import', (req, res) => {
  const rows = parseCSV((req.body && req.body.csv) || '');
  const ins = db.prepare('INSERT INTO hosts(name,address,grp,type,created_at) VALUES(?,?,?,?,?)');
  const now = Date.now();
  let count = 0;
  for (const r of rows) { ins.run(r.name, r.address, r.group, r.type, now); count++; }
  if (count) pollOnce();
  res.json({ count });
});

app.delete('/api/host/:id', (req, res) => {
  db.prepare('DELETE FROM hosts WHERE id=?').run(req.params.id);
  db.prepare('DELETE FROM samples WHERE host_id=?').run(req.params.id);
  res.json({ ok: true });
});

// update a host's editable fields
app.patch('/api/host/:id', (req, res) => {
  const { name, address, group, type } = req.body || {};
  const sets: string[] = [], vals: any[] = [];
  if (name != null)    { sets.push('name=?');    vals.push(String(name)); }
  if (address != null) { sets.push('address=?'); vals.push(String(address)); }
  if (group != null)   { sets.push('grp=?');     vals.push(String(group)); }
  if (type != null)    { sets.push('type=?');    vals.push(String(type)); }
  if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
  if ((name != null && !String(name).trim()) || (address != null && !String(address).trim()))
    return res.status(400).json({ error: 'name and address cannot be empty' });
  vals.push(req.params.id);
  db.prepare(`UPDATE hosts SET ${sets.join(',')} WHERE id=?`).run(...vals);
  pollOnce();
  res.json({ ok: true });
});

// ---- subnet discovery ----
app.get('/api/discover/suggest', (_req, res) => res.json({ ranges: suggestRanges() }));

app.post('/api/discover', async (req, res) => {
  try {
    const range = req.body && req.body.range;
    const result = await discover(range);
    const existing = new Set((db.prepare('SELECT address FROM hosts').all() as any[]).map((r) => r.address));
    res.json({ ...result, found: result.found.map((f) => ({ ...f, monitored: existing.has(f.address) })) });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// bulk add (used by discovery review step) — skips addresses already monitored
app.post('/api/hosts/bulk', (req, res) => {
  const { hosts, group } = req.body || {};
  if (!Array.isArray(hosts)) return res.status(400).json({ error: 'hosts array required' });
  const existing = new Set((db.prepare('SELECT address FROM hosts').all() as any[]).map((r) => r.address));
  const ins = db.prepare('INSERT INTO hosts(name,address,grp,type,created_at) VALUES(?,?,?,?,?)');
  const now = Date.now();
  let added = 0;
  for (const h of hosts) {
    if (!h || !h.address || existing.has(h.address)) continue;
    ins.run(h.name || h.address, h.address, h.group || group || 'Discovered', h.type || 'server', now);
    existing.add(h.address);
    added++;
  }
  if (added) pollOnce();
  res.json({ added });
});

app.get('/api/incidents', (_req, res) => res.json(getIncidents()));

app.get('/api/settings', (_req, res) => {
  const row: any = db.prepare("SELECT value FROM settings WHERE key='webhook_url'").get();
  res.json({ webhook_url: row ? row.value : '' });
});

app.post('/api/settings', (req, res) => {
  const url = (req.body && req.body.webhook_url) || '';
  db.prepare(
    "INSERT INTO settings(key,value) VALUES('webhook_url',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
  ).run(url);
  res.json({ ok: true });
});

function parseCSV(text: string): { name: string; address: string; group: string; type: string }[] {
  const out: any[] = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const p = line.split(',').map((s) => s.trim());
    if (/^name$/i.test(p[0]) || /^host(name)?$/i.test(p[0])) continue; // header
    const [name, address, group, type] = p;
    if (!name || !address) continue;
    out.push({ name, address, group: group || 'Imported', type: type || 'server' });
  }
  return out;
}

// ---- server + websocket ----
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
wss.on('connection', (ws, req) => {
  if (!isAuthed(req)) { ws.close(); return; }   // gate the live stream too
  ws.send(JSON.stringify({ type: 'update', hosts: getHostsSummary(), incidents: getIncidents() }));
});
onUpdate((p) => {
  const msg = JSON.stringify(p);
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
});

// ---- boot ----
seedIfEmpty();
reconcileIncidents();
const PORT = Number(process.env.PORT || 4180);
const HOST = process.env.HOST || '0.0.0.0';
const INTERVAL = Number(process.env.INTERVAL || 5000);
server.listen(PORT, HOST, () => {
  const c: any = db.prepare('SELECT COUNT(*) AS c FROM hosts').get();
  console.log(`\n  Squib running → http://${HOST}:${PORT}`);
  console.log(`  Polling ${c.c} hosts every ${INTERVAL / 1000}s via ICMP\n`);
});
pollOnce();
setInterval(pollOnce, INTERVAL);
