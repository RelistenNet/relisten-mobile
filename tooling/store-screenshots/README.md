# Relisten store screenshots

Run `yarn store:review` from the mobile repo to edit an existing gallery. Open the link it prints. Nothing here uploads to either store.

On a new checkout, start with [Build a gallery from native screenshots](#build-a-gallery-from-native-screenshots). The repo keeps the plan and tools. You supply the screenshots and the licensed Stay Retro font.

## Change the headline, layout or order

Select a device and a screenshot. **Edit headline and placement** tells you which devices share the headline. For example, the Sonos shot has separate Android copy because only Apple devices offer AirPlay. The width, bottom margin, version and order apply to the selected device.

- **Download this set** exports the selected device with your edits. Upload only `artwork/` in filename order. The ZIP also includes the unused versions in `alternates/` and the unframed PNGs in `native/`.
- **Save plan** downloads edits for all devices. Until then, they live in that browser. **Use these edits for the next release** shows the render command with your dated filename. To keep the edits, replace [shots.json](shots.json) with the download, review the diff and commit it.

Use your downloaded filename wherever the examples use `relisten-shots.json`.

```sh
yarn store:render --plan ~/Downloads/relisten-shots.json
```

## Retake one screenshot

Use **Plan a retake** for the selected version. Choose **Save plan** to fill in the command for that version. Run it on a [staged device](#set-up-the-capture-devices). For example, to change the Android search results with a saved plan, run

```sh
yarn store:capture 04-search --platform android --plan ~/Downloads/relisten-shots.json
open dist/store-screenshots/takes/android/04-search.png
```

Check the performance, playback state, visible text and edges. Look for private information and overlays. The script checks for motion and required text. You decide which PNGs to use.

```sh
yarn store:render --use dist/store-screenshots/takes/android/04-search.png --plan ~/Downloads/relisten-shots.json
```

That replaces only the search capture and rebuilds the artwork and both ZIPs. Omit `--plan` from both commands to use the checked-in plan. Use `--platform ios`, `--platform ipados`, `--platform android` or `--platform all`.

## Build a gallery from native screenshots

Use an Apple silicon Mac with Xcode, Python 3.10 or newer, Node 22 and Yarn. Run `yarn` in the repo root. Put a link to `Stay Retro.otf` in `dist/store-screenshots/` or install it in `~/Library/Fonts/`. If you set `STAY_RETRO_FONT` to its full path instead, keep it set for both rendering and review.

**If you have a complete set of captures**, point `--use` at the parent folder of `ios/`, `ipados/` and `android/`. Use the stable [capture IDs](shots.json) as filenames, including alternates. For example, Android's eighth shot is `android/10-sonos.png`. The ZIPs use store positions, so their filenames can differ.

```sh
yarn store:render --use /path/to/raw
yarn store:review
```

**To take a new set**, [prepare the devices](#set-up-the-capture-devices), then run

```sh
yarn store:sonos all
yarn store:capture all --platform all
open dist/store-screenshots/takes
```

Review the 40 PNGs, including alternates. To replace the whole gallery, run `yarn store:render --use dist/store-screenshots/takes`. For one complete device set, pass its folder instead. A render without `--use` reuses the approved captures in `dist/store-screenshots/public/`. That folder also holds the iOS and Android ZIPs.

For the older five numbered inputs, see [the original generator](numbered-inputs.md).

## Set up the capture devices

Use dedicated, signed-out devices with a compatible Relisten release build pointed at production. Finish onboarding and dismiss prompts. Use English and the default display scale. The script changes playback and history on the devices you select. It never creates or clones a simulator or emulator.

- **Apple simulators** need the RocketSim CLI and the software keyboard. Use an iPhone 17 named `Relisten 7 Camera C`, an iPhone 17 Pro Max named `Relisten 7 Store Max` for Offline and Sonos, and a landscape 13-inch iPad Pro named `Relisten 7 Store iPad`. Override the names with `RELISTEN_IOS_SIMULATOR`, `RELISTEN_MAX_SIMULATOR` and `RELISTEN_IPADOS_SIMULATOR`. Each accepts a name or UDID. Select Tame Boom for the equalizer. On iPad, open the sidebar and player. Stage five playlists, eight favorite artists and at least three recent shows.
- **Android emulator** needs `adb` and an arm64 AVD named `Relisten_7_Store` at 1080 × 2400, 420 dpi. Start with Wi-Fi on and airplane mode off. The runner uses port 5580 and stops the emulator only if it started it.
- **Local playlists** use Phish’s November 17, 1997 Denver show. Put “Tweezer” and “Ghost” in **Favorite jams** and the whole show in **Fall 97**. In **Fall 97**, give “Tweezer” the note “Tweezer opener. Leave it on through Reba.” Give “Ghost” the note “Start at 8:00 and follow Mike on bass.” Check that tapping 8:00 starts playback there.
- **Offline show** needs all 12 tracks of the Phish.in Denver recording downloaded on the Max, iPad and Android. Filter My Library to downloads. Apple simulators use Relisten’s Always Offline Mode. Android uses airplane mode with Wi-Fi off.
- **Sonos rooms** come from [a sample household](sonos/household.ts). Build it with `yarn store:sonos ios` for both Apple devices or `yarn store:sonos android` for Android. The latter needs the Android SDK and JDK 17 or 21. Rebuild when the app or sample changes. The build uses tracked files from this checkout and a temporary copy of `node_modules/` on APFS. Leave several GB free while it runs. The runner temporarily installs a second app on the same device. On iPad it copies the signed-out library database to populate the sidebar. Music comes from the production catalog. No speaker or Sonos login is needed.

## Change what the script captures

In [shots.json](shots.json), `instructions` tell the reviewer what to look for. The driver uses `url` or `query` to navigate and looks for each phrase in `expect`. If you change songs, check the controls in [the route](retake.py) and the [Apple](apple_camera.py) or [Android](android_camera.py) driver too. For instance, `03-offline` selects Denver from downloads even if you edit the link.

`position` gives the one-based store order per device and `chosen` selects a version. Keep the array in capture order. On iPad, `08-notes` cues “Ghost” before `07-clip` and `09-eq`. For an individual retake, cue it first.

To capture a screen you staged by hand, run `python3 tooling/store-screenshots/capture.py 07-clip --ios UDID`. Substitute `--ipados UDID` or `--android SERIAL` for the other devices. This command also accepts `--plan` and runs the same still checks.

## Recover from a failed run and reclaim space

- **A shot failed.** Inspect the reported `.unchecked.png` if present. The batch continues. Retry the listed IDs. For example, run `yarn store:capture 10-sonos --platform ipados` to retry just the iPad picker. To use the whole batch after those retries, review and pass the original batch folder to `--use`. A directory must be complete. Pass individual PNGs to replace only those shots.
- **A run stopped.** Check the device’s offline setting before restarting. The runner removes the temporary Sonos app on exit. After a force quit, a retry prints the exact uninstall command if the sample remains. If a build or render reports a leftover directory, first confirm the process has stopped. Remove only the named `sonos/.building` or `.rendering` directory.
- **You need the space back.** Under `dist/store-screenshots/`, `takes/` holds one pending capture per device and ID. Retrying replaces it. Delete `takes/` after rendering or backing up the captures you want. Delete `sonos/` when you no longer need the sample builds. Leave the staged devices in place. Their downloads and playlists belong to the regular app. Keep `public/` or a separate copy of your native screenshots if you want to render again without recapturing.
