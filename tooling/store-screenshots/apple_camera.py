"""Navigate the signed-out Relisten store simulators with RocketSim."""

import json
import os
import re
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from capture import Camera, run
from store_plan import MAX_SIZE, native_size

SIMULATORS = {
    "ios": "Relisten 7 Camera C",
    "max": "Relisten 7 Store Max",
    "ipados": "Relisten 7 Store iPad",
}


def simulator(key):
    name = os.getenv(f"RELISTEN_{key.upper()}_SIMULATOR", SIMULATORS[key])
    devices = json.loads(
        run("xcrun", "simctl", "list", "devices", "available", "--json")
    )
    matches = [
        d["udid"]
        for runtime in devices["devices"].values()
        for d in runtime
        if name in (d["name"], d["udid"])
    ]
    if len(matches) != 1:
        raise RuntimeError(
            f"Expected one simulator named {name}, found {len(matches)}."
        )
    return matches[0]


class Apple(Camera):
    def __init__(self, platform, check, key, pending):
        self.large_phone = native_size(platform, key) == MAX_SIZE
        super().__init__(
            platform, simulator("max" if self.large_phone else platform), check, pending
        )
        if self.large_phone:
            self.size = list(map(str, MAX_SIZE))
        self.tablet = platform == "ipados"
        run("xcrun", "simctl", "bootstatus", self.serial, "-b", timeout=150)
        self.status_bar()

    def rocket(self, *args):
        return run("rocketsim", *map(str, args), "--udid", self.serial)

    def status_bar(self, offline=False):
        base = ["xcrun", "simctl", "status_bar", self.serial]
        run(*base, "clear")
        radio = (
            ["--dataNetwork", "hide", "--cellularMode", "notSupported"]
            if offline
            else [
                "--dataNetwork",
                "wifi",
                "--wifiMode",
                "active",
                "--wifiBars",
                "3",
                "--cellularMode",
                "active",
                "--cellularBars",
                "4",
            ]
        )
        run(
            *base,
            "override",
            "--time",
            "9:41",
            "--batteryLevel",
            "100",
            "--batteryState",
            "discharging",
            *radio,
        )

    def launch(self):
        run(
            "xcrun",
            "simctl",
            "launch",
            "--terminate-running-process",
            self.serial,
            self.app,
        )
        time.sleep(3)
        self.wait("Explore")
        if self.tablet and not self.visible("Hide sidebar"):
            self.tap("Show sidebar")
            self.wait("Hide sidebar")

    def frame_library(self):
        # The sidebar is a separate scroll view. Show its playlists,
        # favorites and history together before presenting any sheet.
        if self.tablet:
            self.swipe("149,760", "149,636", 1.05)

    def open(self, url):
        super().open(url)
        self.frame_library()

    def wait(self, label):
        if not self.visible(label, 18):
            raise RuntimeError(f"Could not find {label} on {self.platform}.")

    def visible(self, label, seconds=2):
        try:
            self.rocket("wait", "element", "--label", label, "--timeout", seconds)
        except subprocess.CalledProcessError as e:
            if "wait_timeout" in e.stdout + e.stderr:
                return False
            raise
        return True

    def tap(self, label):
        self.wait(label)
        self.rocket(
            "interact", "tap", "--screen", "latest", "--label", label, "--index", 1
        )
        time.sleep(0.55)

    def point(self, x, y):
        self.rocket("interact", "tap", x, y)
        time.sleep(0.55)

    def control(self, *, phone, tablet):
        self.point(*(tablet if self.tablet else phone))

    def swipe(self, start, end, seconds):
        self.rocket(
            "interact", "swipe", "--from", start, "--to", end, "--duration", seconds
        )
        time.sleep(0.85)

    def text(self, value):
        self.rocket("interact", "type", value)
        time.sleep(0.5)

    def pause(self):
        if self.visible("Pause"):
            self.tap("Pause")

    def library(self):
        if self.tablet:
            # Favorites also include “My Library” in their accessibility labels.
            # The download route arrives from Settings on page two of the tab bar.
            self.point(515, 54)
            self.frame_library()
        elif self.large_phone:
            self.point(143, 899)
        else:
            self.point(135, 817)
        self.wait("My Library")

    def settings(self):
        if self.tablet:
            self.tap("Next Page")
            self.point(795, 55)
        else:
            self.point(369, 902)
        self.wait("Always Offline Mode")

    def signed_out_settings(self):
        self.settings()
        self.wait("Sign in to Relisten")

    def switch_state(self):
        # Sample the left end of the track, away from the switch's thumb when on.
        coords = ("1900", "1052") if self.tablet else ("1146", "1546")
        with TemporaryDirectory() as tmp:
            image = Path(tmp) / "settings.png"
            self.snap(image)
            return run(self.check, image, *self.size, "--switch", *coords)

    def set_offline(self, enabled):
        desired = "on" if enabled else "off"
        if self.switch_state() == desired:
            return
        left, right = ("956,526", "989,526") if self.tablet else ("380,516", "415,516")
        self.swipe(left if enabled else right, right if enabled else left, 0.36)
        if self.switch_state() != desired:
            raise RuntimeError(f"Couldn't turn Always Offline Mode {desired}.")

    @contextmanager
    def offline(self):
        # The simulator has no airplane setting. Relisten enforces downloaded
        # playback. Clearing the radio indicators is cosmetic only.
        self.signed_out_settings()
        restore = self.switch_state() == "off"
        try:
            if restore:
                self.set_offline(True)
            self.status_bar(offline=True)
            yield
        finally:
            try:
                if restore:
                    self.launch()
                    self.settings()
                    self.set_offline(False)
            finally:
                self.status_bar()

    def play_download(self):
        self.library()
        if not self.visible("Show all of My Library"):
            self.tap("Show downloaded only")
        self.tap("1997-11-17, Downloaded")
        self.wait("Switch Source")
        self.control(phone=(105, 551), tablet=(390, 575))
        time.sleep(1)
        if self.tablet:
            self.swipe("480,784", "480,304", 0.67)
            self.swipe("334,417", "334,461", 0.66)
            self.point(1209, 377)
        else:
            self.swipe("200,737", "200,401", 0.67)
            self.swipe("177,389", "177,470", 0.6)
            self.wait("Offline. You can stream downloaded tracks")
        self.wait("Pause Tweezer")

    def player(self):
        if self.tablet:
            self.swipe("511,841", "511,215", 0.46)
            self.point(382, 615)  # Rebuild the queue from Scarlet before seeking.
            self.point(1177, 377)
            self.point(492, 12)
        else:
            self.tap("Open player for Scarlet")
            self.point(177, 430)
        self.wait("Pause")

    def taper_notes(self):
        if self.tablet:
            # Cue the rest of the set and scroll past the taper's email.
            self.tap("Funkytown, 4:45")
            self.swipe("545,785", "545,447", 1.0)
        else:
            self.tap("Open player for Funkytown")
        self.wait("Pause")

    def prepare_output(self, url):
        super().open(url)
        # A new URL scheme can show the simulator's Open in Relisten prompt.
        if self.visible("Cancel", 1) and self.visible("Open", 1):
            self.control(phone=(292, 512), tablet=(762, 527))
        self.wait("Switch Source")
        if self.tablet:
            self.frame_library()
            self.player()
        else:
            # On a fresh install the bottom bar mounts after queue restoration.
            time.sleep(2)
            self.launch()
            if self.visible("Play Scarlet"):
                self.tap("Play Scarlet")
            self.tap("Open player for Scarlet")

    def search(self, query):
        self.control(phone=(274, 816), tablet=(770, 53))
        self.control(phone=(125, 133), tablet=(984, 56))
        self.text(query)
        time.sleep(1.6)
        self.control(phone=(350, 780), tablet=(1311, 800))
        self.frame_library()

    def choose_finder_song(self, song):
        self.wait("Search Include a song")
        self.text(song)
        # The iPad player can also contain "Tweezer,". Only the picker's
        # button includes the song's current show count.
        pattern = rf"\|button\|({re.escape(song)}, [0-9,]+ shows?)\|"
        for _ in range(5):
            controls = self.rocket("elements", "--agent", "--agent-mode", "act")
            if match := re.search(pattern, controls, re.IGNORECASE):
                self.tap(match[1])
                return
            time.sleep(0.6)
        raise RuntimeError(f"Could not find {song} in the Phish picker.")

    def select_tracks(self, open_sheet):
        self.wait("Select tracks to add")
        self.control(phone=(305, 85), tablet=(924, 55))
        if self.tablet:
            self.swipe("520,834", "520,196", 0.46)
            self.swipe("520,410", "520,449", 0.7)
        else:
            self.swipe("171,709", "171,130", 0.4)
        for track in ["14, Scarlet", "15, Fire", "20, Morning Dew"]:
            self.tap(track)
        self.wait("Add 3 to Playlist")
        if open_sheet:
            self.tap("Add 3 to Playlist")

    def queue(self):
        if self.tablet:
            self.tap("Shuffle")
            time.sleep(1)
            self.point(1341, 885)
        else:
            self.tap("Shuffle")
            self.tap("Open player for")
            self.point(356, 742)

    def scroll_queue(self):
        if self.tablet:
            self.swipe("1117,896", "1117,530", 0.84)
        else:
            self.swipe("146,745", "146,449", 0.76)

    def open_playlist(self, name):
        if self.tablet:
            self.frame_library()
            self.tap(name)
        else:
            self.library()
            self.tap(name + ",")

    def trim(self):
        self.open_playlist("Favorite jams")
        self.tap("Actions for Ghost")
        self.tap("Trim")
        self.tap("Start time")
        self.text("8:00")
        self.tap("End time")
        self.text("18:30")
        self.control(phone=(346, 778), tablet=(1310, 798))

    def equalizer(self):
        if self.tablet:
            self.frame_library()
            self.tap("Open Audio Equalizer")
        else:
            self.tap("Open player for")
            self.point(201, 584)
        self.wait("Audio Equalizer")

    def explore(self, section):
        self.control(phone=(206, 816), tablet=(680, 54))
        self.tap("See all " + section)
        self.frame_library()
