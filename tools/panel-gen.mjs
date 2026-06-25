import fs from 'node:fs';

const F = process.argv[2];
const OUT = process.argv[3] || '/Users/nickkummer/squib/control-panel.html';

const raw = fs.readFileSync(F, 'utf8');
const sec = {}; let cur = null;
for (const ln of raw.split('\n')) {
  const m = ln.match(/^===(\w+)===$/);
  if (m) { cur = m[1]; sec[cur] = []; continue; }
  if (cur) sec[cur].push(ln);
}

const hi = (sec.HOSTINFO || []).filter(s => s.trim());
const host = {
  name: hi[0] || 'unknown', os: hi[1] || '', kernel: hi[2] || '', arch: hi[3] || '',
  cpus: Number(hi[4]) || 1, load: (hi[5] || '0 0 0').split(' ').slice(0, 3).map(Number),
  uptime: (hi[6] || '').replace(/^up /, ''),
};
const memLine = (sec.FREE || []).find(s => /^Mem:/.test(s)) || '';
const mm = memLine.trim().split(/\s+/);
const mem = { total: +mm[1] || 0, used: +mm[2] || 0, avail: +mm[6] || 0 };
const swapLine = (sec.FREE || []).find(s => /^Swap:/.test(s)) || '';
const sw = swapLine.trim().split(/\s+/);
const swap = { total: +sw[1] || 0, used: +sw[2] || 0 };
const dfLine = (sec.DF || []).find(s => /\d+%/.test(s)) || '';
const dd = dfLine.trim().split(/\s+/);
const disk = { size: dd[1] || '?', used: dd[2] || '?', avail: dd[3] || '?', pct: parseInt(dd[4]) || 0 };
const dockerdf = (sec.DOCKERDF || []).filter(s => s.trim() && !/^TYPE/.test(s))
  .map(l => l.split(/\s{2,}/)).map(p => ({ type: p[0], total: p[1], active: p[2], size: p[3], reclaim: p[4] }));
const k8s = (sec.K8S || []).filter(s => s.trim()).join(' ');

const ps = (sec.PS || []).filter(Boolean).map(s => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean);
const stats = (sec.STATS || []).filter(Boolean).map(s => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean);
const statBy = Object.fromEntries(stats.map(s => [s.Name, s]));

const toMiB = (u) => {
  if (!u) return 0;
  const v = parseFloat(u); const unit = (u.match(/[a-zA-Z]+/) || ['MiB'])[0];
  if (/GiB/i.test(unit)) return v * 1024;
  if (/KiB/i.test(unit)) return v / 1024;
  if (/B$/i.test(unit) && !/iB/i.test(unit)) return v / (1024 * 1024);
  return v;
};
const cleanPorts = (p) => {
  if (!p) return '';
  const seen = new Set(); const out = [];
  for (const m of p.matchAll(/(\d+)->(\d+)/g)) { const k = m[1] + '→' + m[2]; if (!seen.has(k)) { seen.add(k); out.push(k); } }
  return out.join(', ');
};

const rows = ps.map(c => {
  const st = statBy[c.Names] || {};
  return {
    name: c.Names, image: c.Image, state: c.State, status: c.Status, ports: cleanPorts(c.Ports),
    cpu: parseFloat(st.CPUPerc) || 0, memPct: parseFloat(st.MemPerc) || 0,
    memUsage: st.MemUsage || '—', memMiB: toMiB((st.MemUsage || '').split('/')[0]),
    net: st.NetIO || '—', block: st.BlockIO || '—', pids: st.PIDs || '—',
  };
}).sort((a, b) => (b.state === 'running') - (a.state === 'running') || b.memPct - a.memPct);

const running = rows.filter(r => r.state === 'running').length;
const stopped = rows.length - running;
const sumCpu = rows.reduce((a, r) => a + r.cpu, 0);
const sumMem = rows.reduce((a, r) => a + r.memMiB, 0);
const reclaim = dockerdf.reduce((a, d) => a + (parseFloat(d.reclaim) || 0) * (/GB/i.test(d.reclaim) ? 1 : /MB/i.test(d.reclaim) ? 0.001 : 0), 0);

