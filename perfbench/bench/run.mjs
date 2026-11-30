// node run.mjs <corpusDir> <runs> <warmups> <glob...>
// Interleaves the three modes each round; reports wall time and --stats parse/rule totals.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [corpus, runs = '10', warmups = '2', ...patterns] = process.argv.slice(2);
const ESLINT = `${process.env.TSE_REPO ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '')}/node_modules/.bin/eslint`;
const CONFIG = path.join(import.meta.dirname, 'eslint.config.mjs');
const MODES = ['classic', 'adapter', 'native'];
const out = path.join(import.meta.dirname, `results-${path.basename(corpus)}.json`);

function once(mode) {
  const start = process.hrtime.bigint();
  const result = spawnSync(ESLINT, ['-c', CONFIG, '--no-inline-config', '--stats', '-f', 'json', ...patterns], {
    cwd: corpus,
    env: { ...process.env, BENCH_MODE: mode },
    maxBuffer: 1 << 30,
    encoding: 'utf8',
  });
  const wall = Number(process.hrtime.bigint() - start) / 1e6;
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`${mode} exited ${result.status}: ${result.stderr}`);
  }
  const files = JSON.parse(result.stdout);
  let parse = 0, rule = 0, total = 0, messages = 0;
  for (const file of files) {
    messages += file.messages.filter(m => m.ruleId === 'bench/await-thenable').length;
    total += file.stats.times.passes.reduce((a, p) => a + p.total, 0);
    for (const pass of file.stats.times.passes) {
      parse += pass.parse.total;
      rule += pass.rules?.['bench/await-thenable']?.total ?? 0;
    }
  }
  return { files: files.length, messages, parse, rule, total, wall };
}

const samples = Object.fromEntries(MODES.map(m => [m, []]));
for (let round = 0; round < Number(warmups) + Number(runs); round++) {
  // Rotate the order so drift doesn't favour one mode.
  const order = MODES.map((_, i) => MODES[(i + round) % MODES.length]);
  for (const mode of order) {
    const sample = once(mode);
    if (round >= Number(warmups)) samples[mode].push(sample);
    process.stderr.write(`${round < Number(warmups) ? 'warmup' : 'run'} ${round} ${mode} wall=${sample.wall.toFixed(0)} parse=${sample.parse.toFixed(0)} rule=${sample.rule.toFixed(0)} msgs=${sample.messages}\n`);
  }
}
fs.writeFileSync(out, JSON.stringify(samples, null, 2));

const stat = values => {
  const s = [...values].sort((a, b) => a - b);
  const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { median, min: s[0], max: s.at(-1) };
};
const fmt = ({ median, min, max }) => `${(median / 1000).toFixed(2)} s (${(min / 1000).toFixed(2)}–${(max / 1000).toFixed(2)})`;
console.log(`| setup | wall | parse (--stats) | rule (--stats) | messages |`);
console.log(`|---|---|---|---|---|`);
for (const mode of MODES) {
  const s = samples[mode];
  const counts = [...new Set(s.map(x => x.messages))].join('/');
  console.log(`| ${mode} | ${fmt(stat(s.map(x => x.wall)))} | ${fmt(stat(s.map(x => x.parse)))} | ${fmt(stat(s.map(x => x.rule)))} | ${counts} |`);
}
