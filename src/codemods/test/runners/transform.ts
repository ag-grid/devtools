import {
  type AstCliContext,
  type AstTransform,
  type AstTransformWithOptions,
} from '../../../ast';
import { transformFileAst } from '../../../codemod-utils';
import {
  createMockFsHelpers,
  loadAstTransformExampleScenarios,
  memfs,
  type ExampleVitestHelpers,
} from '../../../test';
import { UserConfig } from '../../../types';

export function loadTransformScenarios(
  scenariosPath: string,
  options: {
    transforms: Array<AstTransform<AstCliContext> | AstTransformWithOptions<AstCliContext>>;
    vitest: ExampleVitestHelpers;
    test?: (filename: string) => boolean;
    userConfig?: UserConfig;
  },
): void {
  const { transforms, vitest, userConfig } = options;
  return loadAstTransformExampleScenarios(scenariosPath, {
    vitest,
    test: options.test,
    runner: (input) => {
      const { source, errors, warnings } = transformFileAst(input.source, transforms, {
        filename: input.path,
        fs: createMockFsHelpers(memfs),
        userConfig,
      });
      return { source, errors, warnings };
    },
  });
}