const loadPct = Math.min(100, (host.load[0] / host.cpus) * 100);
const memPct = mem.total ? (mem.used / mem.total) * 100 : 0;
const tier = (p, a = 70, r = 90) => p >= r ? 'down' : p >= a ? 'degraded' : 'up';
const stamp = new Date().toLocaleString('en-US', { hour12: false });

const bar = (pct, t) => `<div class="bar"><i class="${t}" style="width:${Math.max(2, Math.min(100, pct)).toFixed(0)}%"></i></div>`;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Teknet Control Panel — ${esc(host.name)}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
:root{--bg:#080a0f;--panel:#0f1118;--panel2:#141722;--panel3:#1a1e2b;--border:rgba(255,255,255,.07);--border2:rgba(255,255,255,.12);
--text:#e7e9f2;--dim:#9298ab;--faint:#5e6578;--accent:#7c6cff;--up:#2dd4a7;--upS:rgba(45,212,167,.13);--deg:#f5b942;--degS:rgba(245,185,66,.13);--down:#fb5d6b;--downS:rgba(251,93,107,.13);
--mono:'JetBrains Mono',ui-monospace,monospace;--sans:'Inter',-apple-system,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--sans);background:var(--bg);color:var(--text);font-size:14px;-webkit-font-smoothing:antialiased;letter-spacing:-.01em;padding:26px;
background:radial-gradient(900px 380px at 85% -5%,rgba(124,108,255,.10),transparent 70%),var(--bg);min-height:100vh}
.num{font-variant-numeric:tabular-nums}.mono{font-family:var(--mono)}
.wrap{max-width:1180px;margin:0 auto}
header{display:flex;align-items:center;gap:14px;margin-bottom:22px}
.logo{width:38px;height:38px;border-radius:11px;background:linear-gradient(135deg,var(--accent),#5b8def);display:grid;place-items:center;box-shadow:0 6px 18px -4px rgba(124,108,255,.6)}
h1{font-size:19px;font-weight:700;letter-spacing:-.02em}
.sub{font-size:12.5px;color:var(--faint)}
.host-chip{margin-left:auto;display:flex;gap:8px;align-items:center;font-size:12.5px;color:var(--dim);background:var(--panel2);border:1px solid var(--border);padding:7px 13px;border-radius:20px}
.dot{width:8px;height:8px;border-radius:50%}.dot.up{background:var(--up);box-shadow:0 0 0 3px var(--upS)}.dot.degraded{background:var(--deg);box-shadow:0 0 0 3px var(--degS)}.dot.down{background:var(--down);box-shadow:0 0 0 3px var(--downS)}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:16px}
.card{background:var(--panel);border:1px solid var(--border);border-radius:14px;padding:16px 17px}
.card .l{font-size:12px;color:var(--dim);font-weight:500;display:flex;align-items:center;gap:8px}
.card .v{font-size:25px;font-weight:700;letter-spacing:-.03em;margin-top:9px;display:flex;align-items:baseline;gap:6px}
.card .v small{font-size:13px;font-weight:500;color:var(--faint)}
.card .s{font-size:11.5px;color:var(--faint);margin-top:3px}
.bar{height:7px;border-radius:20px;background:var(--panel3);overflow:hidden;margin-top:11px}
.bar i{display:block;height:100%;border-radius:20px}
.bar i.up{background:var(--up)}.bar i.degraded{background:var(--deg)}.bar i.down{background:var(--down)}
.k-ic{width:26px;height:26px;border-radius:7px;display:grid;place-items:center;background:rgba(124,108,255,.14);color:var(--accent)}
.panel{background:var(--panel);border:1px solid var(--border);border-radius:16px;overflow:hidden;margin-bottom:16px}
.ph{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--border)}
.ph h3{font-size:14px;font-weight:620}.ph .r{margin-left:auto;font-size:12px;color:var(--faint)}
table{width:100%;border-collapse:collapse}
th{text-align:left;font-size:10.5px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--faint);padding:11px 14px;border-bottom:1px solid var(--border);white-space:nowrap;cursor:pointer;user-select:none}
th:hover{color:var(--dim)}
td{padding:11px 14px;font-size:13px;border-bottom:1px solid var(--border);vertical-align:middle}
tr:last-child td{border-bottom:none}
tbody tr:hover{background:var(--panel2)}
.cname{font-weight:560;display:flex;align-items:center;gap:9px}
.img{font-family:var(--mono);font-size:11.5px;color:var(--dim)}
.mini{display:flex;align-items:center;gap:9px}.mini .bar{margin:0;width:62px;flex:none}.mini .pct{font-family:var(--mono);font-size:12px;min-width:42px}
.pct.up{color:var(--up)}.pct.degraded{color:var(--deg)}.pct.down{color:var(--down)}
.muted{color:var(--faint)}.mono.sm{font-size:11.5px;color:var(--dim)}
.tag{font-size:10px;font-weight:600;padding:2px 7px;border-radius:5px;text-transform:uppercase;letter-spacing:.03em}
.tag.run{background:var(--upS);color:var(--up)}.tag.stop{background:var(--downS);color:var(--down)}
.callout{display:flex;gap:12px;align-items:center;background:var(--degS);border:1px solid rgba(245,185,66,.25);border-radius:12px;padding:13px 16px;margin-bottom:16px;font-size:13px}
.callout b{color:var(--deg)} .callout .mono{background:rgba(0,0,0,.25);padding:2px 7px;border-radius:5px;font-size:12px}
.ddf{display:flex;gap:10px;flex-wrap:wrap;padding:14px 18px}
.ddf .d{background:var(--panel2);border:1px solid var(--border);border-radius:10px;padding:10px 14px;flex:1;min-width:150px}
.ddf .d .t{font-size:11px;color:var(--faint);text-transform:uppercase;letter-spacing:.04em}
.ddf .d .n{font-size:16px;font-weight:650;margin-top:4px}.ddf .d .r{font-size:11px;color:var(--deg);margin-top:2px}
footer{text-align:center;color:var(--faint);font-size:11.5px;margin-top:22px}
@media(max-width:880px){.grid{grid-template-columns:repeat(2,1fr)}}
</style></head><body><div class="wrap">

