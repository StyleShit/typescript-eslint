import fs from 'node:fs';
import path from 'node:path';
const TS = new URL('../../node_modules/@typescript/native', import.meta.url)
  .href;
const { SyncRpcChannel } = await import(`${TS}/dist/api/syncChannel.js`);
const exe =
  process.argv[2] ??
  path.join(
    fs.realpathSync(
      new URL('../../node_modules/@typescript/native', import.meta.url)
        .pathname,
    ),
    `../@typescript/typescript-${process.platform}-${process.arch}/lib/tsc`,
  );
const ch = new SyncRpcChannel(exe, ['--api', '--cwd', '/tmp']);
for (const size of [2, 100, 10_000, 100_000]) {
  const p = 'x'.repeat(size);
  for (let i = 0; i < 3000; i++) ch.requestSync('echo', p);
  const l = [];
  const n = size > 5000 ? 2000 : 20000;
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const t = performance.now();
    ch.requestBinarySync('echo', p);
    l.push(performance.now() - t);
  }
  const tot = performance.now() - t0;
  l.sort((a, b) => a - b);
  console.log(
    `echo ${size}B mean=${((tot / n) * 1000).toFixed(1)}us p50=${(l[n >> 1] * 1000).toFixed(1)}us p99=${(l[(n * 0.99) | 0] * 1000).toFixed(1)}us`,
  );
}
ch.close();
process.exit(0);
