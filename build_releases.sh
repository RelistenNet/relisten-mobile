#!/usr/bin/env bash
set -euo pipefail

TARGET="${1:-}"
PLATFORM="all"
SENTRY_AUTH_TOKEN="${SENTRY_AUTH_TOKEN:-}"
ANDROID_JAVA_HOME="${ANDROID_JAVA_HOME:-}"
ANDROID_JAVA_HOME_LOGGED=0
EOAS_BIN="${EOAS_BIN:-}"
OTA_RUNTIME_BUILD=""
OTA_IOS_RUNTIME_VERSION="${RELISTEN_IOS_RUNTIME_VERSION:-}"
OTA_ANDROID_RUNTIME_VERSION="${RELISTEN_ANDROID_RUNTIME_VERSION:-}"
OTA_RUNTIME_BUILD_REQUESTED=0
OTA_RUNTIME_EXACT_REQUESTED=0
OTA_RUNTIME_OVERRIDE_REQUESTED=0

usage() {
  cat <<USAGE
Usage:
  $0 [testflight|testflight-accounts-favorites|appstore|ota-testflight|ota-production|ota-accounts-favorites] [options]
  $0 android-env -- COMMAND [ARGS...]

Options:
  --platform ios|android|all
  --runtime-build BUILD_NUMBER
      OTA only. Publish to runtime versions VERSION+ios.BUILD_NUMBER and VERSION+android.BUILD_NUMBER.
  --ios-runtime-version RUNTIME_VERSION
      OTA only. Override the iOS runtime version exactly.
  --android-runtime-version RUNTIME_VERSION
      OTA only. Override the Android runtime version exactly.

Environment:
  ANDROID_JAVA_HOME
      Optional Android JDK override. Must point to JDK 21 or 17.
  EOAS_BIN
      Optional eoas executable override. Set to /bin/echo for an OTA command dry run.

Examples:
  $0 ota-testflight --runtime-build 6036
  $0 ota-testflight --ios-runtime-version 6.1.0+ios.6036 --android-runtime-version 6.1.0+android.6036
  $0 android-env -- npx expo run:android --device
USAGE
  exit 1
}

if [[ -z "$TARGET" ]]; then
  usage
fi
shift

ANDROID_ENV_COMMAND=()
if [[ "$TARGET" == "android-env" ]]; then
  if [[ "${1:-}" == "--" ]]; then
    shift
  fi

  if [[ $# -eq 0 ]]; then
    echo "android-env requires a command after --."
    usage
  fi

  ANDROID_ENV_COMMAND=("$@")
  set --
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
  --platform|-p)
    shift
    PLATFORM="${1:-}"
    if [[ -z "$PLATFORM" ]]; then
      usage
    fi
    ;;
  --runtime-build)
    shift
    OTA_RUNTIME_BUILD="${1:-}"
    OTA_RUNTIME_BUILD_REQUESTED=1
    OTA_RUNTIME_OVERRIDE_REQUESTED=1
    if [[ -z "$OTA_RUNTIME_BUILD" ]]; then
      usage
    fi
    ;;
  --runtime-build=*)
    OTA_RUNTIME_BUILD="${1#*=}"
    OTA_RUNTIME_BUILD_REQUESTED=1
    OTA_RUNTIME_OVERRIDE_REQUESTED=1
    if [[ -z "$OTA_RUNTIME_BUILD" ]]; then
      usage
    fi
    ;;
  --ios-runtime-version)
    shift
    OTA_IOS_RUNTIME_VERSION="${1:-}"
    OTA_RUNTIME_EXACT_REQUESTED=1
    OTA_RUNTIME_OVERRIDE_REQUESTED=1
    if [[ -z "$OTA_IOS_RUNTIME_VERSION" ]]; then
      usage
    fi
    ;;
  --ios-runtime-version=*)
    OTA_IOS_RUNTIME_VERSION="${1#*=}"
    OTA_RUNTIME_EXACT_REQUESTED=1
    OTA_RUNTIME_OVERRIDE_REQUESTED=1
    if [[ -z "$OTA_IOS_RUNTIME_VERSION" ]]; then
      usage
    fi
    ;;
  --android-runtime-version)
    shift
    OTA_ANDROID_RUNTIME_VERSION="${1:-}"
    OTA_RUNTIME_EXACT_REQUESTED=1
    OTA_RUNTIME_OVERRIDE_REQUESTED=1
    if [[ -z "$OTA_ANDROID_RUNTIME_VERSION" ]]; then
      usage
    fi
    ;;
  --android-runtime-version=*)
    OTA_ANDROID_RUNTIME_VERSION="${1#*=}"
    OTA_RUNTIME_EXACT_REQUESTED=1
    OTA_RUNTIME_OVERRIDE_REQUESTED=1
    if [[ -z "$OTA_ANDROID_RUNTIME_VERSION" ]]; then
      usage
    fi
    ;;
  ios|android|all)
    PLATFORM="$1"
    ;;
  *)
    usage
    ;;
  esac
  shift
