#!/bin/sh
# Builds Force Paste.app and installs it in /Applications, moving any copy
# already there to the Trash.
#
#   ./build.sh          build and install
#   ./build.sh <dir>    build into <dir> only
#
# The app is signed ad hoc (there is no developer certificate on this Mac), so
# macOS ties its Accessibility permission to this exact build. Installing
# clears the old permission; the next launch asks for it again.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
out=${1:-$work}
app="$out/Force Paste.app"

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$here/Info.plist" "$app/Contents/Info.plist"
swiftc -O -swift-version 5 -target arm64-apple-macos13 \
    -o "$app/Contents/MacOS/force-paste" "$here/main.swift"

swift "$here/make-icon.swift" "$work/icon.png"
iconset="$work/AppIcon.iconset"
mkdir "$iconset"
for s in 16 32 128 256 512; do
    sips -z "$s" "$s" "$work/icon.png" --out "$iconset/icon_${s}x${s}.png" >/dev/null
    sips -z $((s * 2)) $((s * 2)) "$work/icon.png" --out "$iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$app/Contents/Resources/AppIcon.icns"

codesign --force --sign - "$app"

if [ $# -gt 0 ]; then
    echo "Built $app"
    exit 0
fi

dest="/Applications/Force Paste.app"
if [ -e "$dest" ]; then
    trashed="$HOME/.Trash/Force Paste $(date +%Y-%m-%d-%H%M%S).app"
    mv "$dest" "$trashed"
    echo "Moved the old app to $trashed"
fi
ditto "$app" "$dest"
tccutil reset Accessibility com.wmayner.force-paste >/dev/null 2>&1 || true
echo "Installed $dest"
