# AGENTS.md

This repository is the `@ag-grid-devtools/cli` npm package: a command-line tool whose `migrate` command rewrites a project's source code for a newer version of AG Grid. It is a single npm package. The repository root is the published package.

## Commands

Use npm. Node 22.18 or later is required (`.nvmrc` has the version used for development).

| Command             | What it does                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| `npm ci`            | Install dependencies                                                                                |
| `npm run verify`    | Typecheck, lint, format check and tests. Must pass before a change is finished                      |
| `npm test`          | Run the tests (`npm run test:watch` to watch)                                                       |
| `npm run typecheck` | `tsc --noEmit`                                                                                      |
| `npm run lint`      | ESLint. Fails on any warning                                                                        |
| `npm run format`    | Format everything with Prettier (`format:check` to check only)                                      |
| `npm run build`     | Build `dist/` with Vite                                                                             |
| `npm run test:pack` | Pack the built package, install it into an empty project and run the CLI from it. Run after `build` |

Run a single test file with `npx vitest run <path>`.

## Layout

- `src/cli.ts`, `src/commands/`: the CLI and its commands.
- `src/codemods/versions/<X.Y.Z>/`: one codemod per AG Grid version that needs code changes. `versions/manifest.ts` lists them.
- `src/codemods/transforms/<name>/`: the source code transforms that version codemods apply.
- `src/codemods/plugins/`: generic transforms (Grid options, Grid API methods, jscodeshift adapter) that the transforms are built from.
- `src/ast/`, `src/codemod-utils/`: helpers for Babel, JSX, Angular and Vue templates.
- `src/codemod-task-utils/`, `src/worker-utils/`, `src/codemods/worker.ts`: running codemods over files on worker threads.
- `src/types/`, `src/utils/`: shared types and utilities.
- `src/test/`: test runners, and end-to-end tests of the CLI in `src/test/e2e/`.
- `index.ts`, `ag-grid-devtools-cli.ts`: the package entry points. Each has a `.mjs` wrapper for ES module importers.
- `user-config.ts`: the types for `--config` files, published as the types-only entry point `@ag-grid-devtools/cli/user-config`.
- `scripts/test-pack.mjs`: the packed-package check.

## Packaging

The published package has no dependencies: Vite bundles everything except Node built-ins into `dist/`. So every dependency, including those used at runtime, goes in `devDependencies`. Check the size and behaviour of the bundle with `npm run build && npm run test:pack` after adding or upgrading one.

Some dependencies are held back on purpose:

- Angular template parsers stay on 19: Angular 20 removed the template AST nodes that the Angular codemods use.
- TypeScript stays on 6: version 7 has no JavaScript compiler API, which the bundled Vue TypeScript parser and the type declaration build need.
- Vite stays on 7: Vite 8's bundler fails to split chunks between the codemod entry points.

## Adding a codemod for a new AG Grid version

A new AG Grid version only needs a codemod if users' code has to change. `migrate` accepts any version as `--to`, and runs every codemod after `--from` up to `--to`.

1. Add a transform in `src/codemods/transforms/<name>-v<major>-<minor>/`. Copy the closest existing one: for example `transform-grid-options-v34-3` for renamed or removed Grid options, `transform-grid-api-methods-v33-0` for Grid API changes, or `transform-sparklines-options-v33-0` for a jscodeshift transform. A transform folder has `index.ts`, `manifest.ts`, the transform, its test and `__fixtures__/scenarios/`.
2. Add `src/codemods/versions/<X.Y.Z>/` with `codemod.ts`, `manifest.ts`, `transforms.ts` and `README.md`, copied from an existing version, and add it to `src/codemods/versions/manifest.ts`. The build finds version folders itself.
3. Bump `version` in `package.json` so that merging releases it.

## Tests

Most tests are fixture scenarios. Each folder under a `__fixtures__/scenarios/` folder has a `scenario.json` naming the input file, the expected output file and the expected errors and warnings (`output.errors.cjs` and `output.warnings.cjs`, which export arrays). A transform's test file loads every scenario below its `__fixtures__/scenarios/` folder, so a new case only needs a new folder.

Cover each change with scenarios for the frameworks it affects: plain JavaScript or TypeScript, React (JSX), Angular (inline and external templates) and Vue.

A change to expected output in existing fixtures is a change in what users get. Say so when reporting the change.

## Code style

Prettier formats everything, and ESLint (`eslint.config.mjs`) checks code. Don't disable a lint rule inline without a comment saying why.

## Git and releases

Branch from `main` and open a pull request to `main`. Pull requests need a review from a code owner (`.github/CODEOWNERS`) and passing checks. Merging a pull request that changes `version` in `package.json` publishes that version to npm and creates a GitHub release, once a reviewer of the `production` environment approves the publish; see `DEVELOPER.md`.
