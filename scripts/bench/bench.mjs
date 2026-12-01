// Headless Chromium load benchmark: FCP, LCP, CLS, TBT, transfer bytes, requests.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const RUNS = Number(process.env.RUNS ?? 5);
const PAGES = (process.env.PAGES ?? '/en/,/en/projects/,/en/work/easeo/,/es/').split(',');
const VARIANTS = [
  { name: 'master', base: 'http://127.0.0.1:8130' },
  { name: 'branch', base: 'http://127.0.0.1:8131' },
];

const chrome = spawn('chromium', ['--headless=new', '--remote-debugging-port=9500',
  '--user-data-dir=/home/eclipse/Documents/GitHub/.measure/bench/prof', '--no-first-run',
  '--disable-gpu', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:9500/json/version'); if (r.ok) break; } catch {} await sleep(250); }
const target = (await (await fetch('http://127.0.0.1:9500/json/list')).json()).find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

await send('Network.enable');
await send('Page.enable');
await send('Emulation.setCPUThrottlingRate', { rate: 4 });
await send('Network.emulateNetworkConditions', {
  offline: false, latency: 150,
  downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8),
  uploadThroughput: Math.round((750 * 1024) / 8),
});
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
window.__m = { lcp: 0, cls: 0, tbt: 0 };
try {
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; })
    .observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__m.cls += e.value; })
    .observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.tbt += Math.max(0, e.duration - 50); })
    .observe({ type: 'longtask', buffered: true });
} catch {}
` });

const results = {};
for (const page of PAGES) for (const v of VARIANTS) results[`${page}|${v.name}`] = [];

for (let run = 0; run < RUNS; run++) {
  for (const page of PAGES) {
    const order = run % 2 ? [...VARIANTS].reverse() : VARIANTS;
    for (const v of order) {
      await send('Network.setCacheDisabled', { cacheDisabled: true });
      await send('Network.clearBrowserCache');
      await send('Page.navigate', { url: v.base + page });
      await sleep(5000);
      const r = await send('Runtime.evaluate', {
        expression: `(() => {
          const m = window.__m || {};
          const nav = performance.getEntriesByType('navigation')[0] || {};
          const res = performance.getEntriesByType('resource');
          const bytes = (nav.transferSize || 0) + res.reduce((s, e) => s + (e.transferSize || 0), 0);
          return JSON.stringify({
            fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0),
            lcp: Math.round(m.lcp || 0), cls: +(m.cls || 0).toFixed(4), tbt: Math.round(m.tbt || 0),
            dcl: Math.round(nav.domContentLoadedEventEnd || 0), load: Math.round(nav.loadEventEnd || 0),
            bytes, requests: res.length + 1, longtasks: 0,
          });
        })()`, returnByValue: true,
      });
      results[`${page}|${v.name}`].push(JSON.parse(r.result.result.value));
    }
  }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const med = (rows) => Object.fromEntries(Object.keys(rows[0]).map((k) => [k, median(rows.map((r) => r[k]))]));

const stats = (rows, k) => { const a = rows.map(r => r[k]).sort((x,y)=>x-y);
  return { med: median(a), lo: a[0], hi: a[a.length-1], lt: rows.map(r=>r.longtasks||0) }; };
console.log('\npage                 variant   FCP         LCP         TBT              bytes     reqs');
for (const page of PAGES) for (const v of VARIANTS) {
  const rows = results[`${page}|${v.name}`];
  const f = stats(rows,'fcp'), l = stats(rows,'lcp'), t = stats(rows,'tbt'), b = stats(rows,'bytes');
  console.log(`${page.padEnd(20)} ${v.name.padEnd(8)} ${String(f.med).padStart(4)} [${f.lo}-${f.hi}]`.padEnd(33) +
    `${String(l.med).padStart(4)} [${l.lo}-${l.hi}]`.padEnd(13) +
    `${String(t.med).padStart(4)} [${t.lo}-${t.hi}] longtasks=${median(t.lt)}`.padEnd(30) +
    `${String(b.med).padStart(6)} ${String(median(rows.map(r=>r.requests))).padStart(6)}`);
}
console.log('\npage                 variant   FCP   LCP   TBT  CLS    DCL  load   bytes  reqs');
for (const page of PAGES) {
  for (const v of VARIANTS) {
    const m = med(results[`${page}|${v.name}`]);
    console.log(`${page.padEnd(20)} ${v.name.padEnd(8)} ${String(m.fcp).padStart(4)}  ${String(m.lcp).padStart(4)}  ${String(m.tbt).padStart(4)}  ${String(m.cls).padStart(5)}  ${String(m.dcl).padStart(4)}  ${String(m.load).padStart(4)}  ${String(m.bytes).padStart(6)}  ${String(m.requests).padStart(4)}`);
  }
  const a = med(results[`${page}|master`]); const b = med(results[`${page}|branch`]);
  console.log(`${''.padEnd(20)} change   ${pct(a.fcp, b.fcp)}  ${pct(a.lcp, b.lcp)}  ${pct(a.tbt, b.tbt)}        ${pct(a.load, b.load)}  ${pct(a.bytes, b.bytes)}  ${pct(a.requests, b.requests)}\n`);
}
function pct(a, b) { if (!a) return '   n/a'; const d = Math.round(100 * (b - a) / a); return (d > 0 ? '+' : '') + d + '%'; }
ws.close(); chrome.kill();