done

if [[ "$OTA_RUNTIME_BUILD_REQUESTED" -eq 1 && "$OTA_RUNTIME_EXACT_REQUESTED" -eq 1 ]]; then
  echo "Use either --runtime-build or exact per-platform runtime versions, not both."
  exit 1
fi

if [[ "$OTA_RUNTIME_OVERRIDE_REQUESTED" -eq 1 ]]; then
  case "$TARGET" in
  ota-testflight|ota-production) ;;
  *)
    echo "Runtime version options are only supported by ota-testflight and ota-production."
    exit 1
    ;;
  esac
fi

# Xcode export uses /usr/bin/rsync and expects Apple rsync semantics.
# If Homebrew rsync is first in PATH, export can fail with:
# "rsync: on remote machine: --extended-attributes: unknown option".
XCODE_SAFE_PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

# Gradle for this project fails under JDK 25 (React Native plugin resolution).
# Prefer JDK 21, then 17, unless ANDROID_JAVA_HOME is explicitly provided.
java_major_version() {
  local java_home_path="$1"
  "$java_home_path/bin/java" -version 2>&1 | awk -F'"' '/version/ { split($2, parts, "."); print parts[1]; exit }'
}

pick_android_java_home() {
  local candidate=""
  local detected_major=""

  # Android Studio bundles a compatible JBR; prefer it if available.
  for candidate in \
    "$HOME/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
    "/Applications/Android Studio.app/Contents/jbr/Contents/Home"; do
    if [[ -x "$candidate/bin/java" ]]; then
      detected_major="$(java_major_version "$candidate")"
      if [[ "$detected_major" == "21" || "$detected_major" == "17" ]]; then
        echo "$candidate"
        return
      fi
    fi
  done

  # Homebrew JDKs are keg-only and may not be registered with java_home.
  for candidate in /opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home \
    /usr/local/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home; do
    if [[ -x "$candidate/bin/java" ]]; then
      detected_major="$(java_major_version "$candidate")"
      if [[ "$detected_major" == "21" ]]; then
        echo "$candidate"
        return
      fi
    fi
  done

  # Fallback to system-discovered JDK, but only accept exact major 21 or 17.
  for java_version in 21 17; do
    candidate="$(/usr/libexec/java_home -v "$java_version" 2>/dev/null || true)"
    if [[ -n "$candidate" && -x "$candidate/bin/java" ]]; then
      detected_major="$(java_major_version "$candidate")"
      if [[ "$detected_major" == "$java_version" ]]; then
        echo "$candidate"
        return
      fi
    fi
  done
}

# Read release credentials individually so local service URLs stay out of releases.
local_release_token() {
  node -e '
const { env } = require("@expo/env").parseEnvFiles([".env.local"]);
process.stdout.write(env[process.argv[1]] ?? "");
' "$1"
}

configure_release_catalog() {
  local masked
  masked="$(node -e '
const mask = require("./tooling/catalog_client_key.cjs");
const { env } = require("@expo/env").parseEnvFiles([".env.local"]);
process.stdout.write(mask(process.env.RELISTEN_MOBILE_CLIENT_KEY ?? env.RELISTEN_MOBILE_CLIENT_KEY));
')"
  export EXPO_PUBLIC_RELISTEN_CLIENT_KEY_BYTES="$masked"
  unset RELISTEN_MOBILE_CLIENT_KEY EXPO_PUBLIC_RELISTEN_SERVICES EXPO_PUBLIC_RELISTEN_CATALOG_ORIGIN
  unset EXPO_PUBLIC_RELISTEN_AUTH_ISSUER EXPO_PUBLIC_RELISTEN_ACCOUNTS_ORIGIN
  unset EXPO_PUBLIC_RELISTEN_OIDC_IOS_CLIENT_ID EXPO_PUBLIC_RELISTEN_OIDC_ANDROID_CLIENT_ID
}

ensure_native_tokens() {
  if [[ -r .env.local ]]; then
    EXPO_TOKEN="${EXPO_TOKEN:-$(local_release_token EXPO_TOKEN)}"
    SENTRY_AUTH_TOKEN="${SENTRY_AUTH_TOKEN:-$(local_release_token SENTRY_AUTH_TOKEN)}"
    export EXPO_TOKEN
  fi
  if [[ -z "$SENTRY_AUTH_TOKEN" ]]; then
    # Needed so Sentry sourcemaps are uploaded during release builds
    SENTRY_AUTH_TOKEN="$(op read "op://Private/Relisten Sentry SaaS/CI org auth token")"
    echo "Loaded Sentry auth token."
  fi
}

