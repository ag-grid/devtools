import { defineUserConfig } from '../../../../user-config.ts';

export default defineUserConfig({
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
});
