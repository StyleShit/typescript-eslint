#!/bin/sh
# Lets the scripts swap the transport, by patching the gitignored build output. An nx build undoes it.
set -e
cd "$(dirname "$0")/../../packages/typescript-estree/dist/native"
node -e '
const fs = require("fs"); const edit = (f, a, b) => { let s = fs.readFileSync(f, "utf8"); if (s.includes(b)) return; if (!s.includes(a)) throw new Error("cannot patch " + f); fs.writeFileSync(f, s.replace(a, b)); };
edit("createNativeProjectService.js", "return new API({ cwd, runExternalCode })", "return new API(globalThis.__tsTransport ? { transport: globalThis.__tsTransport(cwd) } : { cwd, runExternalCode })");
edit("nativeCheckerAdapter.js", "const PREFETCH_TYPES_AFTER_MISSES = 0.1;", "const PREFETCH_TYPES_AFTER_MISSES = +(process.env.TSES_PREFETCH ?? 0.1);");'
echo "transport hook applied"