ensure_local_env_for_ota() {
  if [[ ! -f ".env.local" || ! -r ".env.local" ]]; then
    echo "Missing or unreadable .env.local for OTA export."
    exit 1
  fi
}

ensure_android_java_home() {
  local detected_major=""

  if [[ -z "$ANDROID_JAVA_HOME" ]]; then
    ANDROID_JAVA_HOME="$(pick_android_java_home)"
  fi

  if [[ -z "$ANDROID_JAVA_HOME" || ! -x "$ANDROID_JAVA_HOME/bin/java" ]]; then
    echo "Could not find a compatible JDK (21/17). Set ANDROID_JAVA_HOME explicitly."
    exit 1
  fi

  detected_major="$(java_major_version "$ANDROID_JAVA_HOME")"
  if [[ "$detected_major" != "21" && "$detected_major" != "17" ]]; then
    echo "ANDROID_JAVA_HOME points to Java $detected_major. Use JDK 21 or 17."
    exit 1
  fi

  if [[ "$ANDROID_JAVA_HOME_LOGGED" -eq 0 ]]; then
    echo "Android Java home: $ANDROID_JAVA_HOME"
    echo "Android Java version: $("$ANDROID_JAVA_HOME/bin/java" -version 2>&1 | head -n 1)"
    ANDROID_JAVA_HOME_LOGGED=1
  fi
}

run_with_android_env() {
  ensure_android_java_home

  local android_home="$HOME/Library/Android/sdk"
  local android_path="$ANDROID_JAVA_HOME/bin:$android_home/platform-tools:$android_home/emulator:$android_home/cmdline-tools/latest/bin:$PATH"

  env ANDROID_JAVA_HOME="$ANDROID_JAVA_HOME" JAVA_HOME="$ANDROID_JAVA_HOME" ANDROID_HOME="$android_home" ANDROID_SDK_ROOT="$android_home" PATH="$android_path" "$@"
}

app_version() {
  node -e 'const app = require("./app.json").expo; process.stdout.write(String(app.version ?? "0.0.0"));'
}

configure_ota_runtime_versions() {
  local version=""

  if [[ "$OTA_RUNTIME_BUILD_REQUESTED" -eq 1 ]]; then
    if [[ ! "$OTA_RUNTIME_BUILD" =~ ^[0-9]+$ ]]; then
      echo "--runtime-build must be an integer build number."
      exit 1
    fi

    version="$(app_version)"
    OTA_IOS_RUNTIME_VERSION="${version}+ios.${OTA_RUNTIME_BUILD}"
    OTA_ANDROID_RUNTIME_VERSION="${version}+android.${OTA_RUNTIME_BUILD}"
  fi

  if [[ -n "$OTA_IOS_RUNTIME_VERSION" || -n "$OTA_ANDROID_RUNTIME_VERSION" ]]; then
    if [[ -z "$OTA_IOS_RUNTIME_VERSION" || -z "$OTA_ANDROID_RUNTIME_VERSION" ]]; then
      echo "Provide both --ios-runtime-version and --android-runtime-version, or use --runtime-build."
      exit 1
    fi

    echo "OTA runtime versions:"
    echo "  iOS: $OTA_IOS_RUNTIME_VERSION"
    echo "  Android: $OTA_ANDROID_RUNTIME_VERSION"
  fi
}

run_eoas() {
  local eoas_command=()

  if [[ -n "$EOAS_BIN" ]]; then
    eoas_command=("$EOAS_BIN")
  else
    eoas_command=(npx --yes eoas@3.2.8)
  fi

  # eoas disables dotenv during export. Only forward the additional settings it needs.
  node -e '
const { execFileSync, spawnSync } = require("node:child_process");
const { env } = require("@expo/env").parseEnvFiles([".env.local"]);
for (const name of ["EXPO_TOKEN", "EXPO_PUBLIC_LASTFM_API_KEY", "EXPO_PUBLIC_LASTFM_API_SECRET"]) {
  if (env[name]) process.env[name] ||= env[name];
}
if (!process.env.EXPO_TOKEN) {
  process.env.EXPO_TOKEN = execFileSync("op", ["read", "op://Private/Expo/personal access token"], {
    encoding: "utf8",
  }).trim();
  if (!process.env.EXPO_TOKEN) throw new Error("Missing Expo access token");
}

process.env.EXPO_NO_DOTENV = "1";
const [command, ...args] = process.argv.slice(1);
const result = spawnSync(command, args, {
  env: process.env,
  stdio: "inherit",
});

if (result.error) {
  throw result.error;
}

process.exit(result.status ?? 1);
' "${eoas_command[@]}" "$@"
}

