import {
  UserConfig,
  type Codemod,
  type CodemodTask,
  type CodemodTaskInput,
  type CodemodTaskResult,
  type TaskRunnerEnvironment,
} from '../types';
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
    if (userConfigPath.endsWith('.cts') && isModuleSyntaxError(error)) {
      throw new Error(
        `A .cts file is a CommonJS module, so it cannot use import or export statements. ` +
          `Rename it to .mts to keep them, or use require() and module.exports.`,
        { cause: error },
      );
    }
    throw error;
  }
}

/** Node runs TypeScript files with their types removed, so ES module syntax in a .cts file fails */
function isModuleSyntaxError(error: unknown): boolean {
  return (
    error instanceof SyntaxError &&
    (error.message.includes('Cannot use import statement outside a module') ||
      error.message.includes("Unexpected token 'export'"))
  );
}
