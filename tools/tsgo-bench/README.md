# tsgo backend performance experiments

Throwaway research scripts, not meant to be merged. They compare ways of talking to tsgo from the
`EXPERIMENTAL_backend: 'tsgo'` project service.

## Setup

Needs git, Go 1.27+ and a C compiler. Tested on Linux x64 only; the macOS flags are untested, and Windows won't work.

```sh
pnpm install && pnpm build   # from the repo root
sh tools/tsgo-bench/setup.sh # clones TypeScript v7.1.2, applies tsgo.patch, builds, generates corpora
```

`setup.sh` also patches the gitignored `typescript-estree/dist` so scripts can swap the transport. An nx build undoes
that; run `sh tools/tsgo-bench/hook.sh` to redo it, or rebuild `typescript-estree` to get a clean one.

## Running (from this directory)

```sh
node echo.mjs                                                # pipe round-trip time to stock tsgo
ECHO=1 node napi.mjs                                         # the same for the in-process addon
node matrix.mjs 3 out.json even1024,real classic,pipe,napi0  # full lint runs: <rounds> <out> <corpora> <variants>
EXTRA="--concurrency 4" node matrix.mjs 1 out.json real classic,pipe,napi0
node query.mjs "$PWD/cases/even-256" pipe query              # pipe|spin|napi  direct|batch|query
```

Variants: `classic`, `pipe` (stock tsgo), `spin` (tsgo polls stdin before sleeping), `napi`/`napi0` (tsgo as a Node
addon), `pipe0` (the patched binary, behaving as stock), `pipeWarm`/`napiWarm` (types computed in the background),
`pipeNoPre`/`napiNoPre` (our type prefetch turned off). `real` is `packages/eslint-plugin/src`.
Nothing else should be running: concurrent work skews results by 15% or more.

## Results so far

4 vCPU cloud VM, Node 22.24, `recommendedTypeChecked`, wall seconds. Raw data in `results/`.

| run                                  | corpus   | classic | tsgo pipe | tsgo in-process |
| ------------------------------------ | -------- | ------- | --------- | --------------- |
| 1 worker, median of 3 (`m1`)         | even1024 | 19.2    | 30.6      | 20.1            |
| 1 worker, median of 3 (`m1`)         | real     | 24.4    | 18.6      | 14.1            |
| `--concurrency 2`, single run (`c2`) | even1024 | 13.3    | 16.4      | 12.2            |
| `--concurrency 2`, single run (`c2`) | real     | 17.0    | 11.3      | 10.3            |
| `--concurrency 4`, single run (`c4`) | even1024 | 13.5    | 13.6      | 11.8            |
| `--concurrency 4`, single run (`c4`) | real     | 20.3    | 11.1      | 13.3            |

All of these include the `no-base-to-string` caching on this branch.

- **Round trip**: about 50us over the pipe, 0.5-0.8us in-process, 15us for wasm. Most of the pipe cost is waking an
  idle core, which is probably cheaper on bare metal. Measure this first on a new machine.
- **Spinning before sleep** (`m1`): 28.8 (even1024) and 17.5 (real), about 6% better than the pipe.
- **wasm**: slower than the native pipe end to end (single runs: 15.8 vs 9.3 on 256 files, 45 vs about 20 on real).
- **Nested query** (`queryTypes`, in `tsgo.patch`): "is this expression thenable?" for every expression, 3-6x faster
  than today's batching over the pipe. Single runs of the question alone; no rule uses it yet.
- **Background warming** (`w0`, `w1`): faster on even1024, slower on real, and it changes 4 messages (see below).
- **Our type prefetch** (`p1`): turning it off makes no difference beyond noise on either transport.
- **348 vs 344 messages on real**: not a tsgo bug. In `unbound-method.ts`, whether `parent` is `any` depends on which
  node is asked about first, and TS 6 has the same triggers (`order/real.mjs ts6|tsgo`).

## Not done yet

- `no-base-to-string` before vs after the caching, measured end to end.
- Repeats of the `--concurrency` runs, and one server shared by all workers.
- A real rule on `queryTypes`, to see what it saves in a full lint run.
