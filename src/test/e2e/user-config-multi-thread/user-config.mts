import type { UserConfig } from '../../../../user-config.ts';

export default {
  getCreateGridName() {
    return 'myCreateGrid';
  },

  matchGridImport({ importPath: importedModule }) {
    return importedModule === '@hello/world';
  },

  matchGridImportName({ importName, agGridExportName }) {
    if (agGridExportName === 'Grid') {
      return importName === 'MyGrid';
    }
    return agGridExportName === agGridExportName;
  },
} satisfies UserConfig;
