#!/usr/bin/env bash
# Builds the submission zip from the last commit (git archive), so it contains exactly what
# is tracked: both task folders, the raw Task 1 data, and no .git, photos or videos.
#
#   ./make_zip.sh                 # uses SUBMISSION_NAME below
#   ./make_zip.sh HCI_Last_First  # or pass the name
set -euo pipefail
cd "$(dirname "$0")"

SUBMISSION_NAME="HCI_<LastName>_<FirstName>"   # <- fill in before submitting
NAME="${1:-$SUBMISSION_NAME}"
case "$NAME" in
  *"<"*) echo "Set SUBMISSION_NAME in make_zip.sh (or pass it as the first argument)." >&2; exit 1 ;;
esac
ZIP="${NAME}_Assignment3_Code.zip"

if [ -n "$(git status --porcelain)" ]; then
  echo "Warning: uncommitted changes are NOT included (the zip is built from HEAD)." >&2
fi

rm -f "$ZIP"
git archive --format=zip -o "$ZIP" HEAD

# Verify the contents.
LIST="$(unzip -Z1 "$ZIP")"
fail() { echo "ERROR: $1" >&2; rm -f "$ZIP"; exit 1; }
echo "$LIST" | grep -q '^task1-pvtb-analysis/pvt_analysis.py$' || fail "task1-pvtb-analysis/ is missing"
echo "$LIST" | grep -q '^task2-brake-lights/index.html$' || fail "task2-brake-lights/ is missing"
echo "$LIST" | grep -Eq '^task1-pvtb-analysis/data/pvtb.*\.data\..*\.txt$' || fail "raw Task 1 data file is missing"
echo "$LIST" | grep -Eq '(^|/)\.git(/|$)' && fail ".git must not be in the zip"
echo "$LIST" | grep -Eiq '\.(mp4|mov|m4v|avi|webm|heic|jpe?g)$' && fail "photo/video file in the zip"

echo "Built $ZIP ($(echo "$LIST" | grep -vc '/$') files):"
echo "$LIST" | sed 's/^/  /'
