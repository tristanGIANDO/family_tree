"""Rewrites photos/index.json, the list of pictures the site reads.

Run it after adding, renaming or removing a picture in photos/:

    python tools/photos_index.py
"""
import json
import pathlib
import re

PHOTOS = pathlib.Path(__file__).resolve().parent.parent / "photos"
IMAGES = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"}


def natural(name):
    """Sorts 2.jpg before 10.jpg."""
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", name)]


names = sorted((f.name for f in PHOTOS.iterdir() if f.suffix.lower() in IMAGES), key=natural)
(PHOTOS / "index.json").write_text(json.dumps(names, indent=2) + "\n", encoding="utf-8", newline="\n")
print(f"{len(names)} pictures listed in photos/index.json")
