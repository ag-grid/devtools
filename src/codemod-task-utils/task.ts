import {
  UserConfig,
  type Codemod,
  type CodemodTask,
  type CodemodTaskInput,
  type CodemodTaskResult,
  type TaskRunnerEnvironment,
} from '../types';
import { extname } from 'node:path';
import { dynamicRequire } from '../utils';

export function createCodemodTask(
  codemod: Codemod,
  userConfig: UserConfig | undefined,
): CodemodTask {
  return {
    run(input: CodemodTaskInput, runner: TaskRunnerEnvironment): Promise<CodemodTaskResult> {
      const { fs } = runner;
      const { readFile, writeFile } = fs;
      const { inputFilePath, dryRun } = input;
      return readFile(inputFilePath, 'utf-8')
        .catch((error) =>
          Promise.reject(
            isFsErrorCode('ENOENT', error) ? new Error(`File not found: ${inputFilePath}`) : error,
          ),
        )
        .then((source) => {
          const {
            source: updated,
            errors,
            warnings,
          } = codemod({ path: inputFilePath, source }, { fs, userConfig });
          const isUnchanged = updated === source;
          const result = { source, updated: isUnchanged ? null : updated };
          if (dryRun || !updated || isUnchanged) return { result, errors, warnings };
          return writeFile(inputFilePath, updated).then(() => ({ result, errors, warnings }));
        });
    },
  };
}

function isFsErrorCode<T extends string>(error: unknown, code: T): error is Error & { code: T } {
  return error instanceof Error && (error as Error & { code?: string }).code === code;
}

export function loadUserConfig(userConfigPath: string | undefined): UserConfig | undefined {
  if (!userConfigPath) return undefined;
  try {
    return dynamicRequire.requireDefault(userConfigPath, import.meta);
  } catch (error) {
    const hint = configErrorHint(userConfigPath, error);
    if (hint) throw new Error(hint, { cause: error });
    throw error;
  }
}

const MODULE_FORMS =
  'Use import and export default in a .mjs or .mts file, or require() and module.exports in a .cjs or .cts file.';

/** Explains the config file mistakes that Node reports with a generic error */
function configErrorHint(userConfigPath: string, error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  if (isCliImportError(error)) {
    return (
      `A config file can only import types from @ag-grid-devtools/cli, as in ` +
      `import type { UserConfig } from '@ag-grid-devtools/cli/user-config'. ` +
      `Export a plain object.`
    );
  }
  // Node runs TypeScript files with only their types removed, so the module syntax must match the extension
  if (
    /\.c[jt]s$/.test(userConfigPath) &&
    error instanceof SyntaxError &&
    (error.message.includes('Cannot use import statement outside a module') ||
      error.message.includes("Unexpected token 'export'"))
  ) {
    return `A ${extname(userConfigPath)} file is a CommonJS module, so it can't use import or export statements. ${MODULE_FORMS}`;
  }
  if (
    /\.m[jt]s$/.test(userConfigPath) &&
    error instanceof ReferenceError &&
    /\b(module|exports|require) is not defined/.test(error.message)
  ) {
    return `A ${extname(userConfigPath)} file is an ES module, so it can't use require() or module.exports. ${MODULE_FORMS}`;
  }
  return null;
}

/**
 * Whether the error is from importing @ag-grid-devtools/cli. The package has no values for a config
 * file to import: in a project that installs it, the import fails as not exported, and run with npx,
 * which installs it outside the project, as not found. Only the first line of the message is checked,
 * because the require stack that follows can list the CLI's own files for any missing module.
 */
function isCliImportError(error: Error): boolean {
  const code = (error as Error & { code?: string }).code;
  const firstLine = error.message.split('\n', 1)[0];
  switch (code) {
    case 'ERR_MODULE_NOT_FOUND':
    case 'MODULE_NOT_FOUND':
      return /^Cannot find (package|module) '@ag-grid-devtools\/cli(\/[^']*)?'/.test(firstLine);
    case 'ERR_PACKAGE_PATH_NOT_EXPORTED':
      return /[\\/]node_modules[\\/]@ag-grid-devtools[\\/]cli[\\/]package\.json\b/.test(firstLine);
    default:
      return false;
  }
}
