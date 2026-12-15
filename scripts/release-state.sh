#!/usr/bin/env bash
# Prints the release state of the package.json version as GitHub Actions outputs:
#   version=<version>
#   published=true|false   whether npm has this version
#   released=true|false    whether a GitHub release exists for it
# Fails if npm or GitHub cannot be asked, rather than reporting the version as unreleased.
# Needs GH_TOKEN for the GitHub release lookup.
set -euo pipefail

version=$(node -p "require('./package.json').version")
name=$(node -p "require('./package.json').name")
echo "version=$version"

if output=$(npm view "$name@$version" version 2>&1); then
  echo "published=true"
elif grep -q E404 <<<"$output"; then
  echo "published=false"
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