<header>
  <div class="logo"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="6" rx="1.5"/><rect x="2" y="15" width="20" height="6" rx="1.5"/><path d="M6 6h.01M6 18h.01"/></svg></div>
  <div><h1>Teknet Control Panel</h1><div class="sub">Container &amp; resource overview · <span class="mono">${esc(host.name)}</span></div></div>
  <div class="host-chip"><span class="dot ${tier(memPct)}"></span>${esc(host.name)} · ${esc(host.os)} · ${esc(host.arch)}</div>
</header>

<div class="grid">
  <div class="card"><div class="l"><span class="k-ic"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/></svg></span>CPU load</div>
    <div class="v num">${host.load[0].toFixed(2)}<small>/ ${host.cpus} core${host.cpus>1?'s':''}</small></div>${bar(loadPct, tier(loadPct, 70, 100))}<div class="s">1m · 5m ${host.load[1].toFixed(2)} · 15m ${host.load[2].toFixed(2)}</div></div>
  <div class="card"><div class="l"><span class="k-ic"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="6" width="16" height="12" rx="2"/><path d="M8 6V3M16 6V3M8 21v-3M16 21v-3"/></svg></span>Memory</div>
    <div class="v num">${(mem.used/1024).toFixed(1)}<small>/ ${(mem.total/1024).toFixed(1)} GB</small></div>${bar(memPct, tier(memPct))}<div class="s">${memPct.toFixed(0)}% used · ${(mem.avail/1024).toFixed(1)} GB available</div></div>
  <div class="card"><div class="l"><span class="k-ic"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/></svg></span>Disk /</div>
    <div class="v num">${esc(disk.used)}<small>/ ${esc(disk.size)}</small></div>${bar(disk.pct, tier(disk.pct, 75, 90))}<div class="s">${disk.pct}% used · ${esc(disk.avail)} free</div></div>
  <div class="card"><div class="l"><span class="k-ic"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="6" rx="1"/><rect x="2" y="15" width="20" height="6" rx="1"/><path d="M6 6h.01M6 18h.01"/></svg></span>Containers</div>
    <div class="v num">${rows.length}<small>${running} up · ${stopped} stopped</small></div>${bar(rows.length?running/rows.length*100:0,'up')}<div class="s">Σ CPU ${sumCpu.toFixed(1)}% · Σ mem ${(sumMem/1024).toFixed(2)} GB</div></div>
</div>

