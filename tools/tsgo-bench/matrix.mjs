// node matrix.mjs <rounds> <out.json> <corpus,corpus> <variant,variant...>  — interleaved runs, medians
import fs from 'node:fs';
import { once } from './one.mjs';
const B = import.meta.dirname,
  W = `${B}/bin`,
  SW = `--import=${B}/swap.mjs`,
  NA = `--import=${B}/napi.mjs`;
const corpora = {
  real: new URL('../../packages/eslint-plugin', import.meta.url).pathname,
  even1024: `${B}/cases/even-1024`,
  even256: `${B}/cases/even-256`,
};
const V = {
  classic: ['classic', {}, []],
  pipe: ['tsgo', {}, []],
  spin: ['tsgo', { TSGO_EXE: `${W}/tsc-proto`, TS_API_SPIN_US: '100' }, [SW]],
  napi: ['tsgo', { TSNODE: `${W}/tsnode-proto.node` }, [NA]],
  pipeWarm: ['tsgo', { TSGO_EXE: `${W}/tsc-proto`, TS_API_WARM: '1' }, [SW]],
  spinWarm: [
    'tsgo',
    { TSGO_EXE: `${W}/tsc-proto`, TS_API_WARM: '1', TS_API_SPIN_US: '100' },
    [SW],
  ],
  napi0: ['tsgo', { TSNODE: `${W}/tsnode-proto.node` }, [NA]],
  pipe0: ['tsgo', { TSGO_EXE: `${W}/tsc-proto` }, [SW]],
  napiNoPre: [
    'tsgo',
    { TSNODE: `${W}/tsnode-proto.node`, TSES_PREFETCH: '1e9' },
    [NA],
  ],
  pipeNoPre: ['tsgo', { TSES_PREFETCH: '1e9' }, []],
  napiWarm: [
    'tsgo',
    { TSNODE: `${W}/tsnode-proto.node`, TS_API_WARM: '1' },
    [NA],
  ],
  napiWarm8: [
    'tsgo',
    { TSNODE: `${W}/tsnode-proto.node`, TS_API_WARM: '8' },
    [NA],
  ],
};
const [rounds, out, cs, vs] = process.argv.slice(2);
const extra = process.env.EXTRA ? ' ' + process.env.EXTRA : '';
const rules = process.env.RULES ?? 'recommended';
const res = {};
for (let r = 0; r < +rounds; r++)
  for (const c of cs.split(',')) {
    const list = vs.split(',');
    for (let i = 0; i < list.length; i++) {
      const v = list[(i + r) % list.length];
      const [b, env, args] = V[v];
      const x = once(corpora[c], 'src' + extra, b, rules, env, args);
      (res[`${c} ${v}`] ??= []).push({
        wall: x.wall,
        parse: x.parse,
        rule: x.rule,
        msgs: x.msgs,
        fatal: x.fatal,
      });
      fs.writeFileSync(out, JSON.stringify(res));
    }
  }
const med = a => {
  a = [...a].sort((x, y) => x - y);
  return a.length % 2
    ? a[a.length >> 1]
    : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
};
for (const [k, a] of Object.entries(res))
  console.log(
    k.padEnd(22),
    `wall ${med(a.map(x => x.wall)).toFixed(1)} (${Math.min(...a.map(x => x.wall)).toFixed(1)}–${Math.max(...a.map(x => x.wall)).toFixed(1)}) parse ${med(a.map(x => x.parse)).toFixed(1)} rules ${med(a.map(x => x.rule)).toFixed(1)} msgs ${[...new Set(a.map(x => x.msgs))]} fatal ${[...new Set(a.map(x => x.fatal))]}`,
  );
