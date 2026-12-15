import { composeCodemods, createCodemodTask, loadUserConfig } from '../codemod-task-utils';
import {
  Codemod,
  CodemodTaskInput,
  CodemodTaskWorkerResult,
  TaskRunnerEnvironment,
  type VersionManifest,
} from '../types';
import codemods from '../codemods/lib';

import { nonNull } from '../utils';
import { createFsHelpers } from '../worker-utils';
import { createTwoFilesPatch } from 'diff';
import { cpus } from 'node:os';
import { Writable } from 'node:stream';
import { dirname, join, resolve as pathResolve } from 'node:path';
import semver from 'semver';

import { dynamicRequire } from '../utils';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type CliEnv, type CliOptions } from '../types/cli';
import { type WritableStream } from '../types/io';
import { CliArgsError, CliError } from '../utils/cli';
import { findGitRoot, findSourceFiles } from '../utils/fs';
import { findInGitRepository, getUncommittedGitFiles } from '../utils/git';
import { execCommand } from '../utils/exec';
import { getCliCommand, getCliPackageName, getCliPackageVersion } from '../utils/pkg';
import { green, indentErrorMessage, log, red } from '../utils/stdio';
import { Worker, WorkerTaskQueue, type WorkerOptions } from '../utils/worker';

const { versions } = codemods;

const SOURCE_FILE_EXTENSIONS = ['.cjs', '.js', '.mjs', '.jsx', '.ts', '.tsx', '.vue'];

const thisFolder = pathResolve(
  (typeof __dirname !== 'undefined' ? __dirname : '.') ||
    (import.meta.url && dirname(fileURLToPath(import.meta.url))) ||
    './',
);
const CODEMODS_FOLDER = dirname(
  dynamicRequire.tryResolveOneOf(
    [pathResolve(thisFolder, 'codemods/lib'), pathResolve(thisFolder, '../codemods/lib')],
    import.meta,
  ),
);
const WORKER_PATH = `${CODEMODS_FOLDER}/worker`;

export interface MigrateCommandArgs {
  /**
   * Semver version to migrate from
   */
  from: VersionManifest['version'] | null;
  /**
   * Semver version to migrate to (null to run all codemods newer than the starting version)
   */
  to: VersionManifest['version'] | null;
  /**
   * Allow operating on files outside a git repository
   */
  allowUntracked: boolean;
  /**
   * Allow operating on repositories with uncommitted changes in the working tree
   */
  allowDirty: boolean;
  /**
   * Number of worker threads to spawn (defaults to the number of system cores)
   */
  numThreads: number | undefined;
  /**
   * Show a diff output of the changes that would be made
   */
  dryRun: boolean;
  /**
   * Output nothing except the paths of files that would be changed
   */
  listChangedFiles: boolean;
  /**
   * Show additional log output
   */
  verbose: boolean;
  /**
   * Show usage instructions
   */
  help: boolean;
  /**
   * List of input files to operate on (defaults to all source files in the current working directory)
   */
  input: Array<string>;
  /**
   * The path of the user config to load
   */
  userConfigPath?: string;
  /**
   * Skip checking with npm that this CLI is up to date and that the --from and --to versions exist
   */
  skipVersionCheck: boolean;
  /**
   * Which AG Charts package the project uses, if any (needed by codemods with requiresChartsArgument)
   */
  charts: ChartsArgument | null;
}

type ChartsArgument = 'none' | 'community' | 'enterprise';

const CHARTS_ARGUMENT_DESCRIPTIONS: Record<ChartsArgument, string> = {
  none: "I don't use chart features (Sparklines or Integrated Charts)",
  community: 'I use chart features, without an AG Charts Enterprise licence',
  enterprise: 'I use chart features, with an AG Charts Enterprise licence',
};

const CHARTS_ARGUMENT_VALUES = Object.keys(CHARTS_ARGUMENT_DESCRIPTIONS) as ChartsArgument[];

