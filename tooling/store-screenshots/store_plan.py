"""The capture ID stays with its native PNG even when the gallery is reordered."""

import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

TOOLS = Path(__file__).resolve().parent
# Expo replaces dist/ during OTA exports. A concurrent release must not
# discard the gallery, the device locks or a capture waiting for review.
ROOT = TOOLS.parents[1] / "out" / "store-screenshots"
PLAN = TOOLS / "shots.json"
PUBLIC = ROOT / "public"
ARCHIVE_PREFIX = "Relisten-7"
MAX_SIZE = [1320, 2868]  # More vertical room for the Denver setlist and Play On sheet.
DEVICES = {
    "ios": {
        "name": "iPhone",
        "canvas": [1290, 2796],
        "screen": [72, 69, 1206, 2622],
        "frame": "iphone-17-pro-deep-blue-portrait.png",
        "width": 77.5,
        "bottom": 1.6,
        "limit": 10,
    },
    "ipados": {
        "name": "iPad",
        "canvas": [2752, 2064],
        "screen": [124, 118, 2752, 2064],
        "frame": "ipad-pro-13-m4-space-gray-portrait.png",
        "width": 77.3,
        "bottom": 2.0,
        "limit": 10,
    },
    "android": {
        "name": "Android",
        "canvas": [1080, 1920],
        "screen": [30, 30, 1080, 2400],
        "frame": None,
        "width": 64,
        "bottom": 1.2,
        "limit": 8,
    },
}


def native_size(platform, key):
    if platform == "ios" and key in {"03-offline", "10-sonos"}:
        return MAX_SIZE
    return DEVICES[platform]["screen"][2:]


def sequence(groups, platform):
    ordered = sorted(
        (g for g in groups if platform in g["position"]),
        key=lambda g: g["position"][platform],
    )
    for index, group in enumerate(ordered, 1):
        if group["position"][platform] != index:
            raise ValueError(f"Check the screenshot order for {platform}.")
    return ordered


def options(group, platform):
    return [
        v
        for v in group["variants"]
        if platform in v.get("platforms", group["position"])
    ]


def selected(group, platform):
    variants = options(group, platform)
    key = group["chosen"].get(platform, group["id"])
    return next(v for v in variants if v["id"] == key)


def variants(groups):
    for group in groups:
        for variant in group["variants"]:
            yield variant, variant.get("platforms", group["position"])


def valid_text(text):
    return isinstance(text, str) and bool(text.strip()) and text.isprintable()


def validate_link(url):
    # Send only catalog links to the device. A browser export cannot choose
    # the application, an external website or an arbitrary route.
    parts = urlsplit(url)
    if parts.scheme != "relisten" or parts.fragment or not url.isascii():
        raise ValueError("Use a Relisten link to a show, track or public playlist.")
    if (
        parts.netloc == "relisten.net"
        and re.fullmatch(r"/playlists/[a-zA-Z0-9_-]+", parts.path)
        and not parts.query
    ):
        return
    if (
        re.fullmatch(r"[a-z0-9-]+", parts.netloc)
        and re.fullmatch(r"/\d{4}/\d\d/\d\d(?:/[a-zA-Z0-9_-]+)?", parts.path)
        and re.fullmatch(r"source=[0-9a-f-]{36}", parts.query)
    ):
        return
    raise ValueError("Use a verified relisten:// link with a recording ID.")


def load_plan(path=None):
    canonical = json.loads(PLAN.read_text())
    draft = json.loads(path.read_text()) if path else canonical
    try:
        return apply_edits(canonical, draft)
    except (KeyError, AttributeError, TypeError) as error:
        raise ValueError(
            "This plan has missing or invalid fields. Save the complete plan in Screens."
        ) from error


def validate_placement(key, values, platforms):
    for platform, placement in values.items():
        if platform not in platforms:
            raise ValueError(f"Wrong device for {key}")
        width = placement["width"]
        bottom = placement["bottom"]
        default = DEVICES[platform]["width"]
        if (
            type(width) not in (float, int)
            or type(bottom) not in (float, int)
            or not default - 5 <= width <= default + 3
            or not 0 <= bottom <= 4
        ):
            raise ValueError(
                f"Check device size and bottom spacing for {key} on {platform}."
            )


def apply_variant(variant, edit, platforms):
    key = variant["id"]
    headlines = edit["headlines"]
    if headlines.keys() != variant["headlines"].keys() or "default" not in headlines:
        raise ValueError(f"Check the headline devices for {key}.")
    for lines in headlines.values():
        if not (
            isinstance(lines, list)
            and len(lines) in (1, 2)
            and all(valid_text(t) and len(t) <= 100 for t in lines)
        ):
            raise ValueError(f"Use one or two headline lines for {key}.")

    required = edit["expect"]
    if not (
        edit["instructions"].strip()
        and isinstance(required, list)
        and required
        and all(map(valid_text, required))
    ):
        raise ValueError(f"Check instructions and required text for {key}.")

    validate_placement(key, edit["placement"], platforms)
    for field in ("headlines", "instructions", "expect", "placement"):
        variant[field] = edit[field]
    if "url" in variant:
        validate_link(edit["url"])
        variant["url"] = edit["url"]
    if "query" in variant:
        if not valid_text(edit["query"]):
            raise ValueError(f"Missing search for {key}")
        variant["query"] = edit["query"]
    if "showDates" in variant:
        dates = edit["showDates"]
        if not isinstance(dates, list) or not dates or len(set(dates)) != len(dates):
            raise ValueError(f"Use distinct show dates for {key}.")
        if any(date.fromisoformat(day).isoformat() != day for day in dates):
            raise ValueError(f"Use YYYY-MM-DD for {key}.")
        variant["showDates"] = dates


def apply_group(group, edit):
    key = group["id"]
    positions = edit["position"]
    if positions.keys() != group["position"].keys() or any(
        type(n) is not int for n in positions.values()
    ):
        raise ValueError(f"Check the positions for {key}.")
    group["position"] = positions
    for platform, choice in edit["chosen"].items():
        if platform not in positions or choice not in {
            v["id"] for v in options(group, platform)
        }:
            raise ValueError(f"Wrong version of {key} for {platform}.")
    group["chosen"] = edit["chosen"]

    proposed = {v["id"]: v for v in edit["variants"]}
    # A saved plan predating a new alternate still selects its original
    # image. Keep the current defaults for versions it never contained.
    for required in {key, *group["chosen"].values()}:
        if required not in proposed:
            raise ValueError(f"Missing capture {required}")
    for variant in group["variants"]:
        apply_variant(
            variant,
            proposed.get(variant["id"], variant),
            variant.get("platforms", positions),
        )


def apply_edits(canonical, draft):
    # Only the repo can supply capture IDs, filenames and supported devices.
    # Keep its capture order even if a browser sends groups in a different order.
    by_id = {g["id"]: g for g in canonical}
    if sorted(g["id"] for g in draft) != sorted(by_id):
        raise ValueError("Download the complete current screenshot plan.")
    for edit in draft:
        apply_group(by_id[edit["id"]], edit)
    for platform in DEVICES:
        sequence(canonical, platform)
    return canonical
