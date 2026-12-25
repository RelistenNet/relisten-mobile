"""Navigate the staged Relisten devices and keep native stills in takes/ for review."""

import argparse
import shlex
import signal
import subprocess
import time
from contextlib import nullcontext
from pathlib import Path
from tempfile import TemporaryDirectory

from android_camera import Android, store_emulator
from apple_camera import Apple
from capture import TAKES, checker, device_session, pending_take
from sample_rooms import sample_rooms
from store_plan import DEVICES, load_plan, variants


def capture_playing(camera, shot):
    try:
        if shot["id"] == "08-notes":
            camera.open_playlist("Fall 97")
            camera.tap("8:00")
        else:
            camera.open(shot["url"])
            if shot["id"] == "01-footnotes":
                camera.taper_notes()
            elif shot["id"] == "01-show":
                camera.player()
            elif shot["id"] == "06-queue":
                camera.queue()
        time.sleep(1)
        camera.capture(
            shot, advance=camera.scroll_queue if shot["id"] == "06-queue" else None
        )
    finally:
        camera.pause()


def capture_download(camera, shot):
    with camera.offline():
        try:
            camera.play_download()
            camera.capture(shot)
        finally:
            camera.pause()


def show_finder(camera, shot):
    song = shot["query"]
    tablet = camera.platform == "ipados"
    camera.tap("Phish" if tablet else "Phish,")
    camera.tap("Show Finder")
    search_performances(camera, song)
    if tablet:
        camera.frame_library()
    if dates := shot.get("showDates"):
        select_performances(camera, dates)
    else:
        # The sort title updates before the matching shows arrive.
        camera.wait("Select tracks")


def search_performances(camera, song):
    # Discard filters from the last query without deleting other recent searches.
    camera.tap("Recent searches")
    camera.tap("Start a new search")
    camera.tap("Include song")
    camera.choose_finder_song(song)
    camera.tap("Edit " + song)
    set_finder_limits(camera)
    camera.wait(f"Edit {song}, Set 2, 20+ min")
    # Wait for the filtered list before changing the sort. The chips update
    # immediately, even while the previous request is still in flight.
    camera.wait("Select tracks")
    camera.tap("Sort: Newest")
    camera.tap(f"Longest {song} Set 2")


def set_finder_limits(camera):
    if camera.platform == "android":
        camera.tap("2")
    else:
        # A label search for "2" also matches dates behind the sheet.
        camera.control(phone=(129, 339), tablet=(524, 432))
    camera.tap("Min minutes")
    camera.text("20")
    camera.tap("Apply")
    if camera.platform == "ipados" and camera.visible("Song filters", 1):
        # The first tap can dismiss just the iPad keyboard.
        camera.tap("Apply")


def select_performances(camera, dates):
    # Berkeley and the next result both have a track 12. Select by date
    # and confirm that each show contributed exactly one track.
    camera.wait(dates[0])
    camera.tap("Select tracks")
    for date in dates:
        camera.tap(date)
    count = len(dates)
    if camera.platform == "android":
        camera.wait(f"Add to Playlist, {count}")
    else:
        camera.wait(f"Add {count} to Playlist")


def capture_sonos(camera, shot):
    with sample_rooms(camera) as sample:
        sample.launch()
        sample.prepare_output(shot["url"])
        sample.tap("Play on, playing through Living Room")
        if sample.platform != "android":
            # Keep the Apple destinations visible, including the tablet label.
            device = "This iPad" if sample.tablet else "This iPhone"
            shot = {**shot, "expect": [*shot["expect"], device, "AirPlay"]}
        sample.capture(shot)


