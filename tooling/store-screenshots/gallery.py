"""Build every store image privately before replacing the review files."""

import argparse
import ctypes
import json
import os
import secrets
import shutil
import subprocess
from pathlib import Path
from zipfile import ZipFile

from store_plan import (
    ARCHIVE_PREFIX,
    DEVICES,
    PUBLIC,
    ROOT,
    TOOLS,
    load_plan,
    native_size,
    options,
    selected,
    sequence,
    variants,
)

RENDERER = ROOT / ".compose"
ASSETS = TOOLS / "assets"
ARCHIVES = {"iOS": ["ios", "ipados"], "Android": ["android"]}


def font_path():
    local = ROOT / "Stay Retro.otf"
    default = local if local.is_file() else Path.home() / "Library/Fonts/Stay Retro.otf"
    font = Path(os.environ.get("STAY_RETRO_FONT", default)).expanduser()
    if not font.is_file():
        raise FileNotFoundError("Set STAY_RETRO_FONT to the path of Stay Retro.otf.")
    return str(font.resolve())


def reviewed_files(groups, paths):
    """Accept a complete batch, a complete device set or individual reviewed takes."""
    known = {
        Path(platform, shot["id"] + ".png")
        for shot, systems in variants(groups)
        for platform in systems
    }
    reviewed = {}
    for path in paths:
        if path.is_dir():
            if path.name in DEVICES:
                names = [name for name in known if name.parent.name == path.name]
                batch = {name: path / name.name for name in names}
            else:
                batch = {name: path / name for name in known}
            missing = [str(name) for name, file in batch.items() if not file.is_file()]
            if missing:
                raise ValueError(
                    "Missing captures: "
                    + ", ".join(sorted(missing))
                    + ". Retry those IDs or pass individual PNGs to --use."
                )
            reviewed.update(batch)
        else:
            name = Path(path.parent.name, path.name)
            if name not in known or not path.is_file():
                raise ValueError(
                    f"Expected a reviewed <platform>/<id>.png, got {path}."
                )
            reviewed[name] = path
    return reviewed


def render(
    groups, stage, renderer=RENDERER, platforms=DEVICES, preview=None, reviewed=None
):
    jobs = []
    font = font_path()
    for platform in platforms:
        device = DEVICES[platform]
        shots = []
        frame = device["frame"]
        for variant, devices in variants(groups):
            if platform not in devices:
                continue
            key = variant["id"]
            name = f"native-{platform}-{key}.png"
            source = (reviewed or {}).get(Path(platform, key + ".png"), PUBLIC / name)
            if not source.is_file():
                raise FileNotFoundError(
                    f"Missing {platform}/{key}.png. Capture it and pass its batch to --use."
                )
            if not preview:
                # A retake may replace the input during rendering. Compose and
                # archive the very same copy, even if the original changes.
                source = Path(shutil.copyfile(source, stage / name))
            place = variant["placement"].get(platform, device)
            headlines = variant["headlines"]
            lines = headlines.get(platform, headlines["default"])
            shots.append(
                {
                    "id": key,
                    "native": native_size(platform, key),
                    "input": str(source.resolve(strict=True)),
                    "output": str(stage / f"{platform}-{key}.png"),
                    "lines": [" ".join(lines)] if platform == "ipados" else lines,
                    "width": place["width"],
                    "bottom": place["bottom"],
                }
            )
        jobs.append(
            {
                "platform": platform,
                "canvas": device["canvas"],
                "screen": device["screen"],
                "frame": str(ASSETS / frame) if frame else None,
                "font": font,
                "shots": shots,
                "preview": preview,
            }
        )
    subprocess.run(
        [renderer], input=json.dumps(jobs), text=True, check=True, timeout=90
    )


def export(groups, stage, archives=ARCHIVES):
    for name, devices in archives.items():
        with ZipFile(stage / f"{ARCHIVE_PREFIX}-{name}.zip", "w") as archive:
            for platform in devices:
                for count, group in enumerate(sequence(groups, platform), 1):
                    pick = selected(group, platform)
                    for variant in options(group, platform):
                        selected_for_store = (
                            count <= DEVICES[platform]["limit"] and variant == pick
                        )
                        folder = "artwork" if selected_for_store else "alternates"
                        key = variant["id"]
                        filename = f"{count:02}-{key.split('-', 1)[1]}.png"
                        archive.write(
                            stage / f"{platform}-{key}.png",
                            f"{folder}/{platform}/{filename}",
                        )
                        archive.write(
                            stage / f"native-{platform}-{key}.png",
                            f"native/{platform}/{filename}",
                        )


def write_manifest(groups, stage):
    version = secrets.token_hex(8)
    (stage / ".revision").write_text(version)
    (stage / "plan.js").write_text(
        "const shots = "
        + json.dumps(groups, ensure_ascii=False)
        + ";\nconst devices = "
        + json.dumps(DEVICES)
        + ";\nconst archivePrefix = "
        + json.dumps(ARCHIVE_PREFIX)
        + ";\nconst galleryVersion = "
        + json.dumps(version)
        + ";\n"
    )


def publish(stage):
    # macOS can exchange two nonempty directories atomically. A failed render
    # or interruption never leaves a mixture of two releases in the gallery.
    PUBLIC.mkdir(exist_ok=True)
    rename_swap = 0x00000002  # RENAME_SWAP in the macOS SDK's sys/stdio.h
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.renamex_np(os.fsencode(stage), os.fsencode(PUBLIC), rename_swap):
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error), str(PUBLIC))


def build(groups, paths):
    reviewed = reviewed_files(groups, paths)
    work = ROOT / ".rendering"
    try:
        work.mkdir(parents=True)
    except FileExistsError:
        raise ValueError(
            f"Another render is running or was interrupted. Check {work} before retrying."
        ) from None
    try:
        stage = work / "artwork"
        stage.mkdir()
        renderer = work / "compose"
        subprocess.run(["swiftc", TOOLS / "compose.swift", "-o", renderer], check=True)
        render(groups, stage, renderer, reviewed=reviewed)
        export(groups, stage)
        write_manifest(groups, stage)
        renderer.replace(RENDERER)
        publish(stage)
    finally:
        shutil.rmtree(work)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--plan", type=Path, help="Use the JSON plan exported from Screens."
    )
    parser.add_argument(
        "--use",
        type=Path,
        nargs="+",
        default=[],
        help="Reviewed batches or individual captures, oldest first.",
    )
    args = parser.parse_args()
    try:
        build(load_plan(args.plan), args.use)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    print(
        f"Store ZIPs and previews are in {PUBLIC}. Run yarn store:review to see them."
    )


if __name__ == "__main__":
    main()
