// BENCH_BACKEND=classic|tsgo  BENCH_RULES=recommended|floating|repo
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const repo =
  process.env.TSE_REPO ??
  new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const tseslint = require(`${repo}/packages/typescript-eslint/dist/index.js`);
const tsgo = process.env.BENCH_BACKEND === 'tsgo';
const rules = process.env.BENCH_RULES ?? 'recommended';
export default tseslint.config(
  { ignores: ['**/dist/**', '**/*.d.ts', '**/fixtures/**'] },
  {
    files: ['**/*.ts', '**/*.mts'],
    extends:
      rules === 'recommended'
        ? tseslint.configs.recommendedTypeChecked
        : rules === 'strict'
          ? [
              tseslint.configs.strictTypeChecked,
              tseslint.configs.stylisticTypeChecked,
            ]
          : [tseslint.configs.base],
    languageOptions: {
      parserOptions: {
        disallowAutomaticSingleRunInference: true,
        projectService: tsgo ? { EXPERIMENTAL_backend: 'tsgo' } : true,
        tsconfigRootDir: process.cwd(),
      },
    },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules:
      rules === 'floating'
        ? { '@typescript-eslint/no-floating-promises': 'error' }
        : {},
  },
);
