// Preload: histogram of native SyntaxKinds for single-node checker requests.
const { Client } = await import(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/node_modules/@typescript/native/dist/api/sync/client.js`);
const { SyntaxKind } = await import(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/node_modules/@typescript/native/dist/ast/index.js`);
const counts = new Map();
const original = Client.prototype.apiRequest;
Client.prototype.apiRequest = function (method, params) {
  if (['getTypeAtLocation', 'getSymbolAtLocation', 'getContextualType', 'getResolvedSignature'].includes(method)) {
    const handle = params?.location;
    if (typeof handle === 'string') {
      const kind = SyntaxKind[Number(handle.split('.')[1])] ?? handle.split('.')[1];
      const key = `${method} ${kind}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return original.call(this, method, params);
};
process.on('exit', () => {
  for (const [k, v] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 20)) process.stderr.write(`${v}\t${k}\n`);
});
