# Relisten on the Expo 59 beta

Ship a new binary. Build 7005 uses [Expo Modules 2.0](https://docs.expo.dev/modules/v2/migrate/from-v1/) for the player. Its JavaScript expects the new native event interface. Keep updates for SDK 58 build 7004 on its own runtime.

If stable SDK 59 is available by release time, upgrade the beta and repeat these checks on the actual candidate.

## Before rollout

- **Play through a transition.** On each platform, restore a saved queue, play, seek, skip from the lock screen and pause. Block rollout if the mini player stays busy while audio advances, shows the previous track or loses the queue. Check Cast, Sonos, Android Auto and CarPlay on hardware.
- **Check layout and resumption.** Rotate Android during playback, resize the window, open a track menu and return from the background. Check system bar insets and the menu anchor. A media key with no active session should leave the service stopped.
- **Inspect the release bundle.** Confirm it contains `proguard.map` and check all three [DEX optimization metrics](https://developer.android.com/google/play/vitals/code-optimization) in Play after upload.

## During staged rollout

Compare the new version with **6.1.4 (6047)** in Play once both have traffic. Split slow warm starts by Android version and RAM, especially Android 16 and 3–4 GB devices. Check for `ShadowNodeProxy.setStyleSize` in pre-draw ANRs. Closed Android row menus no longer mount Compose views. A drop in those stacks would support that diagnosis.

Pause expansion for reproducible startup or playback failures, or sustained increases in user-perceived crashes or ANRs. The overall 28-day rate will still include older builds.

## What the upgrade buys us

[React Native 0.89](https://reactnative.dev/blog/2026/12/09/react-native-0.89) caches Android text layout and reduces touch and scroll work. [Reanimated 4.8.1](https://github.com/software-mansion/react-native-reanimated/releases/tag/4.8.1) fixes Android transition freezes. [FlashList 2.3.3](https://github.com/Shopify/flash-list/releases/tag/v2.3.3) fixes blank rows during fast scrolling with short draw distances. Test rapid navigation and scrolling on long setlists.

Relisten uses `useAppState` for live listener polling and favorites sync. Check that both resume after backgrounding. The player uses the new module API for methods and events. Keep the iOS spectrum and volume views on their existing registration while native view support is experimental.

## What to try next

- **Measure stalls.** Use Perfetto and Sentry first. Consider [Expo Observe](https://expo.dev/changelog/sdk-59-beta) if we still lack foreground ANR stacks or long-task timing.
- **Prototype a Show Finder shortcut.** Start with an iOS App Intent that opens search. Test background launch without the full Realm and CarPlay startup path before returning results directly.
- **Keep one media session.** Relisten already routes system controls to local and remote playback. Adding a second session could send commands to the wrong player.
