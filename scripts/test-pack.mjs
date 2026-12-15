#!/usr/bin/env node
// Smoke test of the published package: packs the built dist, installs the tarball into a temporary
// project with no other dependencies, and runs the CLI the way users do.
// Run `npm run build` first. Usage: npm run test:pack
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'));
const work = mkdtempSync(join(tmpdir(), 'ag-grid-devtools-cli-pack-'));

function run(command, args, cwd = work) {
  return execFileSync(command, args, { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function check(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`FAILED - ${name}\n${error.stdout ?? ''}${error.stderr ?? ''}${error.message}`);
    process.exitCode = 1;
  }
}

function expectEqual(actual, expected) {
  if (actual !== expected)
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

try {
  const tarball = join(
    work,
    run('npm', ['pack', '--pack-destination', work], root).trim().split('\n').pop(),
  );
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'pack-test', private: true }));
  run('npm', ['install', '--no-audit', '--no-fund', tarball]);
  const cli = join(work, 'node_modules', '.bin', 'ag-grid-devtools-cli');
  const migrate = (...args) =>
    run(cli, [
      'migrate',
      '--from=30',
      '--charts=none',
      '--skip-version-check',
      '--allow-untracked',
      ...args,
    ]);

  writeFileSync(
    join(work, 'grid.js'),
    `import { Grid } from '@ag-grid-community/core';\nconst options = {};\nnew Grid(document.body, options);\noptions.api.sizeColumnsToFit();\n`,
  );
  writeFileSync(
    join(work, 'wrapped-grid.js'),
    `import { Grid } from '@my-org/grid';\nconst options = {};\nnew Grid(document.body, options);\noptions.api.sizeColumnsToFit();\n`,
  );
  writeFileSync(join(work, 'unchanged.js'), `console.log('nothing to migrate');\n`);
  // Config files in the styles the docs show. Node runs them with their types removed.
  const configBody =
    `defineUserConfig({\n` +
    `  matchGridImport: ({ importPath }: { importPath: string }): boolean => importPath === '@my-org/grid',\n` +
    `})`;
  writeFileSync(
    join(work, 'user-config.mts'),
    `import { defineUserConfig } from '@ag-grid-devtools/cli/user-config';\n` +
      `export default ${configBody};\n`,
  );
  writeFileSync(
    join(work, 'user-config.cts'),
    `const { defineUserConfig } = require('@ag-grid-devtools/cli/user-config');\n` +
      `module.exports = ${configBody};\n`,
  );
  writeFileSync(
    join(work, 'import-config.cts'),
    `import { defineUserConfig } from '@ag-grid-devtools/cli/user-config';\n` +
      `export default ${configBody};\n`,
  );
  const migrateWithConfig = (config, threads) =>
    migrate(
      '--list-changed-files',
      `--num-threads=${threads}`,
      `--config=${config}`,
      'wrapped-grid.js',
    );

  check('installs with no dependencies', () => {
    const installed = JSON.parse(run('npm', ['ls', '--all', '--json'])).dependencies;
    expectEqual(Object.keys(installed['@ag-grid-devtools/cli'].dependencies ?? {}).length, 0);
  });
  check('--version prints the package version', () => {
    expectEqual(run(cli, ['--version']).trim(), version);
  });
  check('--list-changed-files lists only files that would change', () => {
    expectEqual(migrate('--list-changed-files', 'grid.js', 'unchanged.js'), 'grid.js\n');
  });
  check('migrate rewrites files, with multiple worker threads', () => {
    migrate('--num-threads=2', 'grid.js', 'unchanged.js');
    const output = readFileSync(join(work, 'grid.js'), 'utf-8');
    if (!output.includes('createGrid')) throw new Error(`grid.js was not migrated:\n${output}`);
  });
  for (const threads of [0, 2]) {
    const mode = threads ? 'in worker threads' : 'single-threaded';
    check(`an .mts --config file using import loads, ${mode}`, () => {
      expectEqual(migrateWithConfig('user-config.mts', threads), 'wrapped-grid.js\n');
    });
    check(`a .cts --config file using require loads, ${mode}`, () => {
      expectEqual(migrateWithConfig('user-config.cts', threads), 'wrapped-grid.js\n');
    });
  }
  check('a .cts --config file using import fails, saying to rename it to .mts', () => {
    let output;
    try {
      migrateWithConfig('import-config.cts', 0);
    } catch (error) {
      output = `${error.stdout}${error.stderr}`;
    }
    if (!output?.includes('Rename it to .mts'))
      throw new Error(`Expected an error saying to rename to .mts, got:\n${output}`);
  });
  check('Vue files with TypeScript parse with the bundled TypeScript compiler', () => {
    const fixture = join(root, 'src/test/e2e/vue-ts-parser');
    writeFileSync(join(work, 'file.vue'), readFileSync(join(fixture, 'input-files/file.vue')));
    migrate('--num-threads=0', 'file.vue');
    expectEqual(
      readFileSync(join(work, 'file.vue'), 'utf-8'),
      readFileSync(join(fixture, 'expected/file.vue'), 'utf-8'),
    );
  });
  check('user-config can be required and imported', () => {
    run('node', ['-e', `require('@ag-grid-devtools/cli/user-config').defineUserConfig({})`]);
    run('node', [
      '--input-type=module',
      '-e',
      `(await import('@ag-grid-devtools/cli/user-config')).defineUserConfig({})`,
    ]);
  });
  check('user-config types resolve for TypeScript', () => {
    writeFileSync(
      join(work, 'config-types.mts'),
      `import { defineUserConfig } from '@ag-grid-devtools/cli/user-config';\n` +
        `defineUserConfig({ matchGridImport: ({ importPath }) => importPath === 'x' });\n`,
    );
    const tsc = join(root, 'node_modules', '.bin', 'tsc');
    run(tsc, [
      '--noEmit',
      '--strict',
      '--module',
      'nodenext',
      '--moduleResolution',
      'nodenext',
      'config-types.mts',
    ]);
  });
} finally {
  rmSync(work, { recursive: true, force: true });
}
