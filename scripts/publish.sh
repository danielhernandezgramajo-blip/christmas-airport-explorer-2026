#!/usr/bin/env bash
# Creates the public GitHub repository and turns on GitHub Pages.
# Needs the GitHub CLI, signed in: gh auth login --web --git-protocol https --scopes workflow
set -euo pipefail
cd "$(dirname "$0")/.."
repo=christmas-airport-explorer-2026

if git remote get-url origin >/dev/null 2>&1; then
  echo "This folder already has a remote, so it looks published. Use git push instead." >&2
  exit 1
fi
user=$(gh api user --jq .login)
id=$(gh api user --jq .id)

# Use GitHub's private address so that your own email is not published in the commit.
git config user.email "${id}+${user}@users.noreply.github.com"
sed -i.bak "s|YOUR-USERNAME|${user}|g" README.md docs/LINKEDIN_POST.md
rm -f README.md.bak docs/LINKEDIN_POST.md.bak
git add README.md docs/LINKEDIN_POST.md
git commit --quiet --amend --no-edit --reset-author

gh repo create "$repo" --public --source=. --remote=origin --push \
  --description "Interactive map of airport activity and published peak travel days for Christmas 2026"
# The workflow runs its tests before it needs Pages, which leaves time for this call.
gh api --silent --method POST "repos/${user}/${repo}/pages" -f build_type=workflow
gh repo edit "${user}/${repo}" --homepage "https://${user}.github.io/${repo}/" \
  --add-topic aviation --add-topic data-visualization --add-topic leaflet --add-topic pandas

echo "Repository: https://github.com/${user}/${repo}"
echo "Site, live in a few minutes: https://${user}.github.io/${repo}/"
echo "Progress: gh run watch --repo ${user}/${repo}"
