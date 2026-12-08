#!/usr/bin/env bash
# Show (default) or delete (--delete) regenerable iOS build caches.
# Everything listed here is recreated automatically by the next build.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGETS=(
  "$PROJECT_DIR/ios"
  "$HOME/Library/Developer/Xcode/DerivedData"
  "$HOME/Library/Developer/Xcode/iOS DeviceSupport"
  "$HOME/Library/Caches/CocoaPods"
)

delete=false
[[ "${1:-}" == "--delete" ]] && delete=true

echo "Regenerable iOS build caches:"
for target in "${TARGETS[@]}"; do
  if [[ -e "$target" ]]; then
    printf "  %8s  %s\n" "$(du -sh "$target" 2>/dev/null | cut -f1)" "$target"
  fi
done

if ! $delete; then
  echo
  echo "Nothing deleted. Run with --delete to remove the paths above"
  echo "and any unavailable simulators."
  exit 0
fi

read -r -p "Delete all of the above? [y/N] " answer
[[ "$answer" =~ ^[Yy]$ ]] || { echo "Cancelled."; exit 0; }

for target in "${TARGETS[@]}"; do
  [[ -e "$target" ]] && rm -rf "$target" && echo "  removed $target"
done
if command -v xcrun >/dev/null 2>&1; then
  xcrun simctl delete unavailable 2>/dev/null || true
fi
echo "Done."
