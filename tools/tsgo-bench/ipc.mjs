// --import preload: per-method count, client wall inside the sync call, bytes; JSON on exit to $IPC_OUT
import fs from 'node:fs';
const TS =
  process.env.TS_NATIVE ??
  new URL('../../node_modules/@typescript/native', import.meta.url).href;
const { SyncRpcChannel } = await import(`${TS}/dist/api/syncChannel.js`);
const stats = new Map();
const batchSub = new Map();
const seqs = [];
const orig = SyncRpcChannel.prototype.requestBytesSync;
const EXE = process.env.TSGO_EXE;
SyncRpcChannel.prototype.requestBytesSync = function (method, payload) {
  const t = process.hrtime.bigint();
  const r = orig.call(this, method, payload);
  const dt = Number(process.hrtime.bigint() - t) / 1e6;
  let s = stats.get(method);
  if (!s)
    stats.set(method, (s = { n: 0, ms: 0, sent: 0, recv: 0, sub: 0, lat: [] }));
  s.n++;
  s.ms += dt;
  s.sent += payload.length;
  s.recv += r.length;
  s.lat.push(dt);
  if (method === 'batchRequests') {
    const reqs = JSON.parse(
      typeof payload === 'string' ? payload : Buffer.from(payload).toString(),
    ).requests;
    s.sub += reqs.length;
    for (const q of reqs)
      batchSub.set(q.method, (batchSub.get(q.method) ?? 0) + 1);
  }
  return r;
};
process.on('exit', () => {
  const out = [...stats]
    .map(([m, s]) => {
      const l = s.lat.sort((a, b) => a - b);
      return {
        m,
        n: s.n,
        ms: +s.ms.toFixed(1),
        p50us: +(l[l.length >> 1] * 1000).toFixed(1),
        p90us: +(l[Math.floor(l.length * 0.9)] * 1000).toFixed(1),
        sentKB: s.sent >> 10,
        recvKB: s.recv >> 10,
        sub: s.sub,
      };
    })
    .sort((a, b) => b.ms - a.ms);
  const tot = out.reduce((a, o) => ({ n: a.n + o.n, ms: a.ms + o.ms }), {
    n: 0,
    ms: 0,
  });
  fs.writeFileSync(
    process.env.IPC_OUT ?? '/dev/stderr',
    JSON.stringify({
      tot,
      out,
      batchSub: [...batchSub].sort((a, b) => b[1] - a[1]),
    }),
  );
});
