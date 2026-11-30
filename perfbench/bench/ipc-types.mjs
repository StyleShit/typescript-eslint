// Preload: which type ids does getTypeAtLocation return for the traced rule's requests?
const { Client } = await import(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/node_modules/@typescript/native/dist/api/sync/client.js`);
const ids = new Map();
const original = Client.prototype.apiRequest;
Client.prototype.apiRequest = function (method, params) {
  const result = original.call(this, method, params);
  if (globalThis.__benchRule === process.env.IPC_RULE && method === process.env.IPC_METHOD) {
    const k = JSON.stringify(result).slice(0, 120);
    ids.set(k, (ids.get(k) ?? 0) + 1);
  }
  return result;
};
process.on('exit', () => {
  for (const [k, v] of [...ids].sort((a, b) => b[1] - a[1]).slice(0, 8)) process.stderr.write(`${String(v).padStart(6)} ${k}\n`);
  process.stderr.write(`distinct ${ids.size}\n`);
});
