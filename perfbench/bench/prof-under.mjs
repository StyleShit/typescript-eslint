import fs from 'node:fs';
const [file, root] = process.argv.slice(2);
const p = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map(n => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const where = url => !url ? '(vm)' : url.includes('/native/') && url.includes('typescript-estree') ? 'estree/native-adapter' : url.includes('typescript-estree') ? 'estree/other' : url.includes('@typescript/native') || url.includes('typescript/dist/api') || url.includes('typescript/dist/ast') ? '@typescript/native' : url.includes('node_modules/typescript') || url.includes('typescript6') ? 'typescript' : url.replace(/.*\/(packages|node_modules)\//, '').split('/')[0];
const agg = new Map(); let tot = 0;
p.samples.forEach((id, i) => {
  let under = false;
  for (let c = id; c != null; c = parent.get(c)) if (byId.get(c).callFrame.functionName === root) { under = true; break; }
  if (!under) return;
  const d = p.timeDeltas[i] ?? 0; tot += d;
  const f = byId.get(id).callFrame; const k = f.functionName === '(garbage collector)' ? 'GC' : where(f.url);
  agg.set(k, (agg.get(k) ?? 0) + d);
});
console.log(root, (tot / 1000).toFixed(0), 'ms');
for (const [k, v] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(' ', (v / 1000).toFixed(0).padStart(6), k);
