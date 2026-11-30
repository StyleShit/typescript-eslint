// Preload (--import): counts native API requests and client round-trip time per method.
const { Client } = await import(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/node_modules/@typescript/native/dist/api/sync/client.js`);
const counts = new Map();
const original = Client.prototype.apiRequest;
Client.prototype.apiRequest = function (method, params) {
  const start = performance.now();
  try {
    return original.call(this, method, params);
  } finally {
    const key = method === 'batchRequests' ? `batch(${params.requests?.length ?? 0 > 0 ? 'n' : 'page'})` : method;
    const entry = counts.get(method) ?? { calls: 0, ms: 0, batched: 0 };
    entry.calls++;
    entry.ms += performance.now() - start;
    entry.batched += params?.requests?.length ?? 0;
    counts.set(method, entry);
  }
};
process.on('exit', () => {
  const rows = [...counts].sort((a, b) => b[1].ms - a[1].ms);
  const total = rows.reduce((a, [, e]) => ({ calls: a.calls + e.calls, ms: a.ms + e.ms }), { calls: 0, ms: 0 });
  process.stderr.write(`IPC total: ${total.calls} round trips, ${total.ms.toFixed(0)} ms\n`);
  for (const [method, e] of rows.slice(0, 15)) {
    process.stderr.write(`  ${method}: ${e.calls} calls, ${e.ms.toFixed(0)} ms${e.batched ? `, ${e.batched} batched requests` : ''}\n`);
  }
});
