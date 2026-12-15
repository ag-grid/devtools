import { expect, test } from 'vitest';

import * as lib from './index';

test('module exports', () => {
  expect({ ...lib }).toEqual({
    configureWorkerTask: lib.configureWorkerTask,
    createFsHelpers: lib.createFsHelpers,
    initTaskWorker: lib.initTaskWorker,
    serializeWorkerError: lib.serializeWorkerError,
  });
});
