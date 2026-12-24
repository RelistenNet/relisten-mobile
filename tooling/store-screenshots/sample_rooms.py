"""Capture Play On in a second app container on the existing store device."""

import plistlib
import shutil
import subprocess
from contextlib import contextmanager
from copy import copy
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from android_camera import SDK
from capture import run
from store_plan import ROOT

BUILD = ROOT / "sonos"
SIMCTL = ("xcrun", "simctl")


def require_sample(bundle):
    if b"store-demo" not in bundle:
        raise RuntimeError("No sample household in the bundle. Run yarn store:sonos.")


def simulator_library(serial, app):
    data = run(*SIMCTL, "get_app_container", serial, app, "data")
    return Path(data) / "Documents" / "relisten.realm"


def copy_sidebar(camera, sample):
    # The iPad shows favorites and history behind the sheet. Copy only the
    # signed-out store Realm. A newer sample must never migrate the original.
    camera.launch()
    camera.signed_out_settings()
    serial = camera.serial
    stop = subprocess.run(
        [*SIMCTL, "terminate", serial, camera.app],
        capture_output=True,
        text=True,
        check=False,
    )
    if stop.returncode and "found nothing to terminate" not in stop.stderr.lower():
        stop.check_returncode()
    shutil.copyfile(
        simulator_library(serial, camera.app), simulator_library(serial, sample.app)
    )


def install_simulator_sample(camera, sample):
    bundle = BUILD / "main.jsbundle"
    require_sample(bundle.read_bytes())
    source = run(*SIMCTL, "get_app_container", camera.serial, camera.app)
    with TemporaryDirectory() as tmp:
        app = Path(tmp) / "Relisten.app"
        run("cp", "-cR", source, app)
        shutil.copyfile(bundle, app / "main.jsbundle")
        run("plutil", "-replace", "EXUpdatesEnabled", "-bool", "NO", app / "Expo.plist")
        info = app / "Info.plist"
        config = plistlib.loads(info.read_bytes())
        config["CFBundleIdentifier"] = sample.app
        config["CFBundleURLTypes"] = [{"CFBundleURLSchemes": [sample.scheme]}]
        info.write_bytes(plistlib.dumps(config))
        run(*SIMCTL, "install", camera.serial, app, timeout=90)
    if camera.tablet:
        copy_sidebar(camera, sample)


def install_android_sample(sample):
    apk = BUILD / "rooms.apk"
    # Check the file we're about to install. An old or renamed APK could
    # otherwise replace the staged Relisten app and migrate its library.
    tools = sorted((SDK / "build-tools").glob("*/aapt"))
    if not tools:
        raise RuntimeError("Install Android SDK Build Tools and set ANDROID_HOME.")
    manifest = run(tools[-1], "dump", "badging", apk)
    if not manifest.startswith(f"package: name='{sample.app}' "):
        raise RuntimeError(
            f"Expected {sample.app}. Rebuild with yarn store:sonos android."
        )
    with ZipFile(apk) as build:
        require_sample(build.read("assets/index.android.bundle"))
    run("adb", "-s", sample.serial, "install", apk, timeout=90)


def installed(sample):
    if sample.platform == "android":
        return (
            f"package:{sample.app}"
            in sample.shell("pm", "list", "packages", sample.app).splitlines()
        )
    return sample.app in run(*SIMCTL, "listapps", sample.serial)


@contextmanager
def sample_rooms(camera):
    sample = copy(camera)
    sample.app += ".storecapture"
    sample.scheme = "relistenstore"
    android = sample.platform == "android"
    uninstall = (
        ["adb", "-s", sample.serial, "uninstall", sample.app]
        if android
        else [*SIMCTL, "uninstall", sample.serial, sample.app]
    )
    if installed(sample):
        raise RuntimeError(
            "Remove the previous sample before retrying: " + " ".join(uninstall)
        )

    try:
        if android:
            install_android_sample(sample)
        else:
            install_simulator_sample(camera, sample)
        yield sample
    finally:
        if installed(sample):
            run(*uninstall)
