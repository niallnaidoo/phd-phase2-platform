#!/bin/bash
# Publishes the platform's source and the reviewer page to GitHub (8 Dec, Niall's request):
#   repository  https://github.com/niallnaidoo/phd-phase2-platform   (public)
#   review page https://niallnaidoo.github.io/phd-phase2-platform/   (GitHub Pages, from docs/)
# Run from the platform folder after npm test and npm run check: tools/publish-github.sh "what changed"
# The git copy lives outside iCloud (~/.phase2-tools/publish/), because iCloud can damage a .git folder.
# Only the files listed below are published. Notes, old releases, the archive and local data never are.
set -euo pipefail
REPO=niallnaidoo/phd-phase2-platform
WORK="$HOME/.phase2-tools/publish/phd-phase2-platform"
SRC="$(cd "$(dirname "$0")/.." && pwd)"
MSG="${1:-Update}"
[ -f "$SRC/dist/Phase 2 Experiment Platform.html" ] || { echo "Build first: npm run build"; exit 1; }
if [ ! -d "$WORK/.git" ]; then mkdir -p "$(dirname "$WORK")"; gh repo clone "$REPO" "$WORK"; fi
cd "$WORK"
git pull --quiet --ff-only || true
# source: replace what is there with the current folder's copy of each listed item
for item in engine ui server tests tools content deploy fonts media dist settings.json build.mjs package.json README.md; do
  rm -rf "$WORK/$item"; cp -R "$SRC/$item" "$WORK/$item"
done
find "$WORK" -name .DS_Store -delete
# review page: the reviewer build, kept out of search engines
mkdir -p docs
node -e 'const fs=require("fs");const s=fs.readFileSync(process.argv[1],"utf8");const i=s.indexOf(">",s.search(/<meta charset/i))+1;if(i<1)throw new Error("no charset meta");fs.writeFileSync("docs/index.html",s.slice(0,i)+"\n<meta name=\"robots\" content=\"noindex, nofollow\">"+s.slice(i))' "$SRC/dist/Phase 2 Experiment Platform.html"
touch docs/.nojekyll
printf '.DS_Store\nnode_modules/\n.phase2-data/\n*.db\n*.db-wal\n*.db-shm\n' > .gitignore
git add -A
if git diff --cached --quiet; then echo "Nothing changed."; exit 0; fi
git commit --quiet -m "$MSG" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push --quiet origin HEAD
echo "Pushed. Review page: https://niallnaidoo.github.io/phd-phase2-platform/ (GitHub takes a minute or two to update it)"
