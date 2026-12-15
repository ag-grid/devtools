// Bundled in place of the `eslint` package, which vue-eslint-parser requires only when running
// ESLint rules. The codemods only use its parser, so this is never reached.
export class SourceCode {
  constructor() {
    throw new Error('eslint is not bundled with @ag-grid-devtools/cli');
  }
}