def retake(camera, shot):
    if (
        shot["id"] == "03-offline"
        and shot["url"]
        != "relisten://phish/1997/11/17?source=83c1b3cf-2202-c35b-2fab-4203c07a4919"
    ):
        raise ValueError(
            "The offline route plays the Denver download. For another recording, "
            "stage the download and use capture.py with your saved plan."
        )
    if shot["id"] == "10-sonos":
        return capture_sonos(camera, shot)
    # A cold launch clears any unsaved selection or trim from the previous take.
    camera.launch()
    key = shot["id"]
    if key in {"01-show", "01-setlist", "01-footnotes", "06-queue", "08-notes"}:
        return capture_playing(camera, shot)
    if key == "03-offline":
        return capture_download(camera, shot)
    if key == "02-mix":
        camera.open(shot["url"])
    elif key == "04-search":
        camera.search(shot["query"])
    elif key in {"05-results", "05-finder"}:
        show_finder(camera, shot)
    elif key in {"05-build", "06-shuffle"}:
        camera.open(shot["url"])
        camera.select_tracks(open_sheet=key == "06-shuffle")
    elif key == "07-clip":
        camera.trim()
    elif key == "09-eq":
        camera.equalizer()
    elif key in {"10-explore", "10-today"}:
        camera.explore("Live" if key == "10-explore" else "Today in History")
    else:
        raise ValueError(f"No route to {key}")
    camera.capture(shot)


def jobs(groups, slot, platform):
    # Use capture order even when someone reorders the gallery. Tapping the
    # note cues Ghost in the iPad player for the trim and equalizer shots.
    platforms = DEVICES if platform == "all" else [platform]
    selected = {p: [] for p in platforms}
    for shot, systems in variants(groups):
        if slot not in ("all", shot["id"]):
            continue
        for p, shots in selected.items():
            if p in systems:
                shots.append(shot)
    # Save the Guster alternate for last so the Cornell player stays
    # visible under the Dead playlist and global search.
    for shots in selected.values():
        shots.sort(key=lambda shot: shot["id"] == "01-footnotes")
    return {p: shots for p, shots in selected.items() if shots}


def render_command(args, selected):
    if args.slot == "all":
        paths = [TAKES if args.platform == "all" else TAKES / args.platform]
    else:
        paths = [TAKES / p / (args.slot + ".png") for p in selected]
    command = ["yarn", "store:render", "--use", *map(str, paths)]
    if args.plan:
        command.extend(["--plan", str(args.plan)])
    return shlex.join(command)


def record_device(platform, shots, check):
    failures = []
    for shot in shots:
        name = f"{platform} {shot['id']}"
        print(name, shot["instructions"], flush=True)
        try:
            with pending_take(platform, shot["id"]) as file:
                camera = (
                    Android(check, file)
                    if platform == "android"
                    else Apple(platform, check, shot["id"], file)
                )
                retake(camera, shot)
        except subprocess.CalledProcessError as e:
            print((e.stderr or e.stdout or str(e)).strip()[-480:], flush=True)
            failures.append(name)
        except (RuntimeError, subprocess.TimeoutExpired, ValueError, OSError) as e:
            print(e, flush=True)
            failures.append(name)
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "slot", help="A capture ID or all for every version, including alternates."
    )
    parser.add_argument("--platform", choices=[*DEVICES, "all"], default="ios")
    parser.add_argument("--plan", type=Path, help="A complete plan saved in Screens.")
    args = parser.parse_args()
    try:
        selected = jobs(load_plan(args.plan), args.slot, args.platform)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    if not selected:
        parser.error(f"No {args.platform} capture for {args.slot}.")

    failures = []
    with TemporaryDirectory() as tmp:
        check = checker(tmp)
        for platform, shots in selected.items():
            with (
                device_session(platform),
                store_emulator() if platform == "android" else nullcontext(),
            ):
                failures.extend(record_device(platform, shots, check))
    command = render_command(args, selected)
    if failures:
        raise SystemExit(
            "Retry after checking the device or private take: "
            + ", ".join(failures)
            + "\nAfter retrying and reviewing the entire selection, use this command "
            "to include the other successful takes:\n" + command
        )
    print("After reviewing these takes, include them with\n" + command)


def interrupted(signum, frame):
    # Unwind the offline, temporary app and emulator contexts on termination.
    raise SystemExit(128 + signum)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, interrupted)
    main()
