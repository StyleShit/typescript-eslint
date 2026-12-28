// attributes every server request to the rule function that caused it (napi transport)
import './napi.mjs';
const mk = globalThis.__tsTransport;
Error.stackTraceLimit = 60;
const byRule = new Map(),
  byFn = new Map(),
  dup = new Map();
let total = 0,
  dups = 0,
  seen = new Set();
globalThis.__tsTransport = cwd => {
  const t = mk(cwd);
  const o = t.requestSync;
  t.requestSync = (m, p) => {
    total++;
    const k = m + p;
    const isDup = seen.has(k);
    if (isDup) dups++;
    seen.add(k);
    const st = new Error().stack;
    const f = st.match(
      /at (?:Object\.)?(\S+) \(.*eslint-plugin\/dist\/(rules\/[^:)]+):(\d+)/,
    );
    const fr = [
      ...st.matchAll(
        /at (?:Object\.)?(\S+) \(.*eslint-plugin\/dist\/(rules\/[^:)]+)/g,
      ),
    ];
    const top =
      [...st.matchAll(/eslint-plugin\/dist\/rules\/([^:)]+)/g)].at(-1)?.[1] ??
      'parse/other';
    byRule.set(top, (byRule.get(top) ?? 0) + 1);
    const kk = `${m} < ${fr[0] ? fr[0][1] + ' ' + fr[0][2] : 'other'}`;
    const e = byFn.get(kk) ?? [0, 0];
    e[0]++;
    if (isDup) e[1]++;
    byFn.set(kk, e);
    return o(m, p);
  };
  return t;
};
process.on('exit', () => {
  const top = (m, n) =>
    [...m]
      .sort((a, b) => (b[1][0] ?? b[1]) - (a[1][0] ?? a[1]))
      .slice(0, n)
      .map(([k, v]) => `${String(v).padStart(12)} ${k}`)
      .join('\n');
  console.error(
    `total ${total}, exact repeats ${dups}\n${top(byRule, 14)}\n-- calls,repeats\n${top(byFn, 26)}`,
  );
});
