import { builtinModules } from 'node:module';
import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import shebang from 'rollup-plugin-preserve-shebang';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';
import { viteStaticCopy } from 'vite-plugin-static-copy';

import pkg from './package.json' with { type: 'json' };

const CODEMODS_VERSIONS_PATH = 'src/codemods/versions';
const CODEMOD_FILENAME = 'codemod.ts';

// Each codemod version is built as its own entry point, loaded at runtime by the migrate command
const codemodEntries = Object.fromEntries(
  readdirSync(resolve(__dirname, CODEMODS_VERSIONS_PATH))
    .map((name) => ({ name, path: resolve(__dirname, CODEMODS_VERSIONS_PATH, name) }))
    .filter(({ path }) => statSync(path).isDirectory())
    .filter(({ path }) => statSync(resolve(path, CODEMOD_FILENAME)).isFile())
    .map(({ name, path }) => [`codemods/versions/${name}/codemod`, resolve(path, CODEMOD_FILENAME)]),
);

export default defineConfig({
  resolve: {
    alias: {
      prettier: 'prettier/index.mjs',
    },
  },
  build: {
    lib: {
      entry: {
        index: resolve(__dirname, 'index.ts'),
        'ag-grid-devtools-cli': resolve(__dirname, 'ag-grid-devtools-cli.ts'),
        'user-config': resolve(__dirname, 'user-config.ts'),
        'codemods/lib': resolve(__dirname, 'src/codemods/lib.ts'),
        'codemods/worker': resolve(__dirname, 'src/codemods/worker.ts'),
        ...codemodEntries,
      },
      name: pkg.name,
      formats: ['cjs'],
    },
    sourcemap: false,
    rollupOptions: {
      // Runtime dependencies are installed alongside the package, so they are not bundled
      external: [
        ...builtinModules,
        /^node:/,
        ...Object.keys(pkg.dependencies).map((name) => new RegExp(`^${name}(/|$)`)),
      ],
    },
  },
  plugins: [
    shebang(),
    dts({
      rollupTypes: true,
      exclude: [
        'src/codemods/**',
        'node_modules/**',
        '*.config.mts',
        '**/*.test.ts',
        'package.json',
        'index.ts',
      ],
    }),
    viteStaticCopy({
      targets: [
        { src: 'index.mjs', dest: '.' },
        { src: 'ag-grid-devtools-cli.mjs', dest: '.' },
      ],
    }),
  ],
});
