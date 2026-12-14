import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config.mts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
      coverage: {
        provider: 'v8',
        reporter: ['lcovonly', 'text'],
        include: ['src/**', '*.ts'],
        exclude: [...(configDefaults.coverage.exclude ?? []), '**/__fixtures__/**'],
      },
    },
  }),
);
