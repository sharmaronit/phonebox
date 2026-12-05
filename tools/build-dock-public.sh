#!/usr/bin/env bash
# Builds the PhoneDock APK to share (the "dockPublic" flavor): its own package name, dev.sharmaronit.phonedock, so it
# installs beside the PhoneBox app instead of replacing it, and connects to the PC over Wi-Fi.
#
# Signed with the release key when PHONEBOX_STORE_FILE and friends are set (see android/app/build.gradle.kts),
# otherwise with the debug key: fine for trying it, but then updates must be signed with that same debug key.
#
#   bash tools/build-dock-public.sh     ->  dist/PhoneDock-<version>.apk
set -e
cd "$(dirname "$0")/../android"
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) GRADLE=./gradlew.bat ;; *) GRADLE=./gradlew ;; esac
$GRADLE assembleDockPublicRelease --console=plain -q
APK=app/build/outputs/apk/dockPublic/release/app-dockPublic-release.apk
VER=$(grep -A4 'create("dockPublic")' app/build.gradle.kts | sed -n 's/.*versionName = "\(.*\)".*/\1/p')
mkdir -p ../dist && cp "$APK" "../dist/PhoneDock-$VER.apk"
echo "Built dist/PhoneDock-$VER.apk"
