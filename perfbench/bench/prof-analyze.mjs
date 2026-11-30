import fs from 'node:fs';
const [file, ...names] = process.argv.slice(2);
const p = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map(n => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const dt = new Map();
p.samples.forEach((id, i) => dt.set(i, p.timeDeltas[i] ?? 0));
const total = p.timeDeltas.reduce((a, b) => a + b, 0);
const incl = new Map(), self = new Map(), selfPkg = new Map();
const pkg = url => { if (!url) return '(native/vm)'; const m = url.match(/packages\/([^/]+)\//) ?? url.match(/node_modules\/(?:\.pnpm\/)?((?:@[^/]+[+/])?[^/@]+)/); return m ? m[1] : url.startsWith('node:') ? 'node:' : url.slice(-40); };
p.samples.forEach((id, i) => {
  const d = p.timeDeltas[i] ?? 0;
  const leaf = byId.get(id); const lk = `${leaf.callFrame.functionName || '(anon)'} ${pkg(leaf.callFrame.url)}`;
  self.set(lk, (self.get(lk) ?? 0) + d);
  const pk = leaf.callFrame.functionName === '(idle)' || leaf.callFrame.functionName === '(program)' || leaf.callFrame.functionName === '(garbage collector)' ? leaf.callFrame.functionName : pkg(leaf.callFrame.url);
  selfPkg.set(pk, (selfPkg.get(pk) ?? 0) + d);
  const seen = new Set();
  for (let cur = id; cur != null; cur = parent.get(cur)) {
    const fn = byId.get(cur).callFrame.functionName;
    if (!seen.has(fn)) { seen.add(fn); incl.set(fn, (incl.get(fn) ?? 0) + d); }
  }
});
const ms = v => (v / 1000).toFixed(0).padStart(7);
console.log('total', ms(total), 'ms');
console.log('-- self by package'); for (const [k, v] of [...selfPkg].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(ms(v), k);
console.log('-- inclusive'); for (const n of names) console.log(ms(incl.get(n) ?? 0), n);
console.log('-- top self'); for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(ms(v), k);
