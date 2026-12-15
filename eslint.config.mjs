import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    'dist',
    'coverage',
    '**/__fixtures__',
    '**/_temp',
    // Generated from an old version of AG Grid, and kept as is
    'src/codemod-utils/eventKeys.ts',
    // Files that the end-to-end tests migrate, and their expected output
    'src/test/e2e/*/input-files',
    'src/test/e2e/*/expected',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Codemods work on ASTs from several parsers that are loosely typed
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-empty-object-type': [
        'error',
        { allowInterfaces: 'with-single-extends' },
      ],
      // `condition && doSomething()` is used as a statement
      '@typescript-eslint/no-unused-expressions': [
        'error',
        { allowShortCircuit: true, allowTernary: true },
      ],
      // Visitor and callback signatures often have parameters that are not used
      '@typescript-eslint/no-unused-vars': [
        'error',
        { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ['**/*.test.ts'],
    ...vitest.configs.recommended,
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/valid-title': ['error', { allowArguments: true }],
      // Skipped tests record cases that are known not to be supported yet
      'vitest/no-disabled-tests': 'off',
    },
  },
);
