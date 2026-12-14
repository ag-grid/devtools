import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config.mts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
      // Codemod versions without fixture scenarios have empty suites
      passWithNoTests: true,
      coverage: {
        provider: 'v8',
        reporter: ['lcovonly', 'text'],
        include: ['src/**', '*.ts'],
        exclude: [...(configDefaults.coverage.exclude ?? []), '**/__fixtures__/**'],
      },
    },
  }),
);
