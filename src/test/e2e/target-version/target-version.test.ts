import { Writable } from 'node:stream';
import semver from 'semver';
import { afterEach, expect, test } from 'vitest';
import { cli } from '../../../cli';
import codemods from '../../../codemods/lib';
import { getCliPackageVersion } from '../../../utils/pkg';
import { CliE2ETestEnv } from '../e2e-test-utils';

const env = new CliE2ETestEnv(import.meta.url);

afterEach(() => env.teardown());

const codemodVersions = codemods.versions.map(({ version }) => version);
const newestCodemodVersion = codemodVersions[codemodVersions.length - 1];
const afterNewestCodemodVersion = `${semver.major(newestCodemodVersion) + 1}.0.0`;

function codemodListMessage(versions: string[]): string {
  const noun = versions.length === 1 ? 'codemod' : 'codemods';
  return [`Running ${versions.length} ${noun}:`, ...versions.map((v) => ` - ${v}`)].join('\n');
}

function captureStream(): { stream: Writable; text: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  });
  return { stream, text: () => chunks.join('') };
}

async function runMigrate(
  args: string[],
  runNpmView = env.cliOptions.runNpmView,
  charts: string | null = 'community',
): Promise<{ stdout: string; stderr: string; error: any }> {
  const stdout = captureStream();
  const stderr = captureStream();
  const chartsArgs = charts ? [`--charts=${charts}`] : [];
  let error: any;
  try {
    await cli(['migrate', ...chartsArgs, '--num-threads=0', '--allow-untracked', ...args], {
      ...env.cliOptions,
      env: { ...env.cliOptions.env, NO_COLOR: '1' },
      stdio: { ...env.cliOptions.stdio, stdout: stdout.stream, stderr: stderr.stream },
      runNpmView,
    });
  } catch (e) {
    error = e;
  }
  return { stdout: stdout.text(), stderr: stderr.text(), error };
}

function npmError(stderr: string): Error {
  return Object.assign(new Error('npm failed'), { stderr });
}

test(
  'omitted --to runs all codemods newer than --from',
  async () => {
    await env.init();
    const { stderr, error } = await runMigrate(['--from=34.0.0']);
    expect(error).toBeUndefined();
    expect(stderr).toContain('Migrating from version 34.0.0 to latest...');
    expect(stderr).toContain(
      codemodListMessage(codemodVersions.filter((v) => semver.gt(v, '34.0.0'))),
    );
  },
  env.TIMEOUT,
);

test(
  'omitted --to with --from at the newest codemod version succeeds without changing files',
  async () => {
    await env.init();
    const before = await env.loadTempSrc('file.js');
    const { stderr, error } = await runMigrate([`--from=${newestCodemodVersion}`]);
    expect(error).toBeUndefined();
    expect(stderr).toContain(
      `No codemods needed to migrate from version ${newestCodemodVersion} to latest`,
    );
    expect(await env.loadTempSrc('file.js')).toEqual(before);
  },
  env.TIMEOUT,
);

test(
  'explicit --to accepts a version with no codemods',
  async () => {
    await env.init();
    const { stderr, error } = await runMigrate(['--from=30', `--to=${afterNewestCodemodVersion}`]);
    expect(error).toBeUndefined();
    expect(stderr).toContain(`to version ${afterNewestCodemodVersion}`);
    expect(await env.loadExpectedSrc('file.js')).toEqual(await env.loadTempSrc('file.js'));
  },
  env.TIMEOUT,
);

test(
  'explicit --to between codemod versions runs codemods up to that version',
  async () => {
    await env.init();
    const { stderr, error } = await runMigrate(['--from=31.3', '--to=32.1']);
    expect(error).toBeUndefined();
    expect(stderr).toContain(codemodListMessage(['32.0.0']));
  },
  env.TIMEOUT,
);

test(
  'a version range with no codemods succeeds without changing files',
  async () => {
    await env.init();
    const before = await env.loadTempSrc('file.js');
    const { stderr, error } = await runMigrate([
      `--from=${newestCodemodVersion}`,
      `--to=${afterNewestCodemodVersion}`,
    ]);
    expect(error).toBeUndefined();
    expect(stderr).toContain(
      `No codemods needed to migrate from version ${newestCodemodVersion} to version ${afterNewestCodemodVersion}`,
    );
    expect(await env.loadTempSrc('file.js')).toEqual(before);
  },
  env.TIMEOUT,
);

test.each(['banana', 'latest'])(
  'invalid --to=%s is rejected',
  async (to) => {
    await env.init();
    const { error } = await runMigrate(['--from=34', `--to=${to}`]);
    expect(error?.message).toContain('Invalid --to migration target version');
    expect(error?.info).toContain('omit --to to run all available codemods');
  },
  env.TIMEOUT,
);

test(
  'explicit --to equal to --from is rejected as before',
  async () => {
    await env.init();
    const { error } = await runMigrate(['--from=37', '--to=37']);
    expect(error?.message).toContain('Invalid --from migration starting version');
  },
  env.TIMEOUT,
);

