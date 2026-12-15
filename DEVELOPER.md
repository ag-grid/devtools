# Developer guide

See [AGENTS.md](./AGENTS.md) for the commands, the layout of the code and how to add a codemod. This guide covers the development and release process.

## Development

1. Branch from `main`.
2. Make the change, with tests. `npm run verify` must pass.
3. Open a pull request to `main`. CI runs the same checks on Node 22 and 24, then builds the package and checks the packed package.
4. A code owner reviews and approves the pull request, and it is merged.

## Releasing

Merging to `main` publishes the version in `package.json` if that version is not on npm yet. To release, include a version bump in a pull request, or raise one that only bumps the version. The CLI's version is a release label only: which codemods run depends on the `--from` and `--to` AG Grid versions, not on the CLI version.

When the release workflow (`.github/workflows/build.yml`) sees a new version on `main`, it:

1. Runs the checks and builds the package.
2. Publishes it to npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers) and provenance. No npm token is stored in the repository.
3. Creates a tag and a GitHub release for the version, with generated release notes. The tag goes on the commit npm recorded the version as published from.

Each step is skipped if it has already been done, so a failed release can be re-run from the Actions tab.

## Repository settings

These are configured on GitHub rather than in the repository:

- `main` is the default branch, and is protected: it requires a pull request, an approval from a code owner and the `Verify` checks to pass.
- The npm package's trusted publisher is this repository's `build.yml` workflow, in the `production` environment.
- The release workflow uses a GitHub App (`DEPLOYMENT_APP_PRIVATE_KEY` secret) to create releases and tags.