build_ios() {
  local profile="$1"
  local build_number ipa
  build_number="$(node -p 'require("./app.json").expo.ios.buildNumber')"
  ipa="build-ios-${profile}-${build_number}.ipa"
  ensure_native_tokens
  echo "Building iOS ($profile)..."
  # Non-interactive, so a missing credential fails the build instead of waiting on a prompt.
  env EXPO_NO_DOTENV=1 PATH="$XCODE_SAFE_PATH" SENTRY_AUTH_TOKEN="$SENTRY_AUTH_TOKEN" npx eas-cli@latest build -p ios --profile "$profile" --local --non-interactive --output "$ipa"
  submit_ios "$profile" "$ipa"
}

# Uploads to App Store Connect with the API key stored in EAS; eas.json's
# submit profiles name the app. Local builds can't use --auto-submit.
submit_ios() {
  local profile="$1"
  local ipa="$2"
  echo "Uploading $ipa to App Store Connect ($profile)..."
  EXPO_NO_DOTENV=1 npx eas-cli@latest submit -p ios --profile "$profile" --path "$ipa" --non-interactive
}

build_android() {
  local profile="$1"
  ensure_native_tokens
  echo "Building Android ($profile)..."
  EXPO_NO_DOTENV=1 SENTRY_AUTH_TOKEN="$SENTRY_AUTH_TOKEN" run_with_android_env npx eas-cli@latest build -p android --profile "$profile" --local
}

build_target() {
  local profile="$1"
  case "$PLATFORM" in
  ios)
    build_ios "$profile"
    ;;
  android)
    build_android "$profile"
    ;;
  all)
    build_ios "$profile"
    build_android "$profile"
    ;;
  *)
    usage
    ;;
  esac
}

publish_ota() {
  local branch="$1"

  case "$PLATFORM" in
  ios|android|all) ;;
  *) usage ;;
  esac

  configure_ota_runtime_versions
  ensure_local_env_for_ota

  echo "Publishing OTA to branch '$branch' ($PLATFORM)..."
  export RELEASE_CHANNEL="$branch"
  export RELISTEN_IOS_RUNTIME_VERSION="$OTA_IOS_RUNTIME_VERSION"
  export RELISTEN_ANDROID_RUNTIME_VERSION="$OTA_ANDROID_RUNTIME_VERSION"

  run_eoas publish --branch "$branch" --platform "$PLATFORM" --nonInteractive
}

publish_accounts_favorites_ios() {
  if [[ "$PLATFORM" != "ios" ]]; then
    echo "The accounts/favorites OTA requires --platform ios."
    exit 1
  fi

  # Bound this update to the reviewed native binary delivered to TestFlight.
  node -e '
const expoVersion = require("./node_modules/expo/package.json").version;
if (Number(expoVersion.split(".")[0]) !== 58) {
  throw new Error("The delivered 6052 binary uses Expo SDK 58. Build a new native binary for this SDK.");
}
const app = require("./app.json").expo;
if (app.version !== "6.2.0" || String(app.ios.buildNumber) !== "6052") {
  throw new Error("The accounts/favorites OTA requires the delivered 6.2.0 (6052) binary.");
}
'
  ensure_local_env_for_ota
  export RELEASE_CHANNEL="accounts-favorites-mobile"
  export RELISTEN_IOS_RUNTIME_VERSION="6.2.0+ios.6052"
  export EXPO_PUBLIC_RELISTEN_CATALOG_ORIGIN="https://api.relisten.net"
  echo "Publishing iOS only: accounts-favorites-mobile / 6.2.0+ios.6052"
  run_eoas publish --branch accounts-favorites-mobile --platform ios --nonInteractive --outputDir dist/accounts-favorites-mobile-ios
}

if [[ "$TARGET" != "android-env" ]]; then
  configure_release_catalog
fi

case "$TARGET" in
android-env)
  run_with_android_env "${ANDROID_ENV_COMMAND[@]}"
  ;;
testflight-accounts-favorites)
  if [[ "$PLATFORM" != "ios" ]]; then
    echo "The accounts/favorites TestFlight profile requires --platform ios."
    exit 1
  fi
  build_ios testflight-accounts-favorites
  ;;
testflight)
  build_target testflight
  ;;
appstore)
  build_target production
  ;;
ota-accounts-favorites)
  publish_accounts_favorites_ios
  ;;
ota-testflight)
  publish_ota testflight
  ;;
ota-production)
  publish_ota production
  ;;
*)
  usage
  ;;
esac
