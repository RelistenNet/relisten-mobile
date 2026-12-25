"""Protect saved edits, unapproved retakes and the files handed to the stores."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

import capture
import gallery
from store_plan import (
    ARCHIVE_PREFIX,
    apply_edits,
    load_plan,
    options,
    selected,
    sequence,
    variants,
)


class GalleryTest(unittest.TestCase):
    def test_changed_default_preserves_an_older_plans_pick_and_caption(self):
        saved = load_plan()
        old = next(group for group in saved if group["id"] == "05-build")
        cornell = next(v for v in old["variants"] if v["id"] == old["id"])
        cornell["headlines"]["default"] = ["My picks from Cornell"]
        old["variants"] = [cornell]
        old["chosen"] = {}

        merged = apply_edits(load_plan(), saved)
        slot = next(group for group in merged if group["id"] == old["id"])
        self.assertEqual(selected(slot, "ios"), cornell)
        self.assertIn("05-finder", [v["id"] for v in options(slot, "ios")])

    def test_interrupted_retake_cannot_reuse_a_previous_candidate(self):
        with TemporaryDirectory() as tmp, patch.object(capture, "TAKES", Path(tmp)):
            with capture.pending_take("ios", "04-search") as file:
                file.write_bytes(b"before")

            with (
                self.assertRaises(InterruptedError),
                capture.pending_take("ios", "04-search") as file,
            ):
                file.write_bytes(b"unchecked")
                raise InterruptedError

            plan = load_plan()
            ready = Path(tmp, "ios", "04-search.png")
            for path in (ready, ready.parent, file):
                with self.assertRaises(ValueError):
                    gallery.reviewed_files(plan, [path])

            with capture.pending_take("ios", "04-search") as file:
                file.write_bytes(b"retry")
            reviewed = gallery.reviewed_files(plan, [ready])
            self.assertEqual(reviewed[Path("ios/04-search.png")].read_bytes(), b"retry")

    def test_moving_an_alternate_into_the_android_set_keeps_its_own_native_png(self):
        plan = load_plan()
        android = sequence(plan, "android")
        extra = next(group for group in android if group["id"] == "10-explore")
        eighth = android[7]
        extra["chosen"]["android"] = "10-today"
        extra["position"]["android"], eighth["position"]["android"] = (
            eighth["position"]["android"],
            extra["position"]["android"],
        )

        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for shot, platforms in variants(plan):
                for platform in platforms:
                    for prefix in ("", "native-"):
                        name = f"{prefix}{platform}-{shot['id']}.png"
                        (folder / name).write_text(name)

            gallery.export(plan, folder)
            with ZipFile(folder / f"{ARCHIVE_PREFIX}-Android.zip") as archive:
                self.assertEqual(
                    archive.read("artwork/android/08-today.png"),
                    b"android-10-today.png",
                )
                self.assertEqual(
                    archive.read("native/android/08-today.png"),
                    b"native-android-10-today.png",
                )
                self.assertIn("alternates/android/08-explore.png", archive.namelist())
                self.assertEqual(
                    len([n for n in archive.namelist() if n.startswith("artwork/")]), 8
                )
