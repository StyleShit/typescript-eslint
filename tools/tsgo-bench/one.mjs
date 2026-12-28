// node one.mjs <cwd> <glob> <backend> <rules> [ENV=..]  -> one run, prints wall/parse/rules/messages
import { spawnSync } from 'node:child_process';
export function once(cwd, glob, backend, rules, env = {}, nodeArgs = []) {
  const repo =
    env.TSE_REPO ??
    new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
  const s = process.hrtime.bigint();
  const r = spawnSync(
    process.execPath,
    [
      ...nodeArgs,
      `${repo}/node_modules/eslint/bin/eslint.js`,
      '-c',
      new URL('./config.mjs', import.meta.url).pathname,
      '--no-inline-config',
      '--stats',
      '-f',
      'json',
      ...glob.split(' '),
    ],
    {
      cwd,
      env: {
        ...process.env,
        BENCH_BACKEND: backend,
        BENCH_RULES: rules,
        ...env,
      },
      maxBuffer: 1 << 30,
      encoding: 'utf8',
    },
  );
  const wall = Number(process.hrtime.bigint() - s) / 1e9;
  if (r.signal || !r.stdout)
    throw new Error(
      `status ${r.status} signal ${r.signal} ${r.stderr.slice(0, 3000)}`,
    );
  if (r.status !== 0 && r.status !== 1)
    throw new Error(r.stderr.slice(0, 3000));
  let parse = 0,
    rule = 0,
    msgs = 0,
    fatal = 0;
  const per = {};
  const files = JSON.parse(r.stdout);
  const all = [];
  for (const f of files) {
    msgs += f.messages.length;
    for (const m of f.messages) {
      if (m.fatal) {
        fatal++;
        if (fatal === 1) console.error(m.message.slice(0, 600));
      }
      all.push(`${f.filePath}:${m.line}:${m.column}:${m.ruleId}:${m.message}`);
    }
    for (const p of f.stats.times.passes) {
      parse += p.parse.total;
      for (const [k, t] of Object.entries(p.rules ?? {})) {
        rule += t.total;
        per[k] = (per[k] ?? 0) + t.total;
      }
    }
  }
  return {
    wall,
    parse: parse / 1e3,
    rule: rule / 1e3,
    msgs,
    fatal,
    files: files.length,
    per,
    all,
    stderr: r.stderr,
  };
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [cwd, glob, backend, rules, ...rest] = process.argv.slice(2);
  const env = Object.fromEntries(
    rest
      .filter(a => a.includes('=') && !a.startsWith('--'))
      .map(a => a.split(/=(.*)/s).slice(0, 2)),
  );
  const r = once(
    cwd,
    glob,
    backend,
    rules,
    env,
    rest.filter(a => a.startsWith('--')),
  );
  if (r.stderr) console.error(r.stderr.slice(0, 6000));
  console.log(
    backend,
    rules,
    `files=${r.files} wall=${r.wall.toFixed(2)} parse=${r.parse.toFixed(2)} rules=${r.rule.toFixed(2)} msgs=${r.msgs} fatal=${r.fatal}`,
  );
  if (process.env.PER)
    console.log(
      Object.entries(r.per)
        .sort((a, b) => b[1] - a[1])
        .slice(0, +process.env.PER)
        .map(([k, v]) => `  ${v.toFixed(0)}ms ${k}`)
        .join('\n'),
    );
}
