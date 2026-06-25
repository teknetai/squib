// The engine: polls every enabled host, records a time-series sample, runs a
// flap-detecting state machine (so a single blip never pages anyone), opens /
// resolves incidents, fires webhooks on real transitions, and broadcasts the
// fresh fleet state to listeners (the WebSocket layer).
import db from './db.js';
import { ping } from './pinger.js';
import { sendWebhook } from './alerts.js';
import { rel } from './util.js';

const FAIL_THRESHOLD = Number(process.env.FAIL_THRESHOLD || 3); // consecutive fails -> down
const OK_THRESHOLD   = Number(process.env.OK_THRESHOLD   || 2); // consecutive oks -> recovered
const LAT_THRESHOLD  = Number(process.env.LAT_THRESHOLD  || 120); // ms -> degraded
const LOSS_THRESHOLD = Number(process.env.LOSS_THRESHOLD || 5);   // % -> degraded

type Listener = (payload: any) => void;
const listeners: Listener[] = [];
export function onUpdate(fn: Listener) { listeners.push(fn); }
function broadcast(p: any) { for (const l of listeners) l(p); }
/** Push an arbitrary payload to all WebSocket listeners (used by discovery progress). */
export function emit(p: any) { broadcast(p); }

let cycle = 0;

export async function pollOnce(): Promise<void> {
  const hosts: any[] = db.prepare('SELECT * FROM hosts WHERE enabled=1').all();
  await Promise.all(hosts.map(pollHost));
  if (++cycle % 50 === 0) prune();
  broadcast({ type: 'update', hosts: getHostsSummary(), incidents: getIncidents() });
}

async function pollHost(h: any): Promise<void> {
  const res = await ping(h.address);
  const ts = Date.now();
  db.prepare('INSERT INTO samples(host_id,ts,rtt,loss,alive) VALUES(?,?,?,?,?)')
    .run(h.id, ts, res.rtt, res.loss, res.alive ? 1 : 0);

  let cf = h.consecutive_fail;
  let ok = h.consecutive_ok;
  if (res.alive) { cf = 0; ok += 1; } else { cf += 1; ok = 0; }

  const prev: string = h.status;
  let status = prev;
  const bad = (res.rtt !== null && res.rtt > LAT_THRESHOLD) || res.loss >= LOSS_THRESHOLD;

  if (cf >= FAIL_THRESHOLD) {
    status = 'down';
  } else if (res.alive) {
    if (prev === 'down') {
      // require sustained recovery before clearing a down state
      if (ok >= OK_THRESHOLD) status = bad ? 'degraded' : 'up';
    } else {
      status = bad ? 'degraded' : 'up';
    }
  }
  if (prev === 'unknown' && status === 'unknown') status = res.alive ? 'up' : prev;

  if (status !== prev) {
    if (prev === 'unknown' && status !== 'down') {
      // first successful contact — note it, don't alert
      db.prepare('INSERT INTO events(host_id,ts,type,message) VALUES(?,?,?,?)')
        .run(h.id, ts, status, 'Monitoring started');
    } else {
      // includes unknown -> down: a host that's unreachable on first contact
      // is genuinely down and should raise an incident
      handleTransition(h, prev, status, res, ts);
    }
  }

  db.prepare(
    'UPDATE hosts SET status=?,last_rtt=?,last_loss=?,last_check=?,consecutive_fail=?,consecutive_ok=? WHERE id=?'
  ).run(status, res.rtt, res.loss, ts, cf, ok, h.id);
}

function handleTransition(h: any, prev: string, status: string, res: any, ts: number): void {
  let message = '';
  if (status === 'down') message = `No response · ${FAIL_THRESHOLD} consecutive timeouts`;
  else if (status === 'degraded') message = `Latency ${res.rtt ? Math.round(res.rtt) : '–'}ms / loss ${res.loss}% over threshold`;
  else message = 'Recovered — responding again';

  db.prepare('INSERT INTO events(host_id,ts,type,message) VALUES(?,?,?,?)').run(h.id, ts, status, message);

  if (status === 'down') {
    db.prepare('INSERT INTO incidents(host_id,opened_at,severity,title,message) VALUES(?,?,?,?,?)')
      .run(h.id, ts, 'down', 'Host unreachable', message);
    sendWebhook(`:red_circle: *${h.name}* (${h.address}) is DOWN — ${message}`);
  } else if (prev === 'down') {
    db.prepare('UPDATE incidents SET resolved_at=? WHERE host_id=? AND resolved_at IS NULL').run(ts, h.id);
    sendWebhook(`:large_green_circle: *${h.name}* (${h.address}) has RECOVERED`);
  }
}

