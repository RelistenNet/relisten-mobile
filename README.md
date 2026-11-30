# Relisten Mobile

This is the Relisten v6 app. It is written on top of react native, typescript, and expo. It is designed to run on both Android and iOS, including native modules for each platform to handle gapless audio playback and track management. It is currently available on both the Play Store and the Apple App Store.

### Contributing

Relisten Mobile is licensed under AGPLv3 - and we welcome contributions. If you are interested in contributing, the best way to get started is to [join our Discord](https://relisten.net/discord) and say hello in the #new-contributors channel. Here you can get help setting up the repository and figuring out what might be worthwhile to work on. In general, we graciously welcome contributions, but we also maintain some level of control over the feature-set and code quality, so it's always worth checking in with us before writing code.

To keep the code base clean, use the steps below to run locally and verify your changes. Also, before checking in code and creating Pull Requests, run `yarn lint` to make sure your new code does not throw any new `lint` errors.

React Compiler is enabled repo-wide, and compiler diagnostics are treated as hard failures. If you hit new React Compiler issues while iterating, run `npx react-compiler-healthcheck@latest` to get a repo-level inventory in addition to `yarn lint`.

Run `yarn test` for the Vitest suite, including the account and favorite-sync
invariants. To run one file, use `yarn test relisten/library/favorite_sync_invariants.test.ts`.

### Expo native module builds

Use Expo's default precompiled modules on iOS. After an Expo SDK upgrade or a
change between source and precompiled builds, use `expo run:ios --no-build-cache`
for the first rebuild so Xcode does not reuse incompatible build products.

Android builds `expo-application` 58.1.1, `expo-crypto` 58.0.6, and
`expo-haptics` 58.0.6 from source through `expo.autolinking.android.buildFromSource`
in `package.json`. Their published Android libraries use `Promise` in generated
async calls, while the installed Expo runtime expects `PromiseHandle`. Fresh
package downloads reproduce the mismatch. Other eligible Expo modules and Core's
C++ library remain precompiled.

When upgrading these three packages, recheck their precompiled async calls before
removing an exception: Application installation/update times, Crypto SHA-256,
and Haptics selection/impact. A successful build alone does not exercise those
calls.

### Running the app locally

Development builds use the production catalog API and accounts service by default, so
`yarn start` gives you real shows, playlists and sign-in with no other setup. Plays you start
are reported to production like any other listener's.

To use the servers from the sibling API repository instead, start Metro with `yarn start:local`.
It sets `EXPO_PUBLIC_RELISTEN_SERVICES=local`, which points the catalog API, sign-in and account
APIs at the local addresses below. Setting `EXPO_PUBLIC_RELISTEN_CATALOG_ORIGIN`,
`EXPO_PUBLIC_RELISTEN_AUTH_ISSUER` or `EXPO_PUBLIC_RELISTEN_ACCOUNTS_ORIGIN` still overrides a
single service either way.

#### Local account sign-in

Start the restored database and User Service from the sibling API repository for local sign-in and
favorites sync. Run the catalog API as well when testing best-effort hydration for an active favorite
whose catalog object is missing from Realm. Catalog resolver failure does not block favorite or
unfavorite synchronization.

The User Service requires the trusted local certificate. Create it once from the sibling web
repository with `pnpm setup:browser-session` before starting the service.

```bash
# Terminal 1
cd ../RelistenApi
./start-local-databases.sh
# Optional: best-effort favorite metadata hydration
dotnet run --project RelistenApi/RelistenApi.csproj

# Terminal 2
cd ../RelistenApi
dotnet run --project RelistenUserService/RelistenUserService.csproj
```

With `yarn start:local`, the iOS Simulator reaches the catalog API at `http://localhost:3823`. Account sign-in uses
`https://auth.relisten.localhost:5443`, and account APIs use
`https://accounts.relisten.localhost:5443`; the mobile client does not allow a plaintext account
origin. For an Android emulator, forward both loopback ports before starting the app:

```bash
adb reverse tcp:3823 tcp:3823
adb reverse tcp:5443 tcp:5443
```

In local Development, the Apple and Google buttons open a page of fixed test personas. The rest of
the sign-in path is real: OpenID Connect authorization code, S256 PKCE, token exchange, protected
credential storage, and the normal account API. Local sign-in needs no Apple or Google secrets.

A physical phone cannot reach the Mac through its own `localhost`. Use the configured preview
issuer for normal physical-device account testing, and point
`EXPO_PUBLIC_RELISTEN_AUTH_ISSUER`, `EXPO_PUBLIC_RELISTEN_ACCOUNTS_ORIGIN`, and
`EXPO_PUBLIC_RELISTEN_CATALOG_ORIGIN` at that environment.
A laptop tunnel works only when the User Service is also configured with the same public HTTPS
issuer, allowed hosts, and provider callbacks; changing the mobile variables alone is not
enough. Fixed development personas intentionally work only with a loopback issuer. The simulator
and emulator paths above are the default zero-secret workflow.

#### Mac + iOS Simulator

If you are on a Mac and would like to get the app running locally on iOS simulator, please:

1. Clone this repository and `cd` into it
1. Install [nodejs](https://nodejs.org/en/download) and yarn
  - We recommend installing nodejs 22 or more recent via nvm (`nvm use` to use version 22 from `.nvmrc`)
  - To install yarn: `npm install --global yarn && yarn`
2. Follow these steps https://docs.expo.dev/workflow/ios-simulator to install XCode and XCode Command Line Tools
4. Update your cocoapods: `npx pod-install` (or `yarn pods`)
3. `npx expo run:ios -d` (or `yarn ios`) and select which Simulator you would like to run on
4. You may have to hit the `r` key once the Simulator runs, it should bundle the application and render

There's some more steps - we'll update this README with more instructions as we help people onboard. If you are getting set up yourself, consider taking notes and sending a PR to improve this documentation - thanks!!

#### Mac + Android

TODO

#### Windows

TODO

### Figma

[Splash screen figma](https://www.figma.com/file/BsUI88ruljsC1DorBWVF7a/Expo-App-Icon-%26-Splash-(Community)?type=design&node-id=1-1357&mode=design&t=PXiX4Q4omvLMkFeK-11)

[Icon figma](https://www.figma.com/file/PkZxMeBWGLqp5jLdyw2eKy/iOS-%26-Android-%E2%80%93-App-Icon-Template-(Community)?type=design&node-id=1-3&mode=design&t=J1Ojo9GBnXLvrMaR-11)

### Prod builds

```bash
npx eas-cli@latest

./build_releases.sh
```