/** One entry per --charts value, e.g. "  --charts=none        I don't use ..." */
function chartsArgumentOptions(indent: string): string {
  const descriptionIndent = `\n${indent}${' '.repeat(21)}`;
  return CHARTS_ARGUMENT_VALUES.map(
    (value) =>
      `${indent}${`--charts=${value}`.padEnd(21)}${CHARTS_ARGUMENT_DESCRIPTIONS[value].replaceAll('\n', descriptionIndent)}`,
  ).join('\n');
}

function chartsArgumentVersions(): string {
  return versions
    .filter(({ requiresChartsArgument }) => requiresChartsArgument)
    .map(({ version }) => version)
    .join(', ');
}

function usage(env: CliEnv): string {
  return `Usage: ${getCliCommand()} migrate [options] [<file>...]

Upgrade project source files to ensure compatibility with a specific AG Grid version
See https://ag-grid.com/javascript-data-grid/codemods for more information

Options:
  Required arguments:
    --from=<version>          AG Grid semver version to migrate from

  Optional arguments:
    --to=<version>            AG Grid semver version to migrate to (defaults to running all available codemods)
    --charts=<none|community|enterprise>
                              Required if migrating across version ${chartsArgumentVersions()}:
${chartsArgumentOptions(' '.repeat(32))}
    --skip-version-check      Skip checking with npm that this tool is the latest version and that the
                              --from and --to versions exist (use if npm cannot be contacted)
    --allow-untracked, -u     Allow operating on files outside a git repository
    --allow-dirty, -d         Allow operating on repositories with uncommitted changes in the working tree
    --num-threads             Number of worker threads to spawn (defaults to the number of system cores)
    --dry-run                 Show a diff output of the changes that would be made
                              (implies --allow-dirty, and --charts=enterprise unless --charts is given)
    --list-changed-files      Output nothing except the paths of files that would be changed, one per line
                              (empty output means no changes are needed; implies --dry-run)
    --config=<file>           Loads a configuration file to customize the codemod behavior: a .mjs or .mts
                              file using export default, or a .cjs or .cts file using module.exports.
                              It can import types from @ag-grid-devtools/cli/user-config, but no values.
                              See https://ag-grid.com/javascript-data-grid/codemods/#configuration-file

  Additional arguments:
    [<file>...<dir>...]       List of input files and directories to operate on.
                              Defaults to all source files in the current working directory excluding patterns in .gitignore

  Other options:
    --verbose, -v             Show additional log output
    --help, -h                Show usage instructions
`;
}

