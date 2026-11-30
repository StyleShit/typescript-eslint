// Bench config: only await-thenable. BENCH_MODE = classic | adapter | native.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const parser = require(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/packages/parser/dist/index.js`);
const plugin = require(`${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/packages/eslint-plugin/dist/index.js`);

const mode = process.env.BENCH_MODE ?? 'classic';
const rule = plugin.rules['await-thenable'];

// (b): the rule's default implementation on tsgo, via the classic adapters.
// Hides the tsgo backend from RuleCreator's dispatch only; parser services are untouched.
// ESLint freezes context, so the proxies forward to it from empty targets.
function overlay(real, overrides) {
  return new Proxy({}, {
    get(_, key) {
      if (Object.hasOwn(overrides, key)) return overrides[key];
      const value = Reflect.get(real, key, real);
      return typeof value === 'function' ? value.bind(real) : value;
    },
  });
}
const adapterRule = {
  ...rule,
  create(context) {
    const { sourceCode } = context;
    return rule.create(overlay(context, {
      sourceCode: overlay(sourceCode, {
        parserServices: { ...sourceCode.parserServices, backend: 'classic' },
      }),
    }));
  },
};

export default [
  {
    files: ['**/*.ts', '**/*.mts'],
    languageOptions: {
      parser,
      parserOptions: {
        projectService: mode === 'classic' ? true : { EXPERIMENTAL_backend: 'tsgo' },
        tsconfigRootDir: process.cwd(),
      },
    },
    plugins: { bench: { rules: { 'await-thenable': mode === 'adapter' ? adapterRule : rule } } },
    rules: { 'bench/await-thenable': 'error' },
  },
];
