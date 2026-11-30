// Preload: log params of selected methods for the traced rule (IPC_RULE, IPC_METHODS).
const { Client } = await import(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/node_modules/@typescript/native/dist/api/sync/client.js`);
const methods = new Set((process.env.IPC_METHODS ?? '').split(','));
const counts = new Map();
const original = Client.prototype.apiRequest;
Client.prototype.apiRequest = function (method, params) {
  if (globalThis.__benchRule === process.env.IPC_RULE && methods.has(method)) {
    const key = method + ' ' + JSON.stringify(params).replace(/"(snapshot|project)":"?[^,}"]*"?,?/g, '').slice(0, 200);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return original.call(this, method, params);
};
process.on('exit', () => {
  for (const [k, v] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12)) process.stderr.write(`${String(v).padStart(6)} ${k}\n`);
  process.stderr.write(`distinct ${counts.size}\n`);
});
