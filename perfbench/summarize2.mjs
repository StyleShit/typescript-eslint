// Tables for results files with any subset of setups (classic, adapter, native, simple).
// Wall: hyperfine median (min–max). Rule times: median of ESLint --stats over the same runs.
import fs from 'node:fs';
const r = JSON.parse(fs.readFileSync(new URL('./' + (process.env.RESULTS ?? 'results-final.json'), import.meta.url), 'utf8'));
const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const names = { classic: 'classic', adapter: 'tsgo + adapter', native: 'tsgo + native (full)', simple: 'tsgo + native (simple)' };
const setups = Object.keys(names).filter(s => Object.keys(r).some(k => k.endsWith('-' + s)));
const cases = [...new Set(Object.keys(r).map(k => k.split('-').slice(0, -1).join('-')))];
const ratio = (a, b) => (a != null && b != null ? `${(a / b).toFixed(2)}×` : '–');
const vsAdapter = setups.filter(s => s === 'native' || s === 'simple');

console.log(`| files | rules | ${setups.map(s => names[s]).join(' | ')} | ${vsAdapter.map(s => `${s} / adapter`).join(' | ')} |`);
console.log(`|---|---|${setups.map(() => '---').join('|')}|${vsAdapter.map(() => '---').join('|')}|`);
for (const c of cases) {
  const [files, ...rest] = c.split('-');
  const t = s => r[`${c}-${s}`]?.time;
  const cells = setups.map(s => t(s) ? `${t(s).median.toFixed(2)} s (${t(s).min.toFixed(2)}–${t(s).max.toFixed(2)})` : '–');
  console.log(`| ${files} | ${rest.join('-')} | ${cells.join(' | ')} | ${vsAdapter.map(s => ratio(t(s)?.median, t('adapter')?.median)).join(' | ')} |`);
}

console.log('\nRule time (all enabled rules), median --stats:\n');
console.log(`| files | rules | ${setups.map(s => names[s]).join(' | ')} |`);
console.log(`|---|---|${setups.map(() => '---').join('|')}|`);
for (const c of cases) {
  const [files, ...rest] = c.split('-');
  const cells = setups.map(s => { const v = r[`${c}-${s}`]; return v ? `${(median(v.stats.map(x => x.rulesTotal)) / 1000).toFixed(2)} s` : '–'; });
  console.log(`| ${files} | ${rest.join('-')} | ${cells.join(' | ')} |`);
}

const rules = ['await-thenable', 'no-misused-promises', 'no-unsafe-argument', 'unbound-method'];
const fixedCases = cases.filter(c => c.endsWith('-fixed'));
if (fixedCases.length) {
  console.log('\nPer rule (fixed rule set), median --stats:\n');
  console.log(`| files | rule | ${setups.map(s => names[s]).join(' | ')} |`);
  console.log(`|---|---|${setups.map(() => '---').join('|')}|`);
  for (const c of fixedCases) {
    for (const rule of rules) {
      const cells = setups.map(s => { const v = r[`${c}-${s}`]; return v ? `${(median(v.stats.map(x => x.perRule?.[`bench/${rule}`] ?? 0)) / 1000).toFixed(2)} s` : '–'; });
      console.log(`| ${c.split('-')[0]} | ${rule} | ${cells.join(' | ')} |`);
    }
  }
}

// Sanity: every case has 10 measured runs and the same message count across setups.
for (const c of cases) {
  const counts = setups.map(s => r[`${c}-${s}`]).filter(Boolean).map(v => `${v.time.count}runs/${[...new Set(v.stats.map(x => x.messages))].join(',')}msgs`);
  if (new Set(counts.map(x => x.split('/')[1])).size > 1 || counts.some(x => !x.startsWith('10runs'))) console.log(`WARNING ${c}: ${counts.join(' ')}`);
}
