"""Navigate the dedicated Android review emulator, using visible control names."""

import os
import re
import shlex
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path
from xml.etree import ElementTree

from capture import ANDROID_APP, Camera, run

SERIAL = "emulator-5580"
AVD = "Relisten_7_Store"
SDK = Path(os.environ.get("ANDROID_HOME", Path.home() / "Library/Android/sdk"))


@contextmanager
def store_emulator():
    """Start the store AVD when needed. Leave existing emulator sessions alone."""
    devices = run("adb", "devices").splitlines()[1:]
    if any(line.startswith(SERIAL + "\t") for line in devices):
        yield
        return

    command = [
        SDK / "emulator/emulator",
        "-avd",
        AVD,
        "-port",
        SERIAL.split("-")[1],
        "-no-window",
        "-no-audio",
        "-no-boot-anim",
        "-gpu",
        "auto",
    ]
    emulator = subprocess.Popen(command, stdout=subprocess.DEVNULL)
    try:
        run("adb", "-s", SERIAL, "wait-for-device", timeout=90)
        for _ in range(60):
            if emulator.poll() is not None:
                raise RuntimeError(f"{AVD} stopped during startup.")
            if (
                run("adb", "-s", SERIAL, "shell", "getprop", "sys.boot_completed")
                == "1"
            ):
                break
            time.sleep(1)
        else:
            raise RuntimeError(f"{AVD} did not finish starting.")
        time.sleep(3)
        yield
    finally:
        if emulator.poll() is None:
            emulator.terminate()
            emulator.wait(timeout=45)


