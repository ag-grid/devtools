/**
 * Types for a `migrate --config` file. The package exports no values here: a config file run with
 * npx can't load the CLI package, so it imports these types only.
 *
 * @example
 *
 * ```ts
 * // my-migration-config.mts
 * import type { UserConfig } from '@ag-grid-devtools/cli/user-config';
 *
 * export default {
 *   matchGridImport: ({ importPath }) => importPath === '@my-org/my-grid',
 * } satisfies UserConfig;
 * ```
 */
export type {
  UserConfig,
  Framework,
  ImportType,
  MatchGridImportArgs,
  MatchGridImportNameArgs,
  AgGridExportName,
} from './src/types';