${reclaim > 0.5 ? `<div class="callout"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--deg)" stroke-width="2"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6"/></svg>
<div><b>${reclaim.toFixed(2)} GB reclaimable</b> in Docker images/cache on a ${esc(disk.size)} disk. Free it with <span class="mono">docker system prune -af</span>.</div></div>` : ''}

<div class="panel">
  <div class="ph"><h3>Containers</h3><div class="r">${running} running · ${stopped} stopped · sorted by memory</div></div>
  <table id="ct"><thead><tr>
    <th data-k="name">Container</th><th data-k="status">Status</th><th data-k="cpu">CPU</th><th data-k="mem">Memory</th>
    <th data-k="net">Net I/O</th><th data-k="block">Block I/O</th><th data-k="pids">PIDs</th><th data-k="ports">Ports</th>
  </tr></thead><tbody>
  ${rows.map(r => {
    const run = r.state === 'running';
    const ct = tier(r.cpu, 50, 80), mt = tier(r.memPct);
    return `<tr style="${run ? '' : 'opacity:.5'}">
      <td><div class="cname"><span class="dot ${run ? 'up' : 'down'}"></span><div><div>${esc(r.name)}</div><div class="img">${esc(r.image)}</div></div></div></td>
      <td>${run ? `<span class="tag run">up</span>` : `<span class="tag stop">stopped</span>`}<div class="muted" style="font-size:11px;margin-top:3px">${esc(r.status)}</div></td>
      <td>${run ? `<div class="mini"><div class="bar"><i class="${ct}" style="width:${Math.max(2, Math.min(100, r.cpu)).toFixed(0)}%"></i></div><span class="pct ${ct}">${r.cpu.toFixed(1)}%</span></div>` : '<span class="muted">—</span>'}</td>
      <td>${run ? `<div class="mini"><div class="bar"><i class="${mt}" style="width:${Math.max(2, Math.min(100, r.memPct)).toFixed(0)}%"></i></div><span class="pct ${mt}">${r.memPct.toFixed(1)}%</span></div><div class="mono sm">${esc(r.memUsage)}</div>` : '<span class="muted">—</span>'}</td>
      <td class="mono sm">${esc(r.net)}</td><td class="mono sm">${esc(r.block)}</td>
      <td class="mono num">${esc(r.pids)}</td><td class="mono sm">${esc(r.ports) || '<span class="muted">—</span>'}</td>
    </tr>`;
  }).join('')}
  </tbody></table>
</div>

<div class="panel">
  <div class="ph"><h3>Docker disk usage</h3><div class="r">${esc(host.kernel)} · Docker via socket</div></div>
  <div class="ddf">
    ${dockerdf.map(d => `<div class="d"><div class="t">${esc(d.type)}</div><div class="n">${esc(d.size)}</div><div class="r">${esc(d.active)}/${esc(d.total)} active · ${esc(d.reclaim)} reclaimable</div></div>`).join('')}
  </div>
</div>

<footer>Snapshot taken ${esc(stamp)} · host up ${esc(host.uptime)} · Kubernetes: ${esc(k8s)} · regenerate via the collector script.</footer>

<script>
// click-to-sort columns
const tb=document.querySelector('#ct tbody');
const keyf={name:r=>r.cells[0].innerText.toLowerCase(),status:r=>r.cells[1].innerText,cpu:r=>parseFloat(r.cells[2].innerText)||-1,mem:r=>parseFloat(r.cells[3].innerText)||-1,net:r=>r.cells[4].innerText,block:r=>r.cells[5].innerText,pids:r=>parseInt(r.cells[6].innerText)||-1,ports:r=>r.cells[7].innerText};
let dir=1;
document.querySelectorAll('#ct th').forEach((th,i)=>th.onclick=()=>{const k=th.dataset.k;const rows=[...tb.rows];const f=keyf[k];rows.sort((a,b)=>{const x=f(a),y=f(b);return (x<y?-1:x>y?1:0)*dir});dir*=-1;rows.forEach(r=>tb.appendChild(r))});
</script>
</div></body></html>`;

fs.writeFileSync(OUT, html);
console.log('wrote', OUT, '(' + html.length + ' bytes)');
console.log('containers:', rows.length, '| running:', running, '| sumCPU:', sumCpu.toFixed(1) + '%', '| sumMem:', (sumMem / 1024).toFixed(2) + 'GB', '| reclaimable:', reclaim.toFixed(2) + 'GB');
