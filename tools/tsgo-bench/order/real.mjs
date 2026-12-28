import path from 'node:path';
import { createRequire } from 'node:module';
const N = new URL('../../../node_modules/', import.meta.url).href;
const ts = createRequire(import.meta.url)('typescript');
const T = N + '@typescript/native/dist';
const { API } = await import(T + '/api/sync/api.js');
const dir = new URL('../../../packages/eslint-plugin', import.meta.url)
    .pathname,
  file = path.join(dir, 'src/rules/unbound-method.ts');
const collect = sf => {
  const o = [];
  const v = n => {
    if (ts.isIdentifier || 1) {
      const l = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
      if (
        l >= 322 &&
        l <= 346 &&
        /^(parent|current|parent\.\w+|current\.parent)$/.test(n.getText())
      )
        o.push(n);
    }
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
const cfg = path.join(dir, 'tsconfig.build.json');
const pc = ts.getParsedCommandLineOfConfigFile(
  cfg,
  {},
  { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} },
);
let old;
if (process.argv[2] === 'ts6')
  run('TS 6.0.3', () => {
    const base = old ?? ts.createProgram(pc.fileNames, pc.options);
    old = base;
    const p = ts.createProgram(
      pc.fileNames,
      { ...pc.options },
      undefined,
      base,
    );
    old = p;
    return { sf: p.getSourceFile(file), checker: p.getTypeChecker() };
  });
else
  run('tsgo 7.1.2', () => {
    const api = new API({ cwd: dir });
    const s = api.createSnapshot({ openProjects: [cfg], ensurePrograms: true });
    const p = s.getConfiguredProject(cfg);
    return {
      sf: p.program.getSourceFile(file),
      checker: p.checker,
      done: () => api.close(),
    };
  });
