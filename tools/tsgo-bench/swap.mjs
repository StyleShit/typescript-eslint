// --import preload: TSGO_EXE swaps the server binary; TSGO_TIMING=1 adds --timing and prints server totals at exit
import cp from 'node:child_process';
import { createRequire } from 'node:module';
const mod = process.getBuiltinModule('node:child_process');
const orig = mod.spawn;
mod.spawn = function (exe, args, opts) {
  if (args?.[0] === '--api') {
    if (process.env.TSGO_EXE) exe = process.env.TSGO_EXE;
    if (process.env.TSGO_TIMING) args = [...args, '--timing'];
    if (process.env.TSGO_ARGS)
      args = [...args, ...process.env.TSGO_ARGS.split(' ')];
    if (process.env.TSGO_ENV)
      opts = {
        ...opts,
        env: { ...process.env, ...JSON.parse(process.env.TSGO_ENV) },
      };
  }
  return orig.call(this, exe, args, opts);
};
if (process.env.TSGO_TIMING) {
  const TS = new URL('../../node_modules/@typescript/native', import.meta.url)
    .href;
  const { SyncRpcChannel } = await import(`${TS}/dist/api/syncChannel.js`);
  let last;
  const o = SyncRpcChannel.prototype.requestBytesSync;
  SyncRpcChannel.prototype.requestBytesSync = function (...a) {
    last = this;
    return o.apply(this, a);
  };
  process.prependListener('exit', () => {
    if (last) {
      const r = JSON.parse(o.call(last, 'getServerTiming', '').toString());
      console.error('SERVER', JSON.stringify(r.totals));
    }
  });
}
