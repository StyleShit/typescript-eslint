// Preload (--import): IPC round trips and client time per rule (needs BENCH_TRACE_RULES=1).
const { Client } = await import(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/node_modules/@typescript/native/dist/api/sync/client.js`);
const byRule = new Map();
const original = Client.prototype.apiRequest;
Client.prototype.apiRequest = function (method, params) {
  const start = performance.now();
  try {
    return original.call(this, method, params);
  } finally {
    const rule = globalThis.__benchRule ?? '(none)';
    const entry = byRule.get(rule) ?? { calls: 0, ms: 0, methods: new Map() };
    entry.calls++;
    entry.ms += performance.now() - start;
    const m = method === 'batchRequests' ? 'batch' : method;
    entry.methods.set(m, (entry.methods.get(m) ?? 0) + 1);
    byRule.set(rule, entry);
  }
};
process.on('exit', () => {
  const rows = [...byRule].sort((a, b) => b[1].ms - a[1].ms);
  const out = Object.fromEntries(rows.map(([r, e]) => [r, { calls: e.calls, ms: Math.round(e.ms), methods: Object.fromEntries([...e.methods].sort((a, b) => b[1] - a[1]).slice(0, 6)) }]));
  if (process.env.IPC_OUT) require('node:fs').writeFileSync(process.env.IPC_OUT, JSON.stringify(out, null, 1));
  for (const [r, e] of rows) process.stderr.write(`${r.padEnd(40)} ${String(e.calls).padStart(8)} ${e.ms.toFixed(0).padStart(7)} ms  ${[...e.methods].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}:${v}`).join(' ')}\n`);
});
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
