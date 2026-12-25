#!/bin/bash
# Produce local simulator inputs. No release build or OTA job loads this config.
set -euo pipefail
cd "$(dirname "$0")/../../.."
platform="${1:-all}"
case "$platform" in
  ios|android|all) ;;
  *) echo 'Choose ios, android or all.' >&2; exit 2 ;;
esac

out="$(cd tooling/store-screenshots && python3 -c 'from store_plan import ROOT; print(ROOT)')/sonos"
mkdir -p "$out"
node_modules/.bin/tsc --noEmit -p tooling/store-screenshots/sonos

# Use one disposable workspace. Even a hard kill cannot leave an unbounded
# series of node_modules copies and Gradle builds behind.
work="$out/.building"
if ! mkdir "$work"; then
  echo "A capture build is in progress or was interrupted. Check $work before retrying." >&2
  exit 1
fi
trap 'rm -R "$work"' EXIT
trap 'exit 130' INT TERM HUP

git ls-files -z | /usr/bin/tar -cf - --null -T - | /usr/bin/tar -xf - -C "$work"
# A clone on APFS isolates Metro and native build outputs from the developer's checkout.
cp -cR node_modules "$work/"
cd "$work"
echo 'module.exports = require("./tooling/store-screenshots/sonos/metro")(module.exports);' >> metro.config.js
unset SENTRY_AUTH_TOKEN
for key in $(compgen -v EXPO_PUBLIC_RELISTEN_); do unset "$key"; done
export NODE_ENV=production SENTRY_DISABLE_AUTO_UPLOAD=true EXPO_NO_DOTENV=1

if [[ "$platform" != android ]]; then
  node_modules/.bin/expo export:embed --platform ios --entry-file index.js \
    --dev false --bytecode --max-workers 4 --bundle-output "$work/main.jsbundle"
  mv main.jsbundle "$out/main.jsbundle"
fi

if [[ "$platform" != ios ]]; then
  # A separate package keeps the normal app, account and Realm untouched.
  echo "android.defaultConfig.applicationIdSuffix '.storecapture'" >> android/app/build.gradle
  # Do not send sample builds or source maps to Sentry.
  sed -i '' '/sentry\.gradle/d' android/app/build.gradle
  # Always launch the embedded bundle on the emulator.
  sed -i '' '/expo.modules.updates.ENABLED/s/android:value="true"/android:value="false"/' android/app/src/main/AndroidManifest.xml
  ./build_releases.sh android-env -- bash -c \
    'cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=4'
  release=android/app/build/outputs/apk/release
  node -e "if (require('./$release/output-metadata.json').applicationId !== 'net.relisten.android.storecapture') process.exit(1)"
  mv "$release/app-release.apk" "$out/rooms.apk"
fi