// Open incidents for any host already in a down state without an active
// incident — covers restarts where down-state was persisted from a prior run.
export function reconcileIncidents(): void {
  const downs: any[] = db.prepare("SELECT * FROM hosts WHERE status='down'").all();
  for (const h of downs) {
    const open = db.prepare('SELECT id FROM incidents WHERE host_id=? AND resolved_at IS NULL').get(h.id);
    if (!open) {
      db.prepare('INSERT INTO incidents(host_id,opened_at,severity,title,message) VALUES(?,?,?,?,?)')
        .run(h.id, h.last_check || Date.now(), 'down', 'Host unreachable', 'No response');
    }
  }
}

function prune(): void {
  const hosts: any[] = db.prepare('SELECT id FROM hosts').all();
  const del = db.prepare(
    'DELETE FROM samples WHERE host_id=? AND id NOT IN (SELECT id FROM samples WHERE host_id=? ORDER BY ts DESC LIMIT 500)'
  );
  for (const h of hosts) del.run(h.id, h.id);
}

// ---- read models for the API / WebSocket ----

export function getHostsSummary(): any[] {
  const hosts: any[] = db.prepare('SELECT * FROM hosts ORDER BY id').all();
  const histStmt = db.prepare('SELECT rtt,alive FROM samples WHERE host_id=? ORDER BY ts DESC LIMIT 48');
  const upStmt = db.prepare('SELECT AVG(alive)*100 AS up, COUNT(*) AS n FROM samples WHERE host_id=? AND ts > ?');
  const since = Date.now() - 24 * 3600 * 1000;

  return hosts.map((h) => {
    const rows: any[] = histStmt.all(h.id).reverse();
    let history = rows.map((r) => (r.alive ? (r.rtt == null ? 0 : r.rtt) : 0));
    if (history.length === 0) history = [h.last_rtt == null ? 1 : h.last_rtt];
    if (history.length === 1) history = [history[0], history[0]];

    const up: any = upStmt.get(h.id, since);
    const uptime = up && up.n ? up.up : 100;
    const status = h.status === 'unknown' ? 'up' : h.status;

    return {
      id: h.id, name: h.name, ip: h.address, group: h.grp, type: h.type,
      status,
      latency: h.last_rtt == null ? 0 : h.last_rtt,
      loss: h.last_loss == null ? 0 : h.last_loss,
      uptime, history,
    };
  });
}

export function getHostDetail(id: number | string): any | null {
  const h = getHostsSummary().find((x) => String(x.id) === String(id));
  if (!h) return null;
  const events = (db.prepare('SELECT ts,type,message FROM events WHERE host_id=? ORDER BY ts DESC LIMIT 12').all(id) as any[])
    .map((e) => ({ t: rel(e.ts), type: e.type, txt: e.message }));
  return { ...h, events: events.length ? events : [{ t: 'just now', type: 'up', txt: 'Monitoring started' }] };
}

export function getIncidents(): any[] {
  const rows: any[] = db.prepare(
    `SELECT i.*, h.name AS host, h.address AS ip
     FROM incidents i JOIN hosts h ON h.id = i.host_id
     ORDER BY i.opened_at DESC LIMIT 40`
  ).all();
  return rows.map((i) => ({
    id: i.id, host: i.host, ip: i.ip, sev: i.severity,
    state: i.resolved_at ? 'resolved' : 'active',
    title: i.resolved_at ? 'Recovered' : i.title,
    desc: i.resolved_at ? 'Auto-resolved · webhook notified' : i.message,
    when: rel(i.resolved_at || i.opened_at),
    ts: (Date.now() - i.opened_at) / 60000,
  }));
}
