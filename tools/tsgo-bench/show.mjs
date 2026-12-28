import fs from 'node:fs';
const r = JSON.parse(fs.readFileSync(process.argv[2]));
console.log(
  'TOTAL',
  r.tot.n,
  'calls',
  (r.tot.ms / 1e3).toFixed(2),
  's blocked',
);
console.log(
  r.out
    .slice(0, +(process.argv[3] ?? 22))
    .map(
      o =>
        `${String(o.n).padStart(7)} ${String(o.ms).padStart(9)}ms p50=${o.p50us}us p90=${o.p90us}us sent=${o.sentKB}K recv=${o.recvKB}K ${o.sub ? 'sub=' + o.sub : ''} ${o.m}`,
    )
    .join('\n'),
);
if (r.batchSub.length)
  console.log(
    'batch contents',
    r.batchSub
      .slice(0, 12)
      .map(x => x.join(':'))
      .join(' '),
  );