class Android(Camera):
    def __init__(self, check, pending):
        super().__init__("android", SERIAL, check, pending)
        if self.adb("emu", "avd", "name").partition("\n")[0] != AVD:
            raise RuntimeError(f"Expected {AVD} at {SERIAL}.")
        self.status_bar()

    def shell(self, *args):
        return self.adb("shell", *map(str, args))

    def demo(self, command, *args):
        self.shell(
            "am",
            "broadcast",
            "-a",
            "com.android.systemui.demo",
            "-e",
            "command",
            command,
            *args,
        )

    def status_bar(self):
        self.shell("settings", "put", "global", "sysui_demo_allowed", "1")
        self.demo("enter")
        self.demo("clock", "-e", "hhmm", "0941")
        self.demo(
            "network", "-e", "wifi", "show", "-e", "level", "4", "-e", "fully", "true"
        )
        self.demo("battery", "-e", "level", "100", "-e", "plugged", "false")

    def launch(self):
        self.shell("am", "force-stop", self.app)
        self.shell("am", "start", "-n", self.app + "/" + ANDROID_APP + ".MainActivity")
        time.sleep(3)

    def point(self, x, y):
        self.shell("input", "tap", x, y)
        time.sleep(0.55)

    def swipe(self, x1, y1, x2, y2, millis):
        self.shell("input", "swipe", x1, y1, x2, y2, millis)
        time.sleep(0.9)

    def text(self, value):
        # adb shell interprets its arguments a second time on the device.
        if not re.fullmatch(r"[a-zA-Z0-9 :.,'-]+", value):
            raise ValueError(
                "Use plain text for adb input, or stage this search manually."
            )
        self.shell("input", "text", shlex.quote(value.replace(" ", "%s")))

    def controls(self):
        path = "/sdcard/relisten-store.xml"
        # A failed dump can leave its old UI tree at the requested path.
        self.shell("rm", "-f", path)
        try:
            self.shell("uiautomator", "dump", path)
            root = ElementTree.fromstring(self.adb("exec-out", "cat", path))
        except ElementTree.ParseError as error:
            raise RuntimeError(
                "Android couldn't read the current controls. Let the screen settle and retry."
            ) from error
        finally:
            self.shell("rm", "-f", path)
        for node in root.iter("node"):
            if node.get("package") != self.app:
                continue
            name = node.get("content-desc") or node.get("text")
            if not name:
                continue
            x1, y1, x2, y2 = map(int, re.findall(r"-?\d+", node.get("bounds")))
            yield name, ((x1 + x2) // 2, (y1 + y2) // 2)

    def wait(self, label):
        deadline = time.monotonic() + 18
        while time.monotonic() < deadline:
            for name, point in self.controls():
                if name.casefold().startswith(label.casefold()):
                    return point
            time.sleep(0.6)
        raise RuntimeError(f"Can't see {label} on Android.")

    def tap(self, label):
        self.point(*self.wait(label))

    def wait_for_playback(self):
        # Animated progress bars can keep UIAutomator waiting for an idle window.
        for _ in range(10):
            session = self.shell("dumpsys", "media_session")
            for record in session.split("package="):
                if record.startswith(self.app + "\n") and "state=PLAYING(" in record:
                    return
            time.sleep(0.55)
        raise RuntimeError("Relisten did not start playback.")

    def pause(self):
        self.shell("input", "keyevent", "KEYCODE_MEDIA_PAUSE")

    def airplane_mode(self):
        return self.shell("cmd", "connectivity", "airplane-mode") == "enabled"

    def wifi_enabled(self):
        return "enabled" in self.shell("cmd", "wifi", "status").partition("\n")[0]

    @contextmanager
    def offline(self):
        if self.airplane_mode() or not self.wifi_enabled():
            raise RuntimeError(
                "Start the store emulator online with Wi-Fi enabled and airplane mode off."
            )
        self.demo("exit")
        try:
            self.shell("cmd", "connectivity", "airplane-mode", "enable")
            self.shell("svc", "wifi", "disable")
            time.sleep(2)
            if not self.airplane_mode() or self.wifi_enabled():
                raise RuntimeError("Airplane mode or Wi-Fi did not change.")
            yield
        finally:
            try:
                self.shell("cmd", "connectivity", "airplane-mode", "disable")
            finally:
                self.shell("svc", "wifi", "enable")
                time.sleep(3)
                self.status_bar()

    def player(self):
        self.wait_for_playback()
        self.point(518, 2060)
        time.sleep(1)  # Let the full player settle before seeking into Scarlet.
        self.point(490, 998)
        time.sleep(1)

    def taper_notes(self):
        self.wait_for_playback()
        self.point(518, 2060)

    def prepare_output(self, url):
        self.open(url)
        self.wait_for_playback()
        time.sleep(2)
        self.launch()
        self.point(491, 2056)

    def search(self, query):
        self.point(755, 2260)
        self.point(1013, 134)
        self.text(query)
        time.sleep(3)
        self.shell("input", "keyevent", "KEYCODE_BACK")

    def library(self):
        self.point(332, 2269)

    def play_download(self):
        self.library()
        self.tap("1997-11-17, Downloaded")
        self.point(330, 1403)  # First track, even when the saved queue starts with it.
        self.swipe(540, 1820, 540, 1120, 700)
        self.swipe(560, 1612, 560, 1300, 610)
        self.wait_for_playback()

    def choose_finder_song(self, song):
        self.text(song)
        self.tap(song + ",")

    def select_tracks(self, open_sheet):
        self.tap("Select tracks to add")
        self.swipe(517, 1843, 519, 371, 340)
        for track in ["14, Scarlet", "15, Fire", "20, Morning Dew"]:
            self.tap(track)
        add = self.wait("Add to Playlist, 3")
        if open_sheet:
            self.point(*add)

    def queue(self):
        self.tap("Shuffle")
        self.wait_for_playback()
        self.point(457, 2053)
        time.sleep(1.3)
        self.point(989, 2019)

    def scroll_queue(self):
        self.swipe(373, 2025, 373, 1125, 790)

    def open_playlist(self, name):
        self.library()
        self.tap(name + ",")

    def trim(self):
        self.open_playlist("Favorite jams")
        self.tap("Actions for Ghost")
        self.tap("Trim")
        for y, value in [(754, "8:00"), (1118, "18:30")]:
            self.point(375, y)
            self.shell("input", "keycombination", "113", "29")
            self.text(value)
        self.shell("input", "keyevent", "KEYCODE_BACK")

    def explore(self, section):
        self.point(535, 2264)
        self.tap("See all " + section)
