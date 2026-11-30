import fs from 'node:fs';
import path from 'node:path';
const [FILES = 100, GROUPS = 20] = process.argv.slice(2).map(Number);
const dir = path.join(import.meta.dirname, process.env.OUT ?? 'stress');
fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
  compilerOptions: { strict: true, target: 'es2022', module: 'nodenext', lib: ['es2022'], noEmit: true, skipLibCheck: true },
  include: ['src'],
}, null, 2));
for (let k = 0; k < FILES; k++) {
  let s = `export class Thenable${k} {\n  then(onfulfilled: (value: number) => void): void {\n    onfulfilled(${k});\n  }\n}\n`;
  s += `export class RestThenable${k} {\n  then(...callbacks: ((value: string) => void)[]): void {\n    callbacks.forEach(cb => cb('${k}'));\n  }\n}\n`;
  for (let j = 0; j < GROUPS; j++) {
    const I = `Item${k}_${j}`;
    s += `
export interface ${I} { id: number; value${j}: string; nested: { k${k}: boolean } }
declare function fetch${I}(): Promise<${I}>;
declare const maybe${I}: Promise<${I}> | ${I} | undefined;
declare const plain${I}: ${I};
declare const list${I}: ${I}[];
declare const lazy${I}: () => Promise<${I}>;

export async function use${I}<T extends Promise<${I}>, U>(t: T, u: U, anyValue: any, unknownValue: unknown): Promise<number> {
  const a = await fetch${I}();
  const b = await maybe${I};
  const c = await plain${I};
  const d = await t;
  const e = await u;
  await anyValue;
  await unknownValue;
  await new Thenable${k}();
  await new RestThenable${k}();
  await lazy${I}();
  await list${I};
  await (${j} + a.id);
${process.env.NO_AGGREGATOR ? '' : `  await Promise.all(list${I}.map(async item => ({ ...item, extra: await fetch${I}() })));`}
  return a.id + (b?.id ?? 0) + c.id + d.id + String(e).length;
}
`;
  }
  fs.writeFileSync(path.join(dir, 'src', `file${k}.ts`), s);
}
console.log(`wrote ${FILES} files`);
