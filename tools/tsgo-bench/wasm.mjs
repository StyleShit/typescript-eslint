import fs from 'node:fs';
import path from 'node:path';
const TS = new URL('../../node_modules/@typescript/native', import.meta.url)
  .href;
const { WasmTransport, instantiateWasmSync } = await import(
  `${TS}/dist/wasm/index.js`
);
const { serverFS } = await import(`${TS}/dist/api/fsCallbacks.js`);
globalThis.__tsTransport = cwd => {
  const t0 = performance.now();
  const module = new WebAssembly.Module(
    fs.readFileSync(new URL('bin/wasm/lib/tsc.wasm', import.meta.url)),
  );
  const instance = instantiateWasmSync(module);
  const t1 = performance.now();
  const stat = p => fs.statSync(p, { throwIfNoEntry: false });
  const deferLibs = o =>
    Object.fromEntries(
      Object.entries(o).map(([k, f]) => [
        k,
        typeof f === 'function'
          ? a => (a.startsWith('bundled:') ? serverFS.useOS : f(a))
          : f,
      ]),
    );
  const t = new WasmTransport({
    instance,
    cwd,
    useCaseSensitiveFileNames: true,
    fs: deferLibs({
      readFile: p => {
        try {
          return fs.readFileSync(p, 'utf8');
        } catch {
          return undefined;
        }
      },
      fileExists: p => stat(p)?.isFile() ?? false,
      directoryExists: p => stat(p)?.isDirectory() ?? false,
      realpath: p => {
        try {
          return fs.realpathSync.native(p);
        } catch {
          return p;
        }
      },
      stat: p => {
        const s = stat(p);
        return s && { mode: s.mode, size: s.size, mtime: s.mtime };
      },
      writeFile: serverFS.noop,
      removeFile: serverFS.noop,
      getAccessibleEntries: p => {
        const files = [],
          directories = [];
        try {
          for (const e of fs.readdirSync(p, { withFileTypes: true })) {
            const k = e.isSymbolicLink() ? stat(path.join(p, e.name)) : e;
            if (k?.isDirectory()) directories.push(e.name);
            else if (k?.isFile()) files.push(e.name);
          }
        } catch {}
        return { files, directories, symlinks: undefined };
      },
    }),
  });
  void 0;
  if (process.env.ECHO) {
    const p = new TextEncoder().encode('x'.repeat(100));
    for (let i = 0; i < 20000; i++) t.requestBinarySync('echo', p);
    const s = performance.now();
    for (let i = 0; i < 20000; i++) t.requestBinarySync('echo', p);
    console.error('wasm echo us', (performance.now() - s) / 20);
  }
  let n = 0,
    ms = 0;
  const o = t.requestBinarySync;
  t.requestBinarySync = function (...a) {
    const s = performance.now();
    const r = o.apply(this, a);
    ms += performance.now() - s;
    n++;
    return r;
  };
  console.error('wasm compile+init ms', (t1 - t0).toFixed(0));
  process.on('exit', () =>
    console.error(
      'wasm requests',
      n,
      'ms',
      ms.toFixed(0),
      'mem MB',
      instance.exports.memory.buffer.byteLength >> 20,
    ),
  );
  return t;
};