export function parseArgs(args: string[], env: CliEnv): MigrateCommandArgs {
  const options: MigrateCommandArgs = {
    from: null,
    to: null,
    allowUntracked: false,
    allowDirty: false,
    numThreads: undefined,
    dryRun: false,
    listChangedFiles: false,
    verbose: false,
    help: false,
    input: [],
    userConfigPath: undefined,
    skipVersionCheck: false,
    charts: null,
  };
  let arg;
  while ((arg = args.shift())) {
    if (arg.includes('=')) {
      const [firstArg] = arg.split('=', 1);
      args.unshift(arg.slice(firstArg.length + '='.length));
      arg = firstArg;
    }
    switch (arg) {
      case '--allow-untracked':
      case '-u':
        options.allowUntracked = true;
        break;
      case '--no-allow-untracked':
        options.allowUntracked = false;
        break;

      case '--allow-dirty':
      case '-d':
        options.allowDirty = true;
        break;
      case '--no-allow-dirty':
        options.allowDirty = false;
        break;

      case '--dry-run':
        options.dryRun = true;
        break;
      case '--no-dry-run':
        options.dryRun = false;
        break;

      case '--list-changed-files':
        options.listChangedFiles = true;
        break;

      case '--skip-version-check':
        options.skipVersionCheck = true;
        break;

      case '--verbose':
        options.verbose = true;
        break;
      case '--no-verbose':
        options.verbose = false;
        break;

      case '--from': {
        let value = args.shift();
        if (!value || value.startsWith('-')) {
          throw new CliArgsError(`Missing value for ${arg}`, usage(env));
        }
        value = semverCoerce(value);
        if (!semver.valid(value)) {
          throw new CliArgsError(
            `Invalid ${arg} migration starting version`,
            'Must be a valid semver version',
          );
        }
        options.from = value;
        break;
      }
      case '--to': {
        let value = args.shift();
        if (!value || value.startsWith('-')) {
          throw new CliArgsError(`Missing value for ${arg}`, usage(env));
        }
        value = semverCoerce(value);
        if (!semver.valid(value)) {
          throw new CliArgsError(
            `Invalid ${arg} migration target version`,
            'Must be a valid semver version (omit --to to run all available codemods)',
          );
        }
        options.to = value;
        break;
      }

      case '--num-threads': {
        const value = args.shift();
        if (!value || value.startsWith('-')) {
          throw new CliArgsError(`Missing value for ${arg}`, usage(env));
        }
        const numThreads = Number(value);
        if (isNaN(numThreads) || numThreads < 0) {
          throw new CliArgsError(`Invalid value for ${arg}: ${value}`, usage(env));
        }
        options.numThreads = numThreads;
        break;
      }
      case '--config': {
        let value = args.shift()?.trim();
        if (!value) {
          throw new CliArgsError(`Missing value for ${arg}`, usage(env));
        }
        if (value.startsWith('require:')) {
          value = value.slice('require:'.length);
          if (!value) {
            throw new CliArgsError(`Missing value for ${arg}`, usage(env));
          }
          options.userConfigPath = value;
        } else {
          options.userConfigPath = pathResolve(env.cwd ?? process.cwd(), value);
        }
        break;
      }
      case '--charts': {
        const value = args.shift();
        if (!CHARTS_ARGUMENT_VALUES.includes(value as ChartsArgument)) {
          throw new CliArgsError(
            `Invalid value for ${arg}: ${value}`,
            `Must be one of:\n\n${chartsArgumentOptions('  ')}`,
          );
        }
        options.charts = value as ChartsArgument;
        break;
      }

      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        if (arg.startsWith('-')) {
          throw new CliArgsError(`Unexpected argument: ${arg}`, usage(env));
        }
        options.input.push(arg);
        break;
    }
  }

  if (options.help) return options;
  if (options.listChangedFiles) {
    options.dryRun = true;
  }
  if (options.dryRun) {
    // A dry run changes no files, so uncommitted changes don't matter, and enterprise is the
    // --charts value that makes the most changes
    options.allowDirty = true;
    options.charts ??= 'enterprise';
  }
  if (!options.from) {
    throw new CliArgsError(`Missing --from migration starting version`, usage(env));
  }
  if (options.to && semver.gte(options.from, options.to)) {
    throw new CliArgsError(
      `Invalid --from migration starting version: ${green(options.from, env)}`,
      `Migration starting version must be less than target version (${green(options.to, env)})`,
    );
  }
  return options;
}

export async function cli(args: MigrateCommandArgs, options: CliOptions): Promise<void> {
  const { env, stdio } = options;
  const { stdout } = stdio;
  if (args.help) {
    return printUsage(stdout, env);
  }
  await migrate(args, options);
}

function printUsage(output: WritableStream, env: CliEnv): Promise<void> {
  return log(output, usage(env));
}

function semverCoerce(version: string): string {
  return semver.coerce(version)?.version ?? version;
}

const SKIP_VERSION_CHECK_HINT = 'To skip this check, run with --skip-version-check';

/**
 * Check with npm that this CLI is the latest version, and that the --from and --to AG Grid versions
 * exist. All lookups run in parallel.
 */
