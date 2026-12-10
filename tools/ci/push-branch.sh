#!/bin/bash
# push-branch.sh - commit <files> as the HoshuHoo App and push them to <branch>. Pushing with the
# App's token (not GITHUB_TOKEN) starts the PR's pull_request checks without maintainer approval.
# Usage: tools/ci/push-branch.sh <branch> <message> <file>...   (needs GH_TOKEN and APP_SLUG)
set -euo pipefail
branch="${1:?branch}" message="${2:?message}"
shift 2
bot="${APP_SLUG:?APP_SLUG}[bot]"
uid="$(gh api "users/$bot" --jq .id)"
git config user.name "$bot"
git config user.email "$uid+$bot@users.noreply.github.com"
git switch -C "$branch"
# add first: `git commit -- <paths>` alone skips untracked files (new mise/locks/<tool>/<version> dirs)
git add -A -- "$@"
git commit -m "$message" -- "$@"
git push --force origin "$branch"
