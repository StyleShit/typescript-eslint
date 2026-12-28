import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
const addon = createRequire(import.meta.url)(
  process.env.TSNODE ??
    new URL('bin/tsnode-proto.node', import.meta.url).pathname,
);
const dec = new TextDecoder();
globalThis.__tsTransport = cwd => {
  const id = addon.createSession(cwd);
  let n = 0,
    ms = 0;
  const count = !!process.env.NAPI_STATS;
  const call = count
    ? (...a) => {
        const s = performance.now();
        try {
          return addon.request(...a);
        } finally {
          ms += performance.now() - s;
          n++;
        }
      }
    : addon.request;
  if (count)
    process.on('exit', () =>
      console.error('napi requests', n, 'ms', ms.toFixed(0)),
    );
  return {
    requestSync: (m, p) => call(id, m, p, 0),
    requestBinarySync: (m, p) =>
      call(id, m, typeof p === 'string' ? p : dec.decode(p), 1),
    registerCallback() {},
    unregisterCallback() {},
    close() {},
    lastBytesSent: 0,
    lastBytesReceived: 0,
  };
};
if (process.env.ECHO) {
  const t = globalThis.__tsTransport('/tmp');
  for (const size of [2, 100, 10000, 100000]) {
    const p = 'x'.repeat(size);
    for (let i = 0; i < 20000; i++) t.requestSync('echo', p);
    const s = performance.now();
    for (let i = 0; i < 20000; i++) t.requestSync('echo', p);
    console.log(
      `napi echo ${size}B ${((performance.now() - s) / 20).toFixed(1)}us`,
    );
  }
  process.exit();
}
