import { readdirSync } from 'node:fs';
import { expect, test } from 'vitest';

import versions from './manifest';

// The build makes a codemod entry point for each version folder, and migrate runs the versions in
// the manifest, so a folder missing from the manifest would be built but never run
test('the manifest lists every version folder, in version order', () => {
  const folders = readdirSync(import.meta.dirname, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const byVersion = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
  expect(versions.map(({ version }) => version)).toEqual([...folders].sort(byVersion));
  expect(versions.map(({ codemodPath }) => codemodPath)).toEqual(
    versions.map(({ version }) => `versions/${version}`),
  );
});
