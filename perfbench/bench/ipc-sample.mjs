// Preload: prints a few request params per method, to see their shape.
const { Client } = await import(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/node_modules/@typescript/native/dist/api/sync/client.js`);
const seen = new Map();
const original = Client.prototype.apiRequest;
Client.prototype.apiRequest = function (method, params) {
  const n = seen.get(method) ?? 0;
  if (n < 2 && method === 'getTypeAtLocation') process.stderr.write(`${method} ${JSON.stringify(params).slice(0, 300)}\n`);
  seen.set(method, n + 1);
  return original.call(this, method, params);
};
