import { expect, test } from 'vitest';

import * as lib from './index';

test('module exports', () => {
  expect({ ...lib }).toEqual({
    composeCodemods: lib.composeCodemods,
    createCodemodTask: lib.createCodemodTask,
    initCodemodTaskWorker: lib.initCodemodTaskWorker,
    loadUserConfig: lib.loadUserConfig,
  });
});
