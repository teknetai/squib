// ICMP via the system `ping` binary — no raw sockets, no root required.
// Abstracted behind this one function so a raw-socket / Go remote-probe
// implementation can drop in later without touching the poller.
import { execFile } from 'node:child_process';
import os from 'node:os';

const PLATFORM = os.platform();

// Per-probe defaults (overridable via env). PING_COUNT = packets sent each
// probe; PING_TIMEOUT = seconds to wait. Poll *frequency* is INTERVAL (server).
const DEFAULT_COUNT = Number(process.env.PING_COUNT || 3);
const DEFAULT_TIMEOUT = Number(process.env.PING_TIMEOUT || 4);

export interface PingResult {
  alive: boolean;
  rtt: number | null; // avg round-trip ms, null if unreachable
  loss: number;       // packet loss %
}

export function ping(address: string, count = DEFAULT_COUNT, timeoutSec = DEFAULT_TIMEOUT): Promise<PingResult> {
  return new Promise((resolve) => {
    // macOS: -t is total timeout (s). Linux: -w is overall deadline (s).
    const args =
      PLATFORM === 'darwin'
        ? ['-c', String(count), '-t', String(timeoutSec), address]
        : ['-c', String(count), '-w', String(timeoutSec), address];

    execFile('ping', args, { timeout: (timeoutSec + 2) * 1000 }, (err, stdout, stderr) => {
      const out = (stdout || '') + '\n' + (stderr || '');

      const lossM = out.match(/([\d.]+)\s*%\s*packet loss/i);
      let loss = lossM ? parseFloat(lossM[1]) : err ? 100 : 0;
      if (Number.isNaN(loss)) loss = 100;

      // stats line: "... = min/avg/max/stddev ms" — capture avg (2nd field)
      const rttM = out.match(/=\s*[\d.]+\/([\d.]+)\//);
      const rtt = rttM ? parseFloat(rttM[1]) : null;

      const alive = loss < 100 && rtt !== null;
      resolve({ alive, rtt: alive ? rtt : null, loss });
    });
  });
}