async function checkVersions(
  from: string,
  to: string | null,
  cwd: string,
  options: CliOptions,
): Promise<void> {
  const runNpmView =
    options.runNpmView ??
    (async (command: string) => {
      // `shell: true` lets Windows resolve `npm` to `npm.cmd`
      return (await execCommand(command, [], { cwd, shell: true, timeout: 10_000 })).stdout;
    });
  const npmView = (spec: string): Promise<string> => {
    const command = `npm view ${spec} version`;
    return runNpmView(command).then(
      (stdout) => stdout.trim(),
      (error) => {
        const output = String(error?.stderr || error?.message || error).trim();
        if (output.includes('E404')) {
          throw new CliError(`Version ${spec} does not exist`, SKIP_VERSION_CHECK_HINT);
        }
        throw new CliError(
          'Could not contact npm to check versions',
          `We tried running: ${command}\n\n${output}\n\n${SKIP_VERSION_CHECK_HINT}`,
        );
      },
    );
  };
  const [latestCliVersion] = await Promise.all([
    npmView(`${getCliPackageName()}@latest`),
    npmView(`ag-grid-community@${from}`),
    to ? npmView(`ag-grid-community@${to}`) : null,
  ]);
  if (semver.lt(getCliPackageVersion(), latestCliVersion)) {
    throw new CliError(
      `This version of ${getCliPackageName()} (${getCliPackageVersion()}) is out of date`,
      `Run the latest version (${latestCliVersion}) with: ${getCliCommand()} migrate ...\n\n${SKIP_VERSION_CHECK_HINT}`,
    );
  }
}

