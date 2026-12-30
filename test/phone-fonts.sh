#!/usr/bin/env bash
# The suite's layout checks, set in the fonts an Android phone uses.
#
#     bash test/phone-fonts.sh              the sections about layout
#     bash test/phone-fonts.sh 22,25        only these
#     CHROME=106 bash test/phone-fonts.sh   the same, in an old phone's browser
#
# Needs Ubuntu or Debian, and what the suite needs (see README.md).
#
# The site asks for each device's own font, and those differ in width by a
# tenth or more. In this repo's test machines Tamil answers fitted their
# buttons; on Android they ran past the edge and lost their endings. Chrome on
# Linux also fattens the regular face of an Indic script where a phone has a
# true bold one, which is wider, so the copy tested here asks for the fonts by
# name. They are unpacked from Ubuntu's packages into a temporary folder:
# nothing is installed, and nothing here is part of the site.
#
# CHROME is the last version a phone can have: 95 on Android 5, 106 on Android
# 6, 119 on Android 7. People keep a phone for as long as it works, and three
# faults showed only there: check-in cards without their drawing, buttons
# without an edge, and a tour that pointed at the wrong place.
set -euo pipefail
case "${CHROME:-}" in
  "")  build= ;;
  95)  build=chromium-browser-snapshots/Linux_x64/920005/chrome-linux.zip ;;
  106) build=chromium-browser-snapshots/Linux_x64/1036826/chrome-linux.zip ;;
  119) build=chrome-for-testing-public/119.0.6045.105/linux64/chrome-linux64.zip ;;
  *)   echo "CHROME can be 95, 106 or 119"; exit 2 ;;
esac
cd "$(dirname "$0")/.."
work=$(mktemp -d)
server=
trap '[ -z "$server" ] || kill "$server" 2>/dev/null || true; rm -rf "$work"' EXIT
mkdir -p "$work/site" "$work/fonts" "$work/deb" "$work/apt/lists/partial" "$work/apt/archives/partial"

# apt with its lists in the temporary folder: no root, no change to this machine.
# DEBS=/folder/with/the/two/packages skips the download.
if [ -n "${DEBS:-}" ]; then cp "$DEBS"/*.deb "$work/deb/"; else
  apt=(apt-get -qq -o "Dir::State::Lists=$work/apt/lists" -o "Dir::Cache=$work/apt" -o APT::Sandbox::User=root)
  "${apt[@]}" update
  (cd "$work/deb" && "${apt[@]}" download fonts-noto-core fonts-roboto-unhinted)
fi
for d in "$work"/deb/*.deb; do dpkg -x "$d" "$work/deb/x"; done
find "$work/deb/x" -name 'Roboto-*.ttf' -exec cp -t "$work/fonts" {} +
for script in Devanagari Bengali Tamil Telugu; do
  find "$work/deb/x" -name "NotoSans$script-*.ttf" -exec cp -t "$work/fonts" {} +
  [ -n "$(find "$work/fonts" -name "NotoSans$script-Bold*")" ] || { echo "no bold Noto Sans $script in the package"; exit 1; }
done
cat > "$work/fonts.conf" <<XML
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>
<alias binding="same"><family>system-ui</family><prefer><family>Roboto</family></prefer></alias>
<alias binding="same"><family>sans-serif</family><prefer><family>Roboto</family></prefer></alias>
<include ignore_missing="yes">/etc/fonts/fonts.conf</include>
<dir>$work/fonts</dir><cachedir>$work/cache</cachedir>
</fontconfig>
XML

git ls-files -z | xargs -0 cp --parents -t "$work/site"
sed -i "s/-apple-system,BlinkMacSystemFont,'Segoe UI Variable Display','Segoe UI','Noto Sans',Roboto,/Roboto,'Noto Sans Devanagari','Noto Sans Bengali','Noto Sans Tamil','Noto Sans Telugu',/" "$work/site/site.css"
grep -q "'Noto Sans Tamil'" "$work/site/site.css" || { echo "site.css no longer has the font list this script replaces"; exit 1; }

# Google's own archive of builds; about 150 MB, into the temporary folder
if [ -n "$build" ]; then
  curl -fsSL --retry 3 -o "$work/chrome.zip" "https://storage.googleapis.com/$build"
  python3 -I -m zipfile -e "$work/chrome.zip" "$work/chrome"
  chmod -R u+x "$work/chrome"
  PW_CHROME=$(find "$work/chrome" -maxdepth 2 -type f -name chrome)
  export PW_CHROME; "$PW_CHROME" --version
fi

port=${PORT:-8123}
python3 -m http.server "$port" --directory "$work/site" > /dev/null 2>&1 & server=$!
for _ in $(seq 1 30); do curl -sf "http://127.0.0.1:$port/index.html" > /dev/null && break; sleep .5; done
PHONE_FONTS=1 FONTCONFIG_FILE="$work/fonts.conf" ONLY="${1:-1,10,20,22,24,25,26}" PSYCH_URL="http://127.0.0.1:$port/index.html" node test/mobile.js
