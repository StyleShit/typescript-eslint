import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
const f = fs
  .readdirSync(dir)
  .map(x => path.join(dir, x))
  .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
const p = JSON.parse(fs.readFileSync(f));
const byId = new Map(p.nodes.map(n => [n.id, n]));
const self = new Map();
for (let i = 0; i < p.samples.length; i++)
  self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + p.timeDeltas[i]);
const cat = u =>
  /typescript@7/.test(u)
    ? 'ts7client:' + u.match(/dist\/(.*)$/)?.[1]
    : /typescript-estree\/dist\/native/.test(u)
      ? 'adapter:' + path.basename(u)
      : /typescript-estree/.test(u)
        ? 'estree-convert'
        : /eslint-plugin\/dist/.test(u)
          ? 'rules'
          : /type-utils|ts-api-utils/.test(u)
            ? 'type-utils'
            : /typescript@6|typescript\/lib/.test(u)
              ? 'ts6'
              : /scope-manager/.test(u)
                ? 'scope-manager'
                : /node_modules\/.*eslint/.test(u)
                  ? 'eslint'
                  : u.startsWith('node:')
                    ? u
                    : u
                      ? path.basename(u)
                      : '(native)';
const C = new Map(),
  F = new Map();
let tot = 0;
for (const [id, t] of self) {
  const n = byId.get(id).callFrame;
  const k = n.url ? cat(n.url) : n.functionName;
  tot += t;
  C.set(k, (C.get(k) ?? 0) + t);
  const fk = `${n.functionName || '(anon)'} ${cat(n.url)}:${n.lineNumber + 1}`;
  F.set(fk, (F.get(fk) ?? 0) + t);
}
const top = (m, n) =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(
      ([k, t]) =>
        `${(t / 1e3).toFixed(0).padStart(7)}ms ${((t / tot) * 100).toFixed(1)}% ${k}`,
    )
    .join('\n');
console.log('total', (tot / 1e6).toFixed(1));
console.log(top(C, 24));
console.log('---');
console.log(top(F, +(process.argv[3] ?? 40)));
