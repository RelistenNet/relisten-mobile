# Repository Guidelines

## Project Structure & Module Organization
- `app/` holds Expo Router screens and navigation (`_layout.tsx`, `+not-found.tsx`).
- `relisten/` contains the feature code: `api/`, `components/`, `player/`, `realm/`, `offline/`, `carplay/`.
- `modules/relisten-audio-player/` is the custom native audio player module.
- `android/` and `ios/` include platform-specific native projects.
- Static assets live in `assets/` and global styles in `relisten/global.css`.

## Build, Test, and Development Commands
- `nvm use`: load the repo's Node version (required for `npm`/`npx`).
- `yarn ios` / `yarn android`: run the app on a simulator or device via Expo.
- `yarn web`: start the Expo web build.
- `yarn pods`: install or update CocoaPods for iOS.
- `yarn lint`: run ESLint on `app/` and `relisten/`.
- `yarn ts:check`: run TypeScript type checking.
- `./build_releases.sh`: source of truth for TestFlight/App Store/OTA release builds. It wraps EAS, loads required tokens, uses an Xcode-safe PATH, and chooses a compatible Android JDK.

Always run `yarn lint` and `yarn ts:check` after making changes to ensure that keep the code clean.

## Coding Style & Naming Conventions
- TypeScript + React Native; keep files ASCII and prefer functional components.
- Indentation: 2 spaces (match existing files).
- New component files use `snake_case` (for example, `source_track_component.tsx`); keep existing filenames unchanged unless a rename is required by the task.
- Expo Router filenames follow Router conventions (`_layout.tsx`, `+not-found.tsx`, `index.tsx`); route URL segments may use hyphens.
- Path aliases: `@/relisten/*`, `@/app/*`, `@/modules/*`, `@/assets/*`.
- Linting is enforced by `eslint.config.mjs`; run `yarn lint` before PRs.

## Testing Guidelines
- Tests use Vitest. Run `yarn test` for the full suite or pass a test file for focused verification.
- Keep tests beside the feature. Exercise observable behavior through HTTP, repository, persistence, or player contracts; avoid assertions that repeat private implementation details.
- Run `yarn ts:check` and `yarn lint` alongside the affected tests.

## Commit & Pull Request Guidelines
- Recent commits are short and informal (e.g., “wip carplay”); there is no strict convention.
- Keep commit messages concise and descriptive.
- PRs should include a clear summary, testing notes (commands run), and screenshots for UI changes.
- Link related issues or Discord discussions when applicable.

## Environment & Setup Tips
- Use Node 22+ (see `.nvmrc`) and Yarn (`yarn` to install dependencies).
- For iOS development, install Xcode and run `yarn pods` only after native dependency or pod-visible file changes.
- Before release builds or Android native build validation, read `build_releases.sh` first. Do not assume the ambient shell Java is valid.
- Android builds for this repo require JDK 21 or 17. `build_releases.sh` prefers Android Studio's bundled JBR, then system JDK 21/17, and rejects JDK 25. If you must run Gradle directly, set `JAVA_HOME`/`PATH` from the same compatible JDK selection logic and set `ANDROID_HOME="$HOME/Library/Android/sdk"`.
- For TestFlight/App Store builds, use `./build_releases.sh testflight|appstore [--platform ios|android|all]` instead of raw `eas build` or raw Gradle commands so Sentry tokens, Expo/EAS behavior, Xcode PATH, and Android Java selection match the project workflow.

## iOS Simulator in Device Hub
- Target simulator: `iPhone 17` on iOS 27.3 (`D4EC47D4-CDF2-4569-9442-272A43658526`).
- Native iOS changes (`ios/`, native modules, pods, app config) require a rebuild/install:
  - `npx expo run:ios --device 'D4EC47D4-CDF2-4569-9442-272A43658526'` (or `yarn ios --device 'D4EC47D4-CDF2-4569-9442-272A43658526'`).
  - After an Expo SDK upgrade or a switch between source-built and prebuilt React Native, add `--no-build-cache` to the first rebuild to discard incompatible DerivedData.
  - This also starts Metro; that is expected for native rebuild runs.
  - Run `yarn pods` only when native dependencies or pod-visible files changed; ordinary Swift/Obj-C edits do not require it.
- To launch the installed app after JS/TS changes, start `npx expo start --dev-client` if Metro isn't already running. In another terminal, run

  ```sh
  device=D4EC47D4-CDF2-4569-9442-272A43658526
  xcrun simctl bootstatus "$device" -b
  open "$(dirname "$(xcode-select -p)")/Applications/DeviceHub.app"
  xcrun simctl launch "$device" com.alecgorge.ios.Listen-to-the-Dead
  ```

  Select **iPhone 17** under **Available** in Device Hub to see Relisten. Device Hub can reopen on a different device. If Relisten isn't installed, use the native build command above.
- Log sources:
  - Metro/bundler logs: the terminal running `expo start`.
  - iOS simulator system/app logs: `xcrun simctl spawn booted log stream --style compact --level debug`
  - For long native builds, redirect `xcodebuild` output to a logfile instead of streaming it into the thread. Example:
    `xcodebuild -workspace ios/Relisten.xcworkspace -scheme Relisten -configuration Debug -destination 'platform=iOS Simulator,id=D4EC47D4-CDF2-4569-9442-272A43658526' build > /tmp/relisten-xcodebuild.log 2>&1`
    Then inspect progress with `tail -f /tmp/relisten-xcodebuild.log` or search failures with `rg -n \"error:|\\*\\* BUILD\" /tmp/relisten-xcodebuild.log`.
  - Note: there is no iOS-simulator MCP tool for live log streaming in this environment.
