import type { ReadableStream, WritableStream } from './io';

export interface CliOptions {
  cwd: string;
  env: CliEnv;
  stdio: CliStdio;
  /**
   * INTERNAL: Replace running `npm view` commands (used by tests to avoid network access).
   * Resolves with stdout, or rejects with an error whose `stderr` holds npm's error output.
   */
  runNpmView?: (command: string) => Promise<string>;
}

export interface CliEnv extends Record<string, string | undefined> {}

export interface CliStdio {
  stdin: ReadableStream;
  stdout: WritableStream;
  stderr: WritableStream;
}
