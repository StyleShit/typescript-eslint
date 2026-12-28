// Generates typescript-eslint/performance "even" layout cases with its own creators.
import fs from 'node:fs/promises';
import path from 'node:path';
// PERF_REPO: a checkout of github.com/typescript-eslint/performance (setup.sh makes one).
const { writeCaseFiles } = await import(
  path.join(
    process.env.PERF_REPO ??
      path.resolve(import.meta.dirname, '../../performance'),
    'src/creators/writeCaseFiles.ts',
  )
);

const sizes = process.argv.slice(2).map(Number);
for (const files of sizes) {
  const directory = path.join(import.meta.dirname, 'cases', `even-${files}`);
  await fs.rm(directory, { force: true, recursive: true });
  await fs.mkdir(path.join(directory, 'src'), { recursive: true });
  const written = await writeCaseFiles(
    {
      files,
      layout: 'even',
      rules: 'recommended',
      singleRun: false,
      types: 'service',
    },
    directory,
  );
  // Their per-case config is replaced by ../../eslint.config.js, which picks setup and rules from env.
  await fs.rm(path.join(directory, 'eslint.config.js'));
  console.log(`even-${files}: ${written} files`);
}
