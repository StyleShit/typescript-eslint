// node query.mjs <tsconfig dir> <pipe|spin|napi> <direct|batch|query> : is any expression maybe thenable?
import fs from 'node:fs';
import path from 'node:path';
const TS = new URL(
  '../../node_modules/@typescript/native/dist',
  import.meta.url,
).href;
const [dir, transport, mode] = process.argv.slice(2);
if (transport !== 'napi') {
  process.env.TSGO_EXE = new URL('bin/tsc-proto', import.meta.url).pathname;
  if (transport === 'spin') process.env.TS_API_SPIN_US = '100';
  await import('./swap.mjs');
} else {
  process.env.TSNODE = new URL(
    'bin/tsnode-proto.node',
    import.meta.url,
  ).pathname;
  await import('./napi.mjs');
}
const { API, all } = await import(`${TS}/api/sync/api.js`);
const { SyntaxKind } = await import(`${TS}/ast/index.js`);
const { getNodeRequestHandle } = await import(`${TS}/api/node/node.js`);
const api = new API(
  transport === 'napi'
    ? { transport: globalThis.__tsTransport(dir) }
    : { cwd: dir },
);
const config = path.join(
  dir,
  fs.existsSync(path.join(dir, 'tsconfig.build.json'))
    ? 'tsconfig.build.json'
    : 'tsconfig.json',
);
const snapshot = api.createSnapshot({
  openProjects: [config],
  ensurePrograms: true,
});
const project = snapshot.getConfiguredProject(config);
const { checker, program } = project;
let requests = 0;
const c = api.client;
for (const k of ['apiRequest', 'apiRequestBinary']) {
  const o = c[k];
  c[k] = function (...a) {
    requests++;
    return o.apply(this, a);
  };
}
const files = project.parsedCommandLine.fileNames
  .map(f => program.getSourceFile(f))
  .filter(f => f && !f.isDeclarationFile);
const isExpr = n =>
  /Expression$|^Identifier$|Literal$/.test(SyntaxKind[n.kind]) &&
  !/Import|Export|TypeRef|Qualified|TypeAlias|Interface/.test(
    SyntaxKind[n.parent.kind],
  ) &&
  n.parent.name !== n;
const nodesOf = f => {
  const out = [];
  const v = n => {
    if (isExpr(n)) out.push(n);
    n.forEachChild(v);
  };
  f.forEachChild(v);
  return out;
};
const work = files.map(nodesOf);
const count = work.reduce((a, w) => a + w.length, 0);
for (const f of work) checker.getTypeAtLocation(f); // resolve everything once, so only fetching is compared
requests = 0;
const start = performance.now();
let yes = 0;
// a fresh registry, so nothing is cached client-side
const reg = checker.objectRegistry;
reg.types.clear();
if (mode === 'query') {
  const members = { apparentType: { types: { properties: ['then'] } } };
  const select = { types: members };
  const seenTypes = new Map(),
    fields = new Map(); // id -> merged fields
  for (const nodes of work) {
    const r = c.apiRequest('queryTypes', {
      snapshot: reg.snapshotId,
      project: project.handle,
      locations: nodes.map(n => handle(n)),
      select,
    });
    for (const t of r.types) seenTypes.set(t.id, reg.getOrCreateType(t));
    for (const f of r.fields)
      fields.set(f.id, Object.assign(fields.get(f.id) ?? {}, f));
    const thenable = id => {
      const f = fields.get(id);
      const parts = f?.types ?? [id];
      return parts.some(p => {
        const a = fields.get(p)?.apparentType ?? p;
        return (fields.get(a)?.types ?? [a]).some(
          m => fields.get(m)?.properties?.[0],
        );
      });
    };
    for (const id of r.roots) if (thenable(id)) yes++;
  }
} else {
  const cache = new Map();
  const memo = (k, f) =>
    function* (t) {
      const key = k + t.id;
      if (cache.has(key)) return cache.get(key);
      const r = yield* f(t);
      cache.set(key, r);
      return r;
    };
  const parts = memo('u', function* (t) {
      return t.isUnionType() ? yield* t.getTypes.gen() : [t];
    }),
    app = memo('a', t => t.getApparentType.gen()),
    then = memo('p', t => t.getProperty.gen('then'));
  function* check(t) {
    const u = yield* parts(t);
    const a = yield* all(...u.map(app));
    const m = yield* all(...a.map(parts));
    const p = yield* all(...m.flat().map(then));
    return p.some(x => x != null);
  }
  const run = g => {
    let r = g.next();
    while (!r.done) {
      const q = r.value;
      r = g.next(c.apiRequest(q.method, q.params));
    }
    return r.value;
  };
  const d = new Map();
  const dm = (k, f) => t => {
    const key = k + t.id;
    if (!d.has(key)) d.set(key, f(t));
    return d.get(key);
  };
  const dU = dm('u', t => (t.isUnionType() ? t.getTypes() : [t])),
    dA = dm('a', t => t.getApparentType()),
    dP = dm('p', t => t.getProperty('then'));
  for (const nodes of work) {
    const types = checker.getTypeAtLocation(nodes);
    if (mode === 'batch') {
      for (const x of api.batch(...types.map(check))) if (x) yes++;
    } else
      for (const t of types)
        if (dU(t).some(u => dU(dA(u)).some(m => dP(m) != null))) yes++;
  }
}
console.log(
  `${transport.padEnd(5)} ${mode.padEnd(6)} files=${files.length} nodes=${count} thenable=${yes} requests=${requests} ms=${(performance.now() - start).toFixed(0)}`,
);
process.exit(0);
function handle(n) {
  return getNodeRequestHandle(n);
}