async function migrate(
  args: Omit<MigrateCommandArgs, 'help'>,
  options: CliOptions,
): Promise<Array<string>> {
  const {
    from,
    to,
    allowUntracked,
    allowDirty,
    numThreads,
    dryRun,
    listChangedFiles,
    verbose,
    userConfigPath,
    input,
    skipVersionCheck,
    charts,
  } = args;
  const { env, stdio } = options;
  let { cwd } = options;
  const { stdout } = stdio;
  // --list-changed-files discards all log output, leaving only the file names written to stdout
  const stderr = listChangedFiles
    ? new Writable({ write: (_chunk, _encoding, done) => done() })
    : stdio.stderr;

  cwd = resolve(cwd);

  if (!skipVersionCheck && from) {
    await checkVersions(from, to, cwd, options);
  }

  const gitRoot = await findGitRoot(cwd);

  if (!allowUntracked && !gitRoot) {
    throw new CliError(
      'No git repository found',
      'To run this command outside a git repository, use the --allow-untracked option',
    );
  }

  if (from && semver.lt(from, '30.0.0')) {
    await log(
      stderr,
      `\nCodemods are only supported from v30. You have specified from version ${red(from, env)}.\nThe codemods will still run but we recommend that you manually check the migration guide for any breaking changes up until v30.\n`,
    );
  }

  const gitSourceFilePaths = gitRoot
    ? (await getGitSourceFiles(gitRoot)).map((path) => resolve(gitRoot, path))
    : null;

  const skipFiles = new Set<string>();
  if (userConfigPath) {
    skipFiles.add(userConfigPath);
  }

  const inputFilePaths = await findSourceFiles(
    cwd,
    input.length > 0 ? input : [cwd],
    SOURCE_FILE_EXTENSIONS,
    skipFiles,
    gitRoot,
  );

  if (!allowUntracked) {
    const trackedFilePaths = gitSourceFilePaths ? new Set(gitSourceFilePaths) : null;
    const untrackedInputFiles = trackedFilePaths
      ? inputFilePaths.filter((path) => !trackedFilePaths.has(path))
      : inputFilePaths;

    if (untrackedInputFiles.length > 0)
      throw new CliError(
        'Untracked input files',
        [
          'The following files are not tracked within the current git repository:',
          untrackedInputFiles.map((path) => ` ${relative(cwd, path)}`).join('\n'),
          'To operate on untracked files, use the --allow-untracked option',
        ].join('\n\n'),
      );
  }

  if (gitRoot && !allowDirty) {
    const inputFileSet = new Set(inputFilePaths);
    const uncommittedInputFiles = (await getUncommittedGitFiles(gitRoot))
      .map((path) => resolve(gitRoot, path))
      .filter((path) => inputFileSet.has(path));
    if (uncommittedInputFiles.length > 0) {
      throw new CliError(
        'Uncommitted changes',
        [
          'The following files within the current git repository have uncommitted changes:',
          uncommittedInputFiles.map((path) => ` ${relative(cwd, path)}`).join('\n'),
          'To operate on repositories containing uncommitted changes, use the --allow-dirty option',
        ].join('\n\n'),
      );
    }
  }

  // No --to means no upper bound: run every codemod newer than the starting version
  const toSemver = to ? semver.parse(to) : null;

  const fromSemver = from ? semver.parse(from) : null;
  if (!fromSemver) {
    throw new CliError(`Invalid starting semver version: ${green(from || 'null', env)}`);
  }

  const codemodVersions = versions.filter(({ version }) => {
    const versionSemver = semver.parse(version);
    if (!versionSemver) return false;
    return (
      versionSemver.compare(fromSemver) > 0 && (!toSemver || versionSemver.compare(toSemver) <= 0)
    );
  });

  const toLabel = to ? `version ${green(to, env)}` : 'latest';
  await log(stderr, `Migrating from version ${green(from || 'null', env)} to ${toLabel}...`);

  if (codemodVersions.length === 0) {
    // No codemods in the range means no changes are required between these versions
    await log(
      stderr,
      `No codemods needed to migrate from version ${green(from || 'null', env)} to ${toLabel}`,
    );
    return [];
  }

  const chartsCodemod = codemodVersions.find((codemod) => codemod.requiresChartsArgument);
  if (chartsCodemod) {
    if (!charts) {
      throw new CliArgsError(
        'Missing --charts argument',
        `The codemod for version ${chartsCodemod.version} needs to know whether you use AG Charts. Pass one of:\n\n${chartsArgumentOptions('  ')}`,
      );
    }
    // Read by the codemods, both in this process and in worker threads (which inherit process.env)
    process.env.AG_USING_CHARTS = charts;
  }

  const codemodPaths = codemodVersions.map(({ codemodPath }) =>
    join(CODEMODS_FOLDER, codemodPath, 'codemod'),
  );

  // Load the config file here first, so that a broken config fails with its own error rather than
  // as a failure to process each file in the worker threads
  try {
    loadUserConfig(userConfigPath);
  } catch (error) {
    throw new CliError(
      `Could not load the config file ${userConfigPath}: ${error instanceof Error ? error.message : error}`,
      'See https://ag-grid.com/javascript-data-grid/codemods/#configuration-file',
    );
  }

  log(
    stderr,
    [
      `Running ${codemodVersions.length} ${codemodVersions.length === 1 ? 'codemod' : 'codemods'}:`,
      ...codemodVersions.map(({ version }) => ` - ${green(version, env)}`),
    ].join('\n'),
  );

  // Declare task logging functions
  const onQueue = verbose
    ? (inputFilePath: string): void => {
        log(stderr, `Queueing ${relative(cwd, inputFilePath)}`);
      }
    : undefined;
  const onStart = (inputFilePath: string): void => {
    log(stderr, `Processing ${relative(cwd, inputFilePath)}`);
  };
  const onComplete = verbose
    ? (inputFilePath: string, stats: { runningTime: number }): void => {
        log(stderr, `Processed ${relative(cwd, inputFilePath)} in ${stats.runningTime}ms`);
      }
    : undefined;

  const startTime = Date.now();

  // Process the tasks either in-process or via a worker pool
  const isSingleThreaded = numThreads === 0;

  const results = await (isSingleThreaded
    ? (() => {
        if (verbose) {
          log(stderr, 'Running in single-threaded mode');
        }
        // Load the codemod and wrap it in a task helper
        const codemod = composeCodemods(
          codemodPaths.map((codemodPath) =>
            dynamicRequire.requireDefault<Codemod>(codemodPath, import.meta),
          ),
        );
        return executeCodemodSingleThreaded(codemod, inputFilePaths, {
          dryRun,
          userConfigPath,
          onStart,
          onComplete,
        });
      })()
    : (() => {
        const numWorkers = numThreads || cpus().length;
        if (verbose) {
          log(stderr, `Running in multi-threaded mode with ${numWorkers} workers`);
        }

        // Create a worker pool to run the codemods in parallel
        const scriptPath: string | URL = dynamicRequire.resolve(WORKER_PATH, import.meta);

        // This will be true if we are trying to run from the codemod repo source code using tsx or vitest
        const isTsSourceCodeWorker = scriptPath.endsWith('.ts');

        const config: WorkerOptions = {
          // Pass the list of codemod paths to the worker via workerData
          workerData: {
            codemodPaths: isTsSourceCodeWorker
              ? codemodPaths.map((codemodPath) => dynamicRequire.resolve(codemodPath, import.meta))
              : codemodPaths,
            userConfigPath,
          },
          env: process.env,
          argv: [scriptPath],
          eval: isTsSourceCodeWorker,
        };

        const workerCodeOrPath = isTsSourceCodeWorker
          ? `try { require("tsx/cjs"); } catch (_) {} require(${JSON.stringify(scriptPath)});`
          : scriptPath;

        const workers = Array.from(
          { length: numWorkers },
          () => new Worker(workerCodeOrPath, config),
        );
        const workerPool = new WorkerTaskQueue<CodemodTaskInput, CodemodTaskWorkerResult>(workers);
        return executeCodemodMultiThreaded(workerPool, inputFilePaths, {
          dryRun,
          onQueue,
          onStart,
          onComplete,
        });
      })());

  const elapsedTime = Date.now() - startTime;

  const successResults = results
    .map((result) => (result.errors.length === 0 && result.warnings.length === 0 ? result : null))
    .filter(nonNull);
  const warningResults = results
    .map((result) => (result.warnings.length > 0 ? result : null))
    .filter(nonNull);
  const errorResults = results
    .map((result) => (result.errors.length > 0 ? result : null))
    .filter(nonNull);
  const changedResults = successResults.filter((result) => result.result.updated);
  const unchangedResults = successResults.filter((result) => !result.result.updated);

  if (listChangedFiles) {
    const changedPaths = new Set(changedResults.map(({ path }) => relative(cwd, path)));
    if (changedPaths.size > 0) {
      await log(stdout, [...changedPaths].join('\n'));
    }
  } else if (dryRun) {
    // If this is a dry run, generate a unified diff of the changes
    const fileDiffs = successResults
      .map((result) => {
        const {
          path,
          result: { source, updated },
        } = result;
        if (!source || !updated) return null;
        const relativePath = relative(cwd, path);
        const from = { path: `a/${relativePath}`, source };
        const to = { path: `b/${relativePath}`, source: updated };
        return getUnifiedDiff(from, to);
      })
      .filter(nonNull);
    if (fileDiffs.length > 0) {
      const combinedDiff = fileDiffs.join('\n\n');
      await log(stdout, combinedDiff);
    }
  }

  await log(
    stderr,
    `Migration completed in ${elapsedTime}ms (${[
      `${changedResults.length} modified`,
      `${unchangedResults.length} unmodified`,
      `${warningResults.length} warnings`,
      `${errorResults.length} failed`,
      `${results.length} total`,
    ].join(', ')})`,
  );

  if (warningResults.length > 0) {
    await log(stderr, '');
    throw new CliError(
      `Encountered warnings in ${warningResults.length} ${
        warningResults.length === 1 ? 'file' : 'files'
      }`,
      formatFileErrors(
        warningResults.map(({ path, warnings: errors }) => ({
          path: relative(cwd, path),
          errors,
        })),
      ),
    );
  }

  if (errorResults.length > 0) {
    await log(stderr, '');
    throw new CliError(
      `Failed to process ${errorResults.length} ${errorResults.length === 1 ? 'file' : 'files'}`,
      formatFileErrors(
        errorResults.map(({ path, errors }) => ({
          path: relative(cwd, path),
          errors,
        })),
      ),
    );
  }

  return successResults.map(({ path }) => path);
}

