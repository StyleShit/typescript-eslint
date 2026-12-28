#!/bin/sh
# Builds the tsgo prototypes and generates the synthetic corpora. Needs git, Go 1.27+ and a C compiler; run `pnpm build` first.
set -e
cd "$(dirname "$0")"; here=$PWD; mkdir -p bin work
headers="$(node -p 'path.resolve(process.execPath, "../../include/node")')"
[ -f "$headers/node_api.h" ] || { echo "no Node headers at $headers"; exit 1; }
if [ ! -d work/ts7 ]; then
  git clone --filter=blob:none https://github.com/microsoft/TypeScript.git work/ts7
  git -C work/ts7 checkout -q 715a8bf8d1 # v7.1.2
  git -C work/ts7 apply "$here/tsgo.patch"
  cp work/ts7/tsc/cmd/tsc/default.pgo work/ts7/tsc/cmd/tsnode/
fi
if [ ! -d work/performance ]; then
  git clone https://github.com/typescript-eslint/performance.git work/performance
  git -C work/performance checkout -q baa7345
  (cd work/performance && npm install --ignore-scripts --no-audit --no-fund)
fi
(cd work/ts7/tsc && go build -o "$here/bin/tsc-proto" ./cmd/tsc && CGO_CFLAGS="-I$headers" go build -buildmode=c-shared -o "$here/bin/tsnode-proto.node" ./cmd/tsnode)
PERF_REPO="$here/work/performance" node --experimental-strip-types gen-cases.mts 256 1024
sh hook.sh
