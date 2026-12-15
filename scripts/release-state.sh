#!/usr/bin/env bash
# Prints the release state of the package.json version as GitHub Actions outputs:
#   version=<version>
#   released=true|false    whether a GitHub release exists for it
#   published=true|false   whether npm has this version
#   published_commit=<sha> the commit npm recorded it was published from (empty if not looked up)
# A GitHub release is only created after the version is published, so when one exists the version
# is fully released and npm is not asked. That also avoids npm's delay of up to 10 minutes before a
# new version shows: within it, npm would report a version that was just published as missing.
# Fails if npm or GitHub cannot be asked, rather than reporting the version as unreleased.
# Needs GH_TOKEN for the GitHub release lookup.
set -euo pipefail

version=$(node -p "require('./package.json').version")
name=$(node -p "require('./package.json').name")
echo "version=$version"

if output=$(gh release view "$version" 2>&1); then
  echo "released=true"
  echo "published=true"
  echo "published_commit="
  exit 0
elif grep -q "release not found" <<<"$output"; then
  echo "released=false"
else
  echo "Could not check for the GitHub release $version:" >&2
  echo "$output" >&2
  exit 1
fi

# stderr kept apart, so that npm warnings don't end up in the commit
errors=$(mktemp)
if commit=$(npm view "$name@$version" gitHead 2>"$errors"); then
  echo "published=true"
  echo "published_commit=$commit"
elif output=$(cat "$errors") && grep -q E404 <<<"$output"; then
  echo "published=false"
  echo "published_commit="
else
  echo "Could not check npm for $name@$version:" >&2
  echo "$output" >&2
  exit 1
fi
