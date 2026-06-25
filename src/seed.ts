// First-run seed: well-known, ICMP-responsive public anycast IPs so the
// dashboard populates with real latency the moment you start it — plus a
// couple of guaranteed-unreachable addresses to exercise down/alerting.
import db from './db.js';

// [name, address, group, type]
const SEED: [string, string, string, string][] = [
  // Public DNS — the classics that always answer a ping
  ['google-dns-1',    '8.8.8.8',         'Public DNS', 'gateway'],
  ['google-dns-2',    '8.8.4.4',         'Public DNS', 'gateway'],
  ['cloudflare-dns-1', '1.1.1.1',        'Public DNS', 'gateway'],
  ['cloudflare-dns-2', '1.0.0.1',        'Public DNS', 'gateway'],
  ['quad9-dns',       '9.9.9.9',         'Public DNS', 'gateway'],
  ['level3-dns-1',    '4.2.2.1',         'Public DNS', 'gateway'],
  ['level3-dns-2',    '4.2.2.2',         'Public DNS', 'gateway'],
  ['opendns',         '208.67.222.222',  'Public DNS', 'gateway'],
  ['adguard-dns',     '94.140.14.14',    'Public DNS', 'gateway'],

  // Web / edge endpoints (DNS-resolved hostnames work fine)
  ['github.com',      'github.com',      'Web / Edge', 'server'],
  ['cloudflare.com',  'cloudflare.com',  'Web / Edge', 'server'],
  ['google.com',      'google.com',      'Web / Edge', 'server'],

  // Local infra
  ['gateway-lan',     '192.168.1.1',     'Core Network', 'router'],
  ['localhost',       '127.0.0.1',       'Servers',      'server'],

  // Demo: guaranteed unreachable -> exercises flap detection, incidents, alerts
  ['branch-isolated', '192.0.2.1',       'Branch Sites', 'router'],
  ['branch-offline',  '10.255.255.1',    'Branch Sites', 'router'],
];

// Demo hosts are only loaded when DEMO_SEED is set (and the fleet is empty).
// Production deploys start with a clean, empty fleet — add hosts via the UI,
// the API, or CSV import.
export function seedIfEmpty(): void {
  if (!process.env.DEMO_SEED) return;
  const n: any = db.prepare('SELECT COUNT(*) AS c FROM hosts').get();
  if (n.c > 0) return;
  const ins = db.prepare('INSERT INTO hosts(name,address,grp,type,created_at) VALUES(?,?,?,?,?)');
  const now = Date.now();
  for (const [name, address, grp, type] of SEED) ins.run(name, address, grp, type, now);
  console.log(`[seed] DEMO_SEED set — inserted ${SEED.length} demo hosts`);
}
