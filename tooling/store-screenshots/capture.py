"""Save a native still for private review. No take goes straight to the gallery."""

import argparse
import fcntl
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from store_plan import (
    DEVICES,
    ROOT,
    TOOLS,
    load_plan,
    native_size,
    validate_link,
    variants,
)

TAKES = ROOT / "takes"
ANDROID_APP = "net.relisten.android"
IOS_APP = "com.alecgorge.ios.Listen-to-the-Dead"

# Recoverable checker results shared with check.swift.
SCREEN_MOVING = 2
QUEUE_TRACKS_MISSING = 3


def run(*args, timeout=30):
    return subprocess.run(
        args, check=True, capture_output=True, text=True, timeout=timeout
    ).stdout.strip()


def checker(tmp):
    executable = Path(tmp) / "check"
    run("swiftc", TOOLS / "check.swift", "-o", executable, timeout=90)
    return executable


@contextmanager
def device_session(platform):
    # Another driver could change the screen between navigation and OCR.
    ROOT.mkdir(parents=True, exist_ok=True)
    with (ROOT / f".{platform}.lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit(f"A {platform} capture is already running.") from None
        yield


@contextmanager
def pending_take(platform, key):
    folder = TAKES / platform
    folder.mkdir(parents=True, exist_ok=True)
    ready = folder / f"{key}.png"
    pending = folder / f"{key}.unchecked.png"
    # Retrying a route invalidates its earlier unapproved take. Only expose a
    # new candidate after all checks and device cleanup succeed.
    ready.unlink(missing_ok=True)
    pending.unlink(missing_ok=True)
    yield pending
    pending.replace(ready)
    print(f"Review {ready}", flush=True)


class Camera:
    def __init__(self, platform, serial, check, pending):
        self.app = ANDROID_APP if platform == "android" else IOS_APP
        self.scheme = "relisten"
        self.platform = platform
        self.serial = serial
        self.check = check
        self.pending = pending
        self.size = list(map(str, DEVICES[platform]["screen"][2:]))

    def adb(self, *command):
        return run("adb", "-s", self.serial, *command)

    def open(self, url):
        validate_link(url)
        if self.platform == "android":
            self.adb(
                "shell",
                "am",
                "start",
                "-a",
                "android.intent.action.VIEW",
                "-d",
                url,
                self.app,
            )
        else:
            run(
                "xcrun",
                "simctl",
                "openurl",
                self.serial,
                url.replace("relisten:", self.scheme + ":", 1),
            )
        time.sleep(3)

    def snap(self, file):
        if self.platform == "android":
            with file.open("wb") as out:
                subprocess.run(
                    ["adb", "-s", self.serial, "exec-out", "screencap", "-p"],
                    stdout=out,
                    check=True,
                    timeout=20,
                )
        else:
            run("xcrun", "simctl", "io", self.serial, "screenshot", file)

    def check_still(self, file, shot):
        # A moving list is safe to retry. A privacy or dimension warning is not.
        required = [*shot["expect"], *shot.get("showDates", [])]
        time.sleep(1.1)
        with TemporaryDirectory() as tmp:
            prior = Path(tmp) / "previous.png"
            self.snap(prior)
            for _ in range(7):
                time.sleep(0.7)
                self.snap(file)
                result = subprocess.run(
                    [self.check, file, *self.size, prior, shot["id"], *required],
                    check=False,
                    capture_output=True,
                    text=True,
                    timeout=90,
                )
                if result.returncode != SCREEN_MOVING:
                    return result
                prior.write_bytes(file.read_bytes())
            return result

    def capture(self, shot, advance=None):
        file = self.pending
        result = self.check_still(file, shot)
        # Shuffle changes where the linked run lands. Search ahead only for
        # this variant, and only after the queue itself has been recognized.
        if advance:
            for _ in range(7):
                if result.returncode != QUEUE_TRACKS_MISSING:
                    break
                advance()
                result = self.check_still(file, shot)
        if result.returncode:
            raise RuntimeError(f"{result.stderr.strip()} Inspect {file}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("slot")
    devices = parser.add_mutually_exclusive_group(required=True)
    for platform in DEVICES:
        devices.add_argument(
            "--" + platform, metavar="SERIAL" if platform == "android" else "UDID"
        )
    parser.add_argument(
        "--open",
        action="store_true",
        help="Open the configured catalog link before manual staging.",
    )
    parser.add_argument("--plan", type=Path)
    args = parser.parse_args()
    platform = next(key for key in DEVICES if getattr(args, key))
    choices = {
        s["id"]: s
        for s, systems in variants(load_plan(args.plan))
        if platform in systems
    }
    if args.slot not in choices:
        parser.error(f"Choose a {platform} capture from {', '.join(choices)}.")
    shot = choices[args.slot]
    print(shot["instructions"], flush=True)
    with (
        device_session(platform),
        TemporaryDirectory() as tmp,
        pending_take(platform, shot["id"]) as pending,
    ):
        camera = Camera(platform, getattr(args, platform), checker(tmp), pending)
        camera.size = list(map(str, native_size(platform, args.slot)))
        if args.open:
            if not shot.get("url"):
                parser.error(
                    "This capture has no catalog link. Stage it in the app first."
                )
            camera.open(shot["url"])
            input("Finish staging the screen and press Return to capture. ")
        try:
            camera.capture(shot)
        except RuntimeError as error:
            raise SystemExit(str(error)) from None


if __name__ == "__main__":
    main()
