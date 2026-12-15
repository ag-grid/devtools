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
// A user's project with no CLI installed in it, as when the CLI is run with npx
const project = mkdtempSync(join(tmpdir(), 'ag-grid-devtools-cli-project-'));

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
  writeFileSync(join(work, 'unchanged.js'), `console.log('nothing to migrate');\n`);

  // Config files go in a separate project, which can only reach the CLI the way npx installs it
  writeFileSync(
    join(project, 'wrapped-grid.js'),
    `import { Grid } from '@my-org/grid';\nconst options = {};\nnew Grid(document.body, options);\noptions.api.sizeColumnsToFit();\n`,
  );
  const typesImport = `import type { UserConfig } from '@ag-grid-devtools/cli/user-config';\n`;
  const configObject = `{\n  matchGridImport: ({ importPath }) => importPath === '@my-org/grid',\n}`;
  const configs = {
    // The forms the docs show
    'types.mts': `${typesImport}export default ${configObject} satisfies UserConfig;\n`,
    'types.cts': `${typesImport}module.exports = ${configObject} satisfies UserConfig;\n`,
    'plain.cjs':
      `/** @type {import('@ag-grid-devtools/cli/user-config').UserConfig} */\n` +
      `module.exports = ${configObject};\n`,
    // Mistakes that get an explanation
    'value-import.mts':
      `import { UserConfig } from '@ag-grid-devtools/cli/user-config';\n` +
      `export default ${configObject};\n`,
    // Errors that must be reported as they are
    'missing-helper.mts': `import helper from './no-such-helper.mjs';\nexport default helper;\n`,
    'missing-helper.cjs': `module.exports = require('./no-such-helper.cjs');\n`,
    'esm-syntax.cts': `${typesImport}export default ${configObject} satisfies UserConfig;\n`,
    'cjs-syntax.mts': `${typesImport}module.exports = ${configObject} satisfies UserConfig;\n`,
  };
  for (const [name, source] of Object.entries(configs)) writeFileSync(join(project, name), source);
  const migrateWithConfig = (config, threads) =>
    run(
      cli,
      [
        'migrate',
        '--from=30',
        '--charts=none',
        '--skip-version-check',
        '--allow-untracked',
        '--list-changed-files',
        `--num-threads=${threads}`,
        `--config=${config}`,
        'wrapped-grid.js',
      ],
      project,
    );
  // Runs migrate with a config that must fail, and returns its output
  const configFailure = (config) => {
    try {
      migrateWithConfig(config, 0);
    } catch (error) {
      return `${error.stdout}${error.stderr}`;
    }
    throw new Error(`Expected --config=${config} to fail`);
  };
  const expectConfigError = (config, message) => {
    const output = configFailure(config);
    if (!output.includes(message))
      throw new Error(`Expected an error containing "${message}", got:\n${output}`);
  };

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
    for (const config of ['types.mts', 'types.cts', 'plain.cjs']) {
      check(`a ${config} --config file in a project without the CLI loads, ${mode}`, () => {
        expectEqual(migrateWithConfig(config, threads), 'wrapped-grid.js\n');
      });
    }
  }
  check('a --config file importing a value from the CLI fails, saying to import types only', () => {
    expectConfigError('value-import.mts', 'can only import types from @ag-grid-devtools/cli');
  });
  for (const [config, missing] of [
    ['missing-helper.mts', 'no-such-helper.mjs'],
    ['missing-helper.cjs', 'no-such-helper.cjs'],
    ['no-such-config.mts', 'no-such-config.mts'],
  ]) {
    check(`a --config file failing for another reason reports its own error: ${config}`, () => {
      const output = configFailure(config);
      if (!output.includes(`Cannot find module '`) || !output.includes(missing))
        throw new Error(`Expected the error for the missing ${missing}, got:\n${output}`);
      if (output.includes('can only import types'))
        throw new Error(`Reported as an import of the CLI:\n${output}`);
    });
  }
  check('a .cts --config file using export fails, explaining the module forms', () => {
    expectConfigError('esm-syntax.cts', "is a CommonJS module, so it can't use import or export");
  });
  check('an .mts --config file using module.exports fails, explaining the module forms', () => {
    expectConfigError('cjs-syntax.mts', "is an ES module, so it can't use require()");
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
  check('a --config file importing a value fails in a project with the CLI installed', () => {
    writeFileSync(join(work, 'value-import.mts'), configs['value-import.mts']);
    let output;
    try {
      migrate(`--config=value-import.mts`, 'unchanged.js');
    } catch (error) {
      output = `${error.stdout}${error.stderr}`;
    }
    if (!output?.includes('can only import types from @ag-grid-devtools/cli'))
      throw new Error(`Expected an error saying to import types only, got:\n${output}`);
  });
  check('user-config types resolve for TypeScript', () => {
    writeFileSync(
      join(work, 'config-types.mts'),
      `${typesImport}export default ${configObject} satisfies UserConfig;\n`,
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
  rmSync(project, { recursive: true, force: true });
}
