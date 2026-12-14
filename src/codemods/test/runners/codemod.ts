import {
  createMockFsHelpers,
  loadAstTransformExampleScenarios,
  memfs,
  type ExampleVitestHelpers,
} from '../../../test';
import { UserConfig, type Codemod } from '../../../types';

export function loadCodemodExampleScenarios(
  scenariosPath: string,
  options: {
    codemod: Codemod;
    vitest: ExampleVitestHelpers;
    userConfig?: UserConfig;
  },
): void {
  const { codemod, vitest, userConfig } = options;
  return loadAstTransformExampleScenarios(scenariosPath, {
    vitest,
    runner: (input) => {
      const { source, errors, warnings } = codemod(
        { path: input.path, source: input.source },
        { fs: createMockFsHelpers(memfs), userConfig },
      );
      return { source, errors, warnings };
    },
  });
}