test(
  'version lookups for the CLI, --from and --to all run in parallel',
  async () => {
    await env.init();
    const commands: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const { error } = await runMigrate(['--from=34', '--to=36'], async (command) => {
      commands.push(command);
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight--;
      return getCliPackageVersion();
    });
    expect(error).toBeUndefined();
    expect(commands.sort()).toEqual([
      'npm view @ag-grid-devtools/cli@latest version',
      'npm view ag-grid-community@34.0.0 version',
      'npm view ag-grid-community@36.0.0 version',
    ]);
    expect(maxInFlight).toBe(3);
  },
  env.TIMEOUT,
);

test(
  'a version that does not exist on npm is rejected',
  async () => {
    await env.init();
    const { error } = await runMigrate(['--from=34', '--to=36.20'], async (command) => {
      if (command.includes('ag-grid-community@36.20.0')) {
        throw npmError('npm error code E404\nnpm error 404 No match found for version 36.20.0');
      }
      return getCliPackageVersion();
    });
    expect(error?.message).toBe('Version ag-grid-community@36.20.0 does not exist');
    expect(error?.info).toContain('--skip-version-check');
  },
  env.TIMEOUT,
);

test(
  'a failure to contact npm is reported with the command and npm output',
  async () => {
    await env.init();
    const { error } = await runMigrate(['--from=34'], async () => {
      throw npmError('npm error code ETIMEDOUT');
    });
    expect(error?.message).toBe('Could not contact npm to check versions');
    expect(error?.info).toContain('npm view');
    expect(error?.info).toContain('npm error code ETIMEDOUT');
    expect(error?.info).toContain('--skip-version-check');
  },
  env.TIMEOUT,
);

test(
  'an out of date CLI is rejected',
  async () => {
    await env.init();
    const { error } = await runMigrate(['--from=34'], async (command) =>
      command.includes('@ag-grid-devtools/cli@latest') ? '999.0.0' : '34.0.0',
    );
    expect(error?.message).toContain('is out of date');
    expect(error?.info).toContain('999.0.0');
    expect(error?.info).toContain('--skip-version-check');
  },
  env.TIMEOUT,
);

test(
  '--skip-version-check skips all version lookups',
  async () => {
    await env.init();
    const { error } = await runMigrate(['--from=34', '--skip-version-check'], async () => {
      throw new Error('npm view must not be called');
    });
    expect(error).toBeUndefined();
  },
  env.TIMEOUT,
);

test(
  'migrating across a codemod that needs --charts fails before changing files if it is missing',
  async () => {
    await env.init();
    const before = await env.loadTempSrc('file.js');
    const { stderr, error } = await runMigrate(['--from=32'], undefined, null);
    expect(error?.message).toBe('Missing --charts argument');
    expect(stderr).not.toContain('Running');
    expect(error?.info).toContain('33.0.0');
    expect(error?.info).toMatch(/--charts=none +I don't use chart features/);
    expect(error?.info).toMatch(/--charts=community +I use chart features, without/);
    expect(error?.info).toMatch(/--charts=enterprise +I use chart features, with an/);
    expect(await env.loadTempSrc('file.js')).toEqual(before);
  },
  env.TIMEOUT,
);

test(
  '--charts is not required when no codemod in the range needs it',
  async () => {
    await env.init();
    const { error } = await runMigrate(['--from=34'], undefined, null);
    expect(error).toBeUndefined();
  },
  env.TIMEOUT,
);

test(
  'invalid --charts value is rejected',
  async () => {
    await env.init();
    const { error } = await runMigrate(['--from=32'], undefined, 'yes');
    expect(error?.message).toBe('Invalid value for --charts: yes');
    expect(error?.info).toMatch(/--charts=none +I don't use chart features/);
  },
  env.TIMEOUT,
);

test(
  '--list-changed-files implies --dry-run and outputs only the paths of changed files',
  async () => {
    await env.init();
    const before = await env.loadTempSrc('file.js');
    const { stdout, stderr, error } = await runMigrate([
      '--from=30.0.0',
      '--list-changed-files',
      'file.js',
      '.',
    ]);
    expect(error).toBeUndefined();
    expect(stdout).toBe('file.js\n');
    expect(stderr).toBe('');
    expect(await env.loadTempSrc('file.js')).toBe(before);
  },
  env.TIMEOUT,
);

test(
  '--list-changed-files outputs nothing when no files would change',
  async () => {
    await env.init();
    const { stdout, stderr, error } = await runMigrate([
      `--from=${newestCodemodVersion}`,
      '--list-changed-files',
    ]);
    expect(error).toBeUndefined();
    expect(stdout).toBe('');
    expect(stderr).toBe('');
  },
  env.TIMEOUT,
);

test(
  '--dry-run defaults --charts to enterprise',
  async () => {
    await env.init();
    const { error } = await runMigrate(['--from=32.0.0', '--dry-run'], undefined, null);
    expect(error).toBeUndefined();
    expect(process.env.AG_USING_CHARTS).toBe('enterprise');
  },
  env.TIMEOUT,
);
