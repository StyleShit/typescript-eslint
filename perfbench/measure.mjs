// Like typescript-eslint/performance's measure.ts: hyperfine per case (1 warmup, 10 runs),
// plus ESLint --stats from the same runs for parse/rule time.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const REPO = process.env.TSE_REPO ?? path.resolve(here, '..');
const ESLINT = path.join(REPO, 'node_modules/.bin/eslint');
const sizes = (process.env.SIZES ?? '128,1024,4096').split(',');
const ruleSets = (process.env.RULESETS ?? 'floating,recommended,await-thenable').split(',');
const setups = (process.env.SETUPS ?? 'classic,adapter,native').split(',');
// A setup's environment. 'simple' is the native setup built from another checkout (SIMPLE_REPO).
const setupEnv = setup => setup === 'simple'
  ? `BENCH_SETUP=native TSE_REPO=${process.env.SIMPLE_REPO}`
  : setup.endsWith('-eager')
    ? `TSE_EAGER_PREFETCH=1 BENCH_SETUP=${setup.slice(0, -'-eager'.length)}`
    : `BENCH_SETUP=${setup}`;
const resultsPath = path.join(here, process.env.RESULTS ?? 'results.json');
const results = fs.existsSync(resultsPath) ? JSON.parse(fs.readFileSync(resultsPath, 'utf8')) : {};

for (const size of sizes) {
  for (const rules of ruleSets) {
    for (const setup of setups) {
      const name = `${size}-${rules}-${setup}`;
      if (results[name]) continue;
      const cwd = path.join(here, 'cases', `even-${size}`);
      const statsDir = path.join(here, 'stats', name);
      fs.rmSync(statsDir, { force: true, recursive: true });
      fs.mkdirSync(statsDir, { recursive: true });
      const exportPath = path.join(statsDir, 'hyperfine.json');
      const command = `${setupEnv(setup)} BENCH_RULES=${rules} ${ESLINT} -c ../../eslint.config.mjs src --stats -f json -o ${statsDir}/run-$(date +%s%N).json`;
      console.error(`Measuring ${name}...`);
      execFileSync('hyperfine', [command, '--shell=default', '--ignore-failure', '--warmup', '1', '--runs', process.env.RUNS ?? '10',
        '--metrics', 'time_wall_clock,memory_peak_resident', '--export-json', exportPath, '--style', 'basic'],
        { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
      const { summary } = JSON.parse(fs.readFileSync(exportPath, 'utf8')).results[0];
      // Drop the warmup's stats file: the earliest one.
      const runs = fs.readdirSync(statsDir).filter(f => f.startsWith('run-')).sort().slice(1);
      const stats = runs.map(file => {
        let parse = 0, rulesTotal = 0, awaitThenable = 0, messages = 0;
        const perRule = {};
        for (const f of JSON.parse(fs.readFileSync(path.join(statsDir, file), 'utf8'))) {
          messages += f.messages.length;
          for (const pass of f.stats.times.passes) {
            parse += pass.parse.total;
            for (const [ruleId, t] of Object.entries(pass.rules ?? {})) {
              rulesTotal += t.total;
              if (ruleId === 'bench/await-thenable') awaitThenable += t.total;
              if (ruleId.startsWith('bench/')) perRule[ruleId] = (perRule[ruleId] ?? 0) + t.total;
            }
          }
        }
        return { awaitThenable, messages, parse, perRule, rulesTotal };
      });
      results[name] = { cpu: summary.time_cpu, memory: summary.memory_peak_resident, stats, time: summary.time_wall_clock };
      fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
      fs.rmSync(statsDir, { recursive: true });
    }
  }
}
console.error('done');
