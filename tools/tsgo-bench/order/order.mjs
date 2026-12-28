import path from 'node:path';
import { createRequire } from 'node:module';
const N = new URL('../../../node_modules/', import.meta.url).href;
const ts = createRequire(import.meta.url)('typescript');
const T = N + '@typescript/native/dist';
const { API } = await import(T + '/api/sync/api.js');
const dir = import.meta.dirname,
  file = path.join(dir, 'a.ts');
const collect = sf => {
  const o = [];
  const v = n => {
    if (
      n.getText?.() &&
      /^(parent|current|parent\.\w+|current\.parent)$/.test(n.getText())
    )
      o.push(n);
    n.forEachChild(v);
  };
  sf.forEachChild(v);
  return o;
};
const run = (name, open) => {
  const total = collect(open().sf).length;
  const bad = {};
  for (let i = 0; i < total; i++) {
    const { sf, checker, done } = open();
    const ns = collect(sf);
    checker.getTypeAtLocation(ns[i]);
    const anys = ns
      .filter(n => checker.typeToString(checker.getTypeAtLocation(n)) === 'any')
      .map(
        n =>
          `${sf.getLineAndCharacterOfPosition?.(n.getStart()).line + 1}:${n.getText()}`,
      );
    const f = ns[i];
    if (anys.length)
      bad[
        `${sf.getLineAndCharacterOfPosition?.(f.getStart()).line + 1}:${f.getText()}#${i}`
      ] = anys;
    done?.();
  }
  console.log(name, 'first queries tried:', total, 'giving any:', bad);
};
run('TS 6.0.3', () => {
  const p = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    types: [],
  });
  return { sf: p.getSourceFile(file), checker: p.getTypeChecker() };
});
run('tsgo 7.1.2', () => {
  const api = new API({ cwd: dir });
  const c = path.join(dir, 'tsconfig.json');
  const s = api.createSnapshot({ openProjects: [c], ensurePrograms: true });
  const p = s.getConfiguredProject(c);
  return {
    sf: p.program.getSourceFile(file),
    checker: p.checker,
    done: () => api.close(),
  };
});
