#!/usr/bin/env bash
# Applies the BoxingOctopusCreative repo conventions to a GitHub repository:
# release:* labels, merge settings and a ruleset protecting the default
# branch. Safe to run more than once.
#
#   scripts/setup-repo.sh                         # this repository
#   scripts/setup-repo.sh OWNER/REPO "Unit tests" # another one, with its checks
#
# Arguments after the repository are the required status checks besides
# "Check release label". Needs the gh CLI, logged in as a repository admin.
set -euo pipefail

repo=${1:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}
shift || true
checks=("${@:-Unit tests}")
checks+=("Check release label")

echo "Setting up ${repo}"

# Labels
while IFS='|' read -r name color description; do
	if gh api "repos/${repo}/labels/${name/:/%3A}" >/dev/null 2>&1; then
		gh api -X PATCH "repos/${repo}/labels/${name/:/%3A}" \
			-f color="$color" -f description="$description" >/dev/null
	else
		gh api "repos/${repo}/labels" \
			-f name="$name" -f color="$color" -f description="$description" >/dev/null
	fi
	echo "  label ${name}"
done <<'EOF'
release:major|B60205|Breaking change: bump the major version
release:minor|FBCA04|New feature: bump the minor version
release:patch|0E8A16|Fix: bump the patch version (the default)
release:none|CCCCCC|Merge without making a release
EOF

# Merge settings
gh api -X PATCH "repos/${repo}" \
	-F allow_auto_merge=true \
	-F delete_branch_on_merge=true \
	-F allow_squash_merge=true \
	-F allow_rebase_merge=true \
	-f squash_merge_commit_title=PR_TITLE \
	-f squash_merge_commit_message=PR_BODY >/dev/null
echo "  merge settings: auto-merge on, delete merged branches, squash uses PR title and body"

# Ruleset for the default branch
checks_json=$(printf '%s\n' "${checks[@]}" | jq -R '{context: .}' | jq -s .)
ruleset=$(jq -n --argjson checks "$checks_json" '{
	name: "Default branch protection",
	target: "branch",
	enforcement: "active",
	conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
	bypass_actors: [ { actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "always" } ],
	rules: [
		{ type: "deletion" },
		{ type: "non_fast_forward" },
		{ type: "required_linear_history" },
		{ type: "pull_request", parameters: {
			allowed_merge_methods: ["squash", "rebase"],
			dismiss_stale_reviews_on_push: true,
			require_code_owner_review: false,
			require_last_push_approval: false,
			required_approving_review_count: 0,
			required_review_thread_resolution: false } },
		{ type: "required_status_checks", parameters: {
			strict_required_status_checks_policy: true,
			do_not_enforce_on_create: true,
			required_status_checks: $checks } }
	]
}')
existing=$(gh api "repos/${repo}/rulesets" --jq '.[] | select(.name == "Default branch protection" and .source_type == "Repository") | .id' | head -n 1)
if [ -n "$existing" ]; then
	gh api -X PUT "repos/${repo}/rulesets/${existing}" --input - <<<"$ruleset" >/dev/null
	echo "  updated ruleset ${existing}"
else
	gh api -X POST "repos/${repo}/rulesets" --input - <<<"$ruleset" >/dev/null
	echo "  created ruleset"
fi
echo "  required checks: ${checks[*]}"
