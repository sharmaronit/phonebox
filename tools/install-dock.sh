#!/usr/bin/env bash
# Builds PhoneDock (the "dock" flavor) and puts it on the phone connected over USB.
#
# PhoneDock keeps the PhoneBox package name, because the PC agent finds the app by it, so it replaces the PhoneBox app
# rather than sitting beside it. Its version (99.0.0-phonedock) is above every PhoneBox release, so the agent's phone-app
# update always finds it current and never replaces it.
#
#   bash tools/install-dock.sh          build, then install (the first time: uninstalls the official app, whose
#                                       signature differs; that also forgets its pairing)
#   bash tools/install-dock.sh --no-build
set -e
cd "$(dirname "$0")/../android"
[ "$1" = "--no-build" ] || ./gradlew.bat assembleDockDebug --console=plain -q
APK=app/build/outputs/apk/dock/debug/app-dock-debug.apk
mkdir -p ../dist && cp "$APK" ../dist/PhoneDock.apk
adb get-state >/dev/null
PKG=net.oxog.phonebox.deskpanel
if adb shell dumpsys package $PKG | grep -q "versionName=" && ! adb shell dumpsys package $PKG | grep -q "versionName=99.0.0-phonedock"; then
  # the official app (or an older build): a different signature can't be installed over it
  if ! adb install -r "$APK" 2>/dev/null; then adb uninstall $PKG; adb install "$APK"; fi
else
  adb install -r "$APK"
fi
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
adb shell dumpsys package $PKG | grep -m1 versionName
echo "PhoneDock installed and opened (a copy is in dist/PhoneDock.apk)."