type CodemodExecutionResult = Array<{
  path: string;
  result: { source: string | null; updated: string | null };
  errors: Array<Error>;
  warnings: Array<Error>;
}>;

function executeCodemodMultiThreaded(
  workerPool: WorkerTaskQueue<CodemodTaskInput, CodemodTaskWorkerResult>,
  inputFilePaths: string[],
  options: {
    dryRun: boolean;
    onQueue?: (inputFilePath: string) => void;
    onStart?: (inputFilePath: string) => void;
    onComplete?: (inputFilePath: string, stats: { runningTime: number }) => void;
  },
): Promise<CodemodExecutionResult> {
  const { dryRun, onQueue, onStart, onComplete } = options;
  // Process the tasks by dispatching them to the worker pool
  return Promise.all(
    inputFilePaths.map((inputFilePath) => {
      return workerPool
        .run(
          { inputFilePath, dryRun },
          {
            onQueue: onQueue?.bind(null, inputFilePath),
            onStart: onStart?.bind(null, inputFilePath),
            onComplete: onComplete?.bind(null, inputFilePath),
          },
        )
        .then((workerResult) => {
          if (workerResult.success) return workerResult.value;
          throw workerResult.error;
        })
        .then(({ result, errors, warnings }) => ({
          path: inputFilePath,
          result,
          errors,
          warnings,
        }))
        .catch((error: Error) => ({
          path: inputFilePath,
          result: { source: null, updated: null },
          errors: [error],
          warnings: new Array<Error>(),
        }));
    }),
  ).then((results) => {
    // Terminate the worker pool threads so that the main process can exit cleanly
    workerPool.terminate();
    return results;
  });
}

