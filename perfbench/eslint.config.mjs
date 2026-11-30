// Mirrors typescript-estree/performance's createESLintConfigFile, plus:
//   BENCH_SETUP = classic | adapter | native   (backend, and which await-thenable implementation runs)
//   BENCH_RULES = floating | recommended | await-thenable
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
// TSE_REPO picks which checkout's build to load (default: the checkout this perfbench/ dir sits in).
const repo = process.env.TSE_REPO ?? path.resolve(import.meta.dirname, '..');
const tseslint = require(`${repo}/packages/typescript-eslint/dist/index.js`);

const setup = process.env.BENCH_SETUP ?? 'classic';
const rules = process.env.BENCH_RULES ?? 'recommended';
// Rules with a tsgo implementation. They run as bench/<name> in every setup, so setups only differ in which create runs.
// All type-aware rules of recommendedTypeChecked (BENCH_ONLY_FIXED=1: the original four).
const FOUR = ['await-thenable', 'no-misused-promises', 'no-unsafe-argument', 'unbound-method'];
const recommendedRules = Object.assign({}, ...tseslint.configs.recommendedTypeChecked.map(c => c.rules ?? {}));
const BENCHED = process.env.BENCH_ONLY_FIXED ? FOUR : Object.keys(recommendedRules)
  .filter(key => key.startsWith('@typescript-eslint/') && recommendedRules[key] !== 'off')
  .map(key => key.slice('@typescript-eslint/'.length))
  .filter(name => tseslint.plugin.rules[name]?.meta.docs?.requiresTypeChecking);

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
// The default implementation on tsgo: hides the backend from RuleCreator's dispatch only.
function adapterRule(rule) {
  return {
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
}
// BENCH_TRACE_RULES=1: globalThis.__benchRule names the rule whose listener runs (for ipc-count).
function traced(name, rule) {
  return {
    ...rule,
    create(context) {
      globalThis.__benchRule = name;
      const listeners = rule.create(context);
      globalThis.__benchRule = undefined;
      return Object.fromEntries(Object.entries(listeners).map(([key, listener]) => [key, (...args) => {
        globalThis.__benchRule = name;
        try { return listener(...args); } finally { globalThis.__benchRule = undefined; }
      }]));
    },
  };
}
const benchRules = Object.fromEntries(BENCHED.map(name => {
  const rule = tseslint.plugin.rules[name];
  const chosen = setup === 'adapter' ? adapterRule(rule) : rule;
  return [name, process.env.BENCH_TRACE_RULES ? traced(name, chosen) : chosen];
}));
const benched = (enabled) => Object.fromEntries(BENCHED.flatMap(name => [
  [`@typescript-eslint/${name}`, 'off'],
  [`bench/${name}`, enabled.includes(name) ? 'error' : 'off'],
]));

const ruleSettings = {
  floating: { '@typescript-eslint/no-floating-promises': 'error' },
  // recommendedTypeChecked with its type-aware rules (and their options) as bench/<name>.
  recommended: Object.fromEntries(BENCHED.flatMap(name => [
    [`@typescript-eslint/${name}`, 'off'],
    [`bench/${name}`, recommendedRules[`@typescript-eslint/${name}`]],
  ])),
  'await-thenable': benched(['await-thenable']),
  // Only the rules with a tsgo implementation.
  fixed: benched(FOUR),
}[rules] ?? (rules.startsWith('only:')
  ? BENCHED.includes(rules.slice(5)) ? benched([rules.slice(5)]) : { [`@typescript-eslint/${rules.slice(5)}`]: 'error' }
  : undefined);

export default tseslint.config(
  rules === 'recommended' ? tseslint.configs.recommendedTypeChecked : tseslint.configs.base,
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: {
        disallowAutomaticSingleRunInference: true,
        projectService: setup === 'classic' ? true : { EXPERIMENTAL_backend: 'tsgo' },
        tsconfigRootDir: process.cwd(),
      },
    },
    plugins: { bench: { rules: benchRules } },
    rules: ruleSettings,
  },
);
