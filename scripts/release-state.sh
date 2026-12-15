#!/usr/bin/env bash
# Prints the release state of the package.json version as GitHub Actions outputs:
#   version=<version>
#   published=true|false   whether npm has this version
#   published_commit=<sha> the commit npm recorded it was published from (empty if unpublished)
#   released=true|false    whether a GitHub release exists for it
# Fails if npm or GitHub cannot be asked, rather than reporting the version as unreleased.
# Needs GH_TOKEN for the GitHub release lookup.
set -euo pipefail

version=$(node -p "require('./package.json').version")
name=$(node -p "require('./package.json').name")
echo "version=$version"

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

if output=$(gh release view "$version" 2>&1); then
  echo "released=true"
elif grep -q "release not found" <<<"$output"; then
  echo "released=false"
else
  echo "Could not check for the GitHub release $version:" >&2
  echo "$output" >&2
  exit 1
fi
