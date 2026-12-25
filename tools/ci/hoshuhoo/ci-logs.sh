#!/bin/bash
# Prefetch failed CI job logs for ci-healer before the agent starts.
#
# gh-aw gives Actions job logs the lowest integrity ("none"), so the agent's
# GitHub MCP tools cannot read them under min-integrity: approved. This step
# reads them on the host instead, but only from runs the workflow already
# trusts: same-repository runs started by the owner or a trusted bot, the
# same rule as ci-healer's `if:` and repair-target.js. Fork runs and other
# authors are skipped, so their logs never reach the agent.
#
# Env: GH_TOKEN (read-only Actions token), OWNER, REPOS (space separated),
#      TRIGGER_REPO and TRIGGER_RUN_ID (workflow_run only), OUT.
set -euo pipefail

# Per repository, so one repository's failures can't use up the others' share.
max_jobs_per_repo=4
since=$(date -u -d '3 days ago' +%Y-%m-%dT%H:%M:%SZ)

# The newest completed run per workflow and branch, kept only if it failed
# and was started and re-run by a trusted actor. gh-aw's own agentic
# workflows (*.lock.yml) are not CI and are skipped.
trusted_failures='
  [.workflow_runs[] | select(.status == "completed")]
  | group_by([.workflow_id, .head_branch]) | map(max_by(.run_number)) | .[]
  | select(.conclusion == "failure")
  | select(.path | endswith(".lock.yml") | not)
  | select(.head_repository.full_name == $repo)
  | select(.event | IN("push", "pull_request", "workflow_dispatch", "schedule"))
  | select(.actor.login == $owner or (.actor.login | IN("renovate[bot]", "dependabot[bot]", "github-actions[bot]", "hoshuhoo[bot]")))
  | select(.triggering_actor.login == $owner or .triggering_actor.login == .actor.login)
  | .id'

runs() {
  if [ -n "${TRIGGER_RUN_ID:-}" ]; then
    [ "$1" = "$TRIGGER_REPO" ] || return 0
    gh api "repos/$1/actions/runs/$TRIGGER_RUN_ID" | jq '{workflow_runs: [.]}'
  else
    gh api "repos/$1/actions/runs?created=%3E%3D$since&per_page=100"
  fi | jq --arg repo "$1" --arg owner "$OWNER" "$trusted_failures"
}

failed_jobs() {
  gh api "repos/$1/actions/runs/$2/jobs?filter=latest&per_page=100" |
    jq -r '.jobs[] | select(.conclusion == "failure") | "\(.id)\t\(.name)"'
}

# The lines around the first error, plus the end of the log, without
# timestamps or colour codes. Fetched with curl: newer gh refuses to print a
# response that holds terminal escape sequences, and job logs always do.
# curl drops the Authorization header on the redirect to blob storage.
#
# GitHub has already masked secrets in the log as `***`, but gh-aw v1.4.8's
# durable session screening still reads some masks as credentials and then
# refuses to save the session, so the run fails after the agent is done
# (12/20, 12/21). `AUTHORIZATION: basic ***` at the end of a line (printed by
# checkout and create-pull-request) is stored as `***\n` in the session JSON,
# which is not the bare marker it skips, and in `https://x-access-token:***@`
# it checks the whole userinfo. So those masks are written as `[REDACTED]`:
# its value pattern stops at `[`, so nothing is left to check. Only a `***`
# followed by a character where it ends a value is replaced, and in URLs only
# for fixed token users, so `***abc`, `***:abc`, other user names and any
# unmasked value still reach it.
job_log() {
  curl -fsSL --retry 2 -H @<(printf 'Authorization: Bearer %s\n' "$GH_TOKEN") \
    "https://api.github.com/repos/$1/actions/jobs/$2/logs" |
    sed -E 's/^\xEF\xBB\xBF//; s/^[0-9T:.-]+Z //; s/\x1b\[[0-9;]*m//g
      s#((authorization:[[:space:]]*(basic|bearer)|bearer)[[:space:]]+)\*\*\*([][[:space:],;"'\''{}]|$)#\1[REDACTED]\4#gI
      s#(https?://(x-access-token|oauth2|git)?:)\*\*\*@#\1[REDACTED]@#gI' |
    awk '{ line[NR] = $0 } /##\[error\]/ && !first { first = NR }
      END {
        from = first ? first - 150 : NR - 300; if (from < 1) from = 1
        to = first ? first + 50 : NR; if (to > NR) to = NR
        for (i = from; i <= to; i++) print line[i]
        if (to < NR - 100) print "[...]"
        for (i = (to < NR - 100 ? NR - 100 : to + 1); i <= NR; i++) print line[i]
      }'
}

main() {
  local repo run job name file taken total=0
  mkdir -p "$OUT"
  : >"$OUT/index.md"
  for repo in $REPOS; do
    repo="$OWNER/$repo"
    taken=0
    for run in $(runs "$repo"); do
      while IFS=$'\t' read -r job name; do
        if [ "$taken" -ge "$max_jobs_per_repo" ]; then
          printf -- '- %s run %s job "%s": not fetched (limit of %s logs per repository)\n' \
            "$repo" "$run" "$name" "$max_jobs_per_repo" >>"$OUT/index.md"
          continue
        fi
        file="$OUT/${repo#*/}-$run-$job.log"
        if ! job_log "$repo" "$job" >"$file"; then
          echo "::warning::could not fetch the log of $repo job $job" >&2
          rm -f "$file"
          continue
        fi
        printf -- '- %s run %s job "%s": %s\n' "$repo" "$run" "$name" "${file##*/}" >>"$OUT/index.md"
        taken=$((taken + 1))
      done < <(failed_jobs "$repo" "$run")
    done
    echo "$repo: $taken failed job log(s)"
    total=$((total + taken))
  done
  echo "Prefetched $total failed job log(s) into $OUT"
}

main
