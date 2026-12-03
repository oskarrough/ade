#!/usr/bin/env bash
# Tags main with the newest version in CHANGELOG.md and pushes the tag; .github/workflows/desktop-release.yml builds
# and publishes the release. See README.md.
set -euo pipefail
cd "$(dirname "$0")"
repo=oskarrough/arbe2

git fetch --quiet origin main
changelog=$(git show origin/main:desktop/CHANGELOG.md)
version=$(sed -n '/^## /{s/^## \([0-9][^ ]*\).*/\1/p;q;}' <<< "$changelog")
notes=$(awk '/^## / { if (++sections == 2) exit; next } sections == 1' <<< "$changelog")
if [[ -z "$version" || ! "$notes" =~ [^[:space:]] ]]; then
	echo "Add a version and its release notes to the top of desktop/CHANGELOG.md and push them to main before tagging." >&2
	exit 1
fi
tag="desktop-v$version"

if git ls-remote --exit-code --tags origin "refs/tags/$tag" > /dev/null; then
	echo "$tag is already tagged: add a section for the next version at the top of CHANGELOG.md and push it to main" >&2
	exit 1
fi
git tag "$tag" origin/main
git push --quiet origin "refs/tags/$tag"
echo "Tagged main as $tag; the release builds at https://github.com/$repo/actions/workflows/desktop-release.yml"
