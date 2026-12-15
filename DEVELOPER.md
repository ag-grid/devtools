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

1. Runs the checks, builds the package and checks the packed package.
2. Waits for a reviewer of the `production` environment to approve the publish job.
3. Publishes it to npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers) and provenance. No npm token is stored in the repository. Only the publish job can publish, and it installs nothing and runs no project code, so no dependency can publish with its permission.
4. Creates a tag and a GitHub release for the version, with generated release notes. The tag goes on the commit npm recorded the version as published from.

Each step is skipped if it has already been done, so a failed release can be re-run from the Actions tab. If a release failed after publishing, wait about 10 minutes before re-running it: npm can take that long to show a new version, and until it does, the re-run tries to publish again and fails.

## Repository settings

These are configured on GitHub rather than in the repository:

- `main` is the default branch, and is protected: it requires a pull request, an approval from a code owner and the `verify (22.x)` and `verify (24.x)` checks to pass.
- The `production` environment has required reviewers, who approve each publish, and only allows deployments from `main`.
- The npm package's trusted publisher is the `build.yml` workflow of `ag-grid/ag-grid-devtools-cli`, in the `production` environment.
- The release workflow uses a GitHub App (`DEPLOYMENT_APP_PRIVATE_KEY` secret) to create releases and tags.
