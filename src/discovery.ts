// Subnet discovery. Takes a CIDR (192.168.1.0/24) or range (10.0.0.1-50),
// finds alive hosts, and resolves names. Uses nmap when it's on PATH (richer),
// otherwise a built-in concurrent ICMP ping sweep — so it works everywhere the
// poller works, including the container, with no extra dependency.
import { execFile } from 'node:child_process';
import os from 'node:os';
import dns from 'node:dns';
import { ping } from './pinger.js';
import { emit } from './poller.js';

const MAX_HOSTS = Number(process.env.DISCOVERY_MAX || 1024);
const CONCURRENCY = Number(process.env.DISCOVERY_CONCURRENCY || 64);

const ipToInt = (ip: string) => ip.split('.').reduce((a, o) => ((a << 8) + Number(o)) >>> 0, 0) >>> 0;
const intToIp = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
const isIPv4 = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every((o) => +o >= 0 && +o <= 255);

/** Expand a CIDR / dash-range / single IP into a validated list of IPv4 addresses. */
export function expandRange(input: string): string[] {
  const s = String(input || '').trim();
  if (!s) throw new Error('Enter a range');
  let ips: string[] = [];

  if (s.includes('/')) {
    const [base, pfxS] = s.split('/');
    const pfx = Number(pfxS);
    if (!isIPv4(base) || Number.isNaN(pfx) || pfx < 0 || pfx > 32) throw new Error('Invalid CIDR (try 192.168.1.0/24)');
    const baseInt = ipToInt(base);
    const mask = pfx === 0 ? 0 : (0xffffffff << (32 - pfx)) >>> 0;
    const network = (baseInt & mask) >>> 0;
    const bcast = (network | (~mask >>> 0)) >>> 0;
    let start = network, end = bcast;
    if (pfx <= 30) { start = network + 1; end = bcast - 1; } // skip network + broadcast
    for (let i = start; i <= end; i++) ips.push(intToIp(i >>> 0));
  } else if (s.includes('-')) {
    const [a, bRaw] = s.split('-').map((x) => x.trim());
    if (!isIPv4(a)) throw new Error('Invalid range start');
    let bIp: string;
    if (isIPv4(bRaw)) bIp = bRaw;
    else if (/^\d{1,3}$/.test(bRaw)) { const p = a.split('.'); p[3] = bRaw; bIp = p.join('.'); } // last-octet shorthand
    else throw new Error('Invalid range end (try 10.0.0.1-50)');
    let start = ipToInt(a), end = ipToInt(bIp);
    if (end < start) [start, end] = [end, start];
    for (let i = start; i <= end; i++) ips.push(intToIp(i >>> 0));
  } else if (isIPv4(s)) {
    ips = [s];
  } else {
    throw new Error('Enter a CIDR (192.168.1.0/24) or range (10.0.0.1-50)');
  }

  if (ips.length === 0) throw new Error('Range contains no usable addresses');
  if (ips.length > MAX_HOSTS) throw new Error(`Range too large (${ips.length} addresses; max ${MAX_HOSTS})`);
  return ips;
}

const maskToPrefix = (m: string) => (m ? ipToInt(m).toString(2).replace(/0/g, '').length : 24);

/** Suggested CIDRs derived from the server's own non-internal IPv4 interfaces. */
export function suggestRanges(): string[] {
  const out: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const ni of ifaces[name] || []) {
      if ((ni as any).family !== 'IPv4' || ni.internal) continue;
      const pfx = ni.cidr ? Number(ni.cidr.split('/')[1]) : maskToPrefix(ni.netmask);
      if (!pfx || pfx < 16) continue; // ignore absurdly large nets
      const network = (ipToInt(ni.address) & ((0xffffffff << (32 - pfx)) >>> 0)) >>> 0;
      out.push(`${intToIp(network)}/${pfx}`);
    }
  }
  return [...new Set(out)];
}

function hasNmap(): Promise<boolean> {
  return new Promise((res) => execFile('nmap', ['--version'], { timeout: 2000 }, (e) => res(!e)));
}

function reverseDns(ip: string): Promise<string | null> {
  return new Promise((res) => {
    const t = setTimeout(() => res(null), 1500);
    dns.reverse(ip, (e, names) => { clearTimeout(t); res(e || !names || !names.length ? null : names[0].replace(/\.$/, '')); });
  });
}

async function pool<T, R>(items: T[], worker: (item: T, i: number) => Promise<R>, concurrency: number, onTick?: (done: number) => void): Promise<R[]> {
  let idx = 0, done = 0;
  const results: R[] = new Array(items.length);
  async function run() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await worker(items[i], i);
      if (onTick) onTick(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return results;
}

export interface DiscoveredHost { address: string; name: string | null; }

/** Run nmap host discovery (`-sn`) over the validated IP list. Returns null on error. */
function nmapScan(ips: string[], total: number): Promise<DiscoveredHost[] | null> {
  return new Promise((resolve) => {
    const args = ['-sn', '-T4', '--max-retries', '1', ...ips]; // ips are validated IPv4 — safe to pass
    execFile('nmap', args, { timeout: 180000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err && !stdout) return resolve(null);
      const found: DiscoveredHost[] = [];
      const re = /Nmap scan report for (?:([^\s()]+) \(([\d.]+)\)|([\d.]+))/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(stdout || ''))) found.push({ address: m[2] || m[3], name: m[1] || null });
      emit({ type: 'discover', scanned: total, total, method: 'nmap' });
      resolve(found);
    });
  });
}

export async function discover(range: string): Promise<{ total: number; method: string; found: DiscoveredHost[] }> {
  const ips = expandRange(range);
  const total = ips.length;
  let method = (await hasNmap()) ? 'nmap' : 'ping';
  emit({ type: 'discover', scanned: 0, total, method });

  let found: DiscoveredHost[] = [];

  if (method === 'nmap') {
    const nm = await nmapScan(ips, total);
    if (nm) found = nm;
    else method = 'ping'; // nmap failed (e.g. permissions) — fall back
  }

  if (method === 'ping') {
    const swept = await pool(
      ips,
      async (ip) => ((await ping(ip, 1, 1)).alive ? ip : null),
      CONCURRENCY,
      (done) => { if (done % 16 === 0 || done === total) emit({ type: 'discover', scanned: done, total, method: 'ping' }); }
    );
    const alive = swept.filter(Boolean) as string[];
    found = await pool(alive, async (ip) => ({ address: ip, name: await reverseDns(ip) }), 32);
    emit({ type: 'discover', scanned: total, total, method: 'ping' });
  }

  // stable order by numeric IP
  found.sort((a, b) => ipToInt(a.address) - ipToInt(b.address));
  return { total, method, found };
}
