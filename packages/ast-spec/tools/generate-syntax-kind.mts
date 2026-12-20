// api-extractor can't inline `SyntaxKind` from `typescript` (it's exported via
// `export = ts`), so we generate a local copy and point api-extractor at it
// (see `paths` in `api-extractor.json`).

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const OUTPUT_PATH = path.resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../dist/generated/typescript.d.ts',
);

const TYPESCRIPT_DTS_PATH = createRequire(import.meta.url).resolve(
  'typescript/lib/typescript.d.ts',
);

// Copy the declaration, not the runtime enum: the runtime one has extra
// `@internal` members, which makes it incompatible with `ts.SyntaxKind`.
const program = ts.createProgram([TYPESCRIPT_DTS_PATH], {});
const checker = program.getTypeChecker();
const sourceFile = program.getSourceFile(TYPESCRIPT_DTS_PATH);
const moduleSymbol = sourceFile && checker.getSymbolAtLocation(sourceFile);

const declaration =
  moduleSymbol &&
  checker
    .tryGetMemberInModuleExports('SyntaxKind', moduleSymbol)
    ?.declarations?.find(ts.isEnumDeclaration);

if (!declaration) {
  throw new Error(`Couldn't find \`SyntaxKind\` in ${TYPESCRIPT_DTS_PATH}`);
}

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });

fs.writeFileSync(OUTPUT_PATH, `export declare ${declaration.getText()}\n`);
