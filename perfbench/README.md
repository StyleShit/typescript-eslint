# tsgo perf benchmark

Reproduces `results-allrec2.json` and `results-allrec3.json`. Each compares three setups on cases from [typescript-eslint/performance](https://github.com/typescript-eslint/performance) (the "even" layout with 128, 1,024 and 4,096 files):

- `classic`: the classic TypeScript project service.
- `adapter`: tsgo, with every rule running its default implementation through the classic-API adapter.
- `native`: tsgo, with the native rule implementations (`backends: { tsgo }`).

The ruleset is either `recommended` (recommendedTypeChecked) or `floating` (only no-floating-promises).

The reference numbers are from a 4-vCPU Intel Xeon @ 2.10 GHz Linux cloud box with 15 GB RAM, Node 22.23, ESLint 10.15 and `@typescript/native` 7.1.0-dev.20261009.1:

- `results-allrec2.json` is from the commit before `73e4a1a01`.
- `results-allrec3.json` is from `73e4a1a01`, which this branch is based on.

Compare ratios between setups across machines, not absolute times.

## Prerequisites

- Node ≥ 22.18, so `gen-cases.mts` runs with built-in type stripping.
- pnpm, the version from the root `package.json` `packageManager` field (`corepack enable` works).
- [hyperfine](https://github.com/sharkdp/hyperfine) on `PATH` (`brew install hyperfine`).
- A checkout of typescript-eslint/performance for the case generator. The reference cases came from its commit `baa734580e406a46032bb163ebef2f718ee0dc1d`.

## Build (from the repo root)

```sh
pnpm install
pnpm nx run-many -t build -p typescript-estree eslint-plugin typescript-eslint
```

The harness loads `packages/typescript-eslint/dist`, so rebuild after any source change. If a build fails on a type error, nx can leave an old `dist` in place. Check that the build actually succeeded.

## Generate the cases

```sh
git clone https://github.com/typescript-eslint/performance ../performance
git -C ../performance checkout baa734580e406a46032bb163ebef2f718ee0dc1d
(cd ../performance && npm install)
cd perfbench
PERF_REPO=../../performance node gen-cases.mts 128 1024 4096
```

`PERF_REPO` defaults to `../../performance` relative to `perfbench/`, which is a sibling of the typescript-eslint checkout. The cases are written to `perfbench/cases/even-<n>` and are gitignored. Each case lints with exactly 1 `no-floating-promises` message, so `messages` is 1 per run in the results.

## Measure

```sh
cd perfbench
SETUPS=classic,adapter,native RULESETS=recommended,floating RESULTS=results-mac.json node measure.mjs
RESULTS=results-mac.json node summarize2.mjs
```

That is 18 cases × (1 warmup + 10 runs). On the reference box that is about 1.5 hours, mostly the 4,096-file cases.

`measure.mjs` resumes: it skips any case already in the `RESULTS` file, so after an interruption, rerun the same command. Delete a case's key from the JSON to remeasure it. Don't reuse `results-allrec*.json` as `RESULTS`, or nothing will run.

Environment variables for `measure.mjs`:

| var | default | meaning |
|---|---|---|
| `SETUPS` | `classic,adapter,native` | Setups to measure. `simple` is native from another checkout, given in `SIMPLE_REPO`. |
| `RULESETS` | `floating,recommended,await-thenable` | Also accepts `fixed`, or `only:<rule>`. |
| `SIZES` | `128,1024,4096` | Which `cases/even-<n>` to run. |
| `RUNS` | `10` | hyperfine runs per case, after 1 warmup. |
| `RESULTS` | `results.json` | Output file, relative to `perfbench/`. |
| `TSE_REPO` | the parent of `perfbench/` | The typescript-eslint checkout whose `dist` and `node_modules/.bin/eslint` are used. |

hyperfine prints "Ignoring non-zero exit code" for every case. That is expected: ESLint exits 1 because of the planted message.

`summarize2.mjs` prints `WARNING <case>` when a case doesn't have exactly 10 runs or its runs disagree on the message count.

## Cloud-box specifics, already made portable

- The original scripts hardcoded `/home/user/typescript-eslint` and a `/tmp/claude-0/.../scratchpad` path. They now resolve the repo from this directory, or from `TSE_REPO`. The case generator reads `PERF_REPO`.
- `gen-cases.ts` was renamed `gen-cases.mts`, so Node treats it as ESM outside a `"type": "module"` package.
- Nothing else is machine-specific. `@typescript/native` installs its platform binary (darwin-arm64 on Apple silicon) through `pnpm install`.

## `bench/`: one-off analysis tools

These aren't needed for the results above. They also resolve the repo from `../..` or `TSE_REPO`.

- `ipc-rules.mjs` and `ipc-rules-all.mjs` are `--import` preloads. They count native API round trips and client time per rule and write JSON to `IPC_OUT`. They need `BENCH_TRACE_RULES=1`. Run them from a case directory:

  ```sh
  cd perfbench/cases/even-1024
  BENCH_TRACE_RULES=1 BENCH_SETUP=native BENCH_RULES=recommended IPC_OUT=../../ipc.json \
    node --import ../../bench/ipc-rules.mjs ../../../node_modules/eslint/bin/eslint.js \
    -c ../../eslint.config.mjs src -f json -o /dev/null
  ```

- `ipc-count.mjs`, `ipc-kinds.mjs`, `ipc-params.mjs`, `ipc-types.mjs` and `ipc-sample.mjs` are other request breakdowns. They are preloads too.
- `prof-analyze.mjs` and `prof-under.mjs` summarize `--cpu-prof` profiles.
- `trace-tsgo.cjs` is a `--require` preload. It logs which `rules/tsgo` modules were loaded.
- `run.mjs`, `eslint.config.mjs`, `gen.mjs` and `gen2.mjs` are an older await-thenable-only stress harness.