function executeCodemodSingleThreaded(
  codemod: Codemod,
  inputFilePaths: string[],
  options: {
    userConfigPath: string | undefined;
    dryRun: boolean;
    onStart?: (inputFilePath: string) => void;
    onComplete?: (inputFilePath: string, stats: { runningTime: number }) => void;
  },
): Promise<CodemodExecutionResult> {
  const { dryRun, onStart, onComplete, userConfigPath } = options;
  const userConfig = loadUserConfig(userConfigPath);
  const runner: TaskRunnerEnvironment = {
    fs: createFsHelpers(),
    userConfig,
  };
  const task = createCodemodTask(codemod, userConfig);
  // Run the codemod for each input file
  return Promise.all(
    inputFilePaths.map((inputFilePath) => {
      const startTime = Date.now();
      onStart?.(inputFilePath);
      return task
        .run({ inputFilePath, dryRun }, runner)
        .then(({ result, errors, warnings }) => ({
          path: inputFilePath,
          result,
          errors,
          warnings,
        }))
        .catch((error: Error) => ({
          path: inputFilePath,
          result: { source: null, updated: null },
          errors: [error],
          warnings: new Array<Error>(),
        }))
        .then((result) => {
          const runningTime = Date.now() - startTime;
          onComplete?.(inputFilePath, { runningTime });
          return result;
        });
    }),
  );
}

function formatFileErrors(warningResults: Array<{ path: string; errors: Error[] }>): string {
  return warningResults
    .map(
      ({ path, errors }) =>
        `${path}:\n\n${errors
          .map((error) => indentErrorMessage(error.message, { indent: '  ' }))
          .join('\n\n')}\n`,
    )
    .join('\n');
}

function getGitSourceFiles(projectRoot: string): Promise<Array<string>> {
  return findInGitRepository(
    SOURCE_FILE_EXTENSIONS.map((extension) => `*${extension}`),
    {
      gitRepository: projectRoot,
    },
  );
}

function getUnifiedDiff(
  from: { path: string; source: string },
  to: { path: string; source: string },
): string {
  return createTwoFilesPatch(from.path, to.path, from.source, to.source, undefined, undefined, {
    context: 3,
  });
}
