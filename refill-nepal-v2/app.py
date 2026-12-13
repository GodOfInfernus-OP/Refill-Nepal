"""REFILL NEPAL - Flask backend.

Water points come from OpenStreetMap (cached for a day). Status reports you
have personally checked go in data/verified_sources.json and override them.
"""
import json
import os
import threading
import time
import uuid
from datetime import date
from pathlib import Path

import requests
from flask import Flask, jsonify, render_template, request, send_from_directory

BASE = Path(__file__).parent
CACHE = BASE / "data" / "osm_cache.json"
VERIFIED = BASE / "data" / "verified_sources.json"

WHATSAPP_NUMBER = "9779744497864"
EXAMPLES = BASE / "data" / "example_sources.json"  # delete this file to remove demo points
KEY_FILE = BASE / "google_key.txt"  # optional Google Maps API key
UPLOADS = Path(os.environ.get("UPLOAD_DIR") or BASE / "uploads")
USER_AGENT = "RefillNepal/1.0 (WhatsApp +9779744497864)"
MAX_PHOTOS = 500  # stops strangers filling the disk
CACHE_SECONDS = 24 * 60 * 60
STALE_DAYS = 90  # an older check no longer counts as current

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
QUERY = """
[out:json][timeout:90];
area["ISO3166-1"="NP"][admin_level=2]->.np;
(
  nwr["natural"="spring"](area.np);
  nwr["amenity"~"^(drinking_water|water_point)$"](area.np);
  nwr["man_made"~"^(water_tap|water_well)$"](area.np);
);
out center;
"""

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024
lock = threading.Lock()
last_failure = 0.0


def classify(tags):
    """Only report a status that the map data actually states."""
    if (tags.get("operational_status") in {"broken", "closed", "out_of_order", "non_operational"}
            or tags.get("disused") == "yes" or tags.get("abandoned") == "yes"):
        return "not_flowing"
    if tags.get("seasonal") not in (None, "no") or tags.get("intermittent") == "yes":
        return "seasonal"
    return "unknown"


def safety_note(tags):
    drinking = tags.get("drinking_water")
    if drinking == "no":
        return "unsafe", "Marked NOT drinking water on OpenStreetMap."
    if drinking == "yes" or tags.get("amenity") == "drinking_water":
        return "unverified", ("Listed as drinking water on OpenStreetMap. This is not a "
                              "lab test or a recent check.")
    return "unverified", "No safety information. Boil or filter before drinking."


def parse_osm(elements):
    sources = []
    for el in elements:
        tags = el.get("tags", {})
        point = el if "lat" in el else el.get("center")
        if not point:
            continue
        kind = "Spring" if tags.get("natural") == "spring" else (
            "Water tap" if tags.get("man_made") == "water_tap" else
            "Water well" if tags.get("man_made") == "water_well" else "Drinking water point")
        safety, note = safety_note(tags)
        sources.append({
            "id": f"{el['type']}/{el['id']}",
            "name": tags.get("name:en") or tags.get("name") or f"Unnamed {kind.lower()}",
            "kind": kind,
            "lat": point["lat"],
            "lng": point["lon"],
            "status": classify(tags),
            "safety": safety,
            "safety_note": note,
            "checked": None,
            "origin": "OpenStreetMap",
        })
    return sources


def fetch_osm():
    """Download fresh water points in the background and save them."""
    global last_failure
    try:
        for url in OVERPASS_URLS:
            try:
                res = requests.post(url, data={"data": QUERY}, timeout=100,
                                    headers={"User-Agent": USER_AGENT})
                res.raise_for_status()
                body = res.json()
                sources = parse_osm(body["elements"])
                if body.get("remark") or not sources:
                    raise ValueError("incomplete Overpass response")
                temp = CACHE.with_suffix(".tmp")
                temp.write_text(json.dumps(sources), encoding="utf-8")
                temp.replace(CACHE)
                return
            except (requests.RequestException, ValueError, KeyError, OSError) as err:
                app.logger.warning("Overpass failed (%s): %s", url, err)
        last_failure = time.time()
    finally:
        lock.release()


def load_osm():
    """Return (sources, warning, loading) at once, without waiting for a download."""
    cached, fresh = None, False
    try:
        cached = json.loads(CACHE.read_text(encoding="utf-8"))
        fresh = time.time() - CACHE.stat().st_mtime < CACHE_SECONDS
    except (OSError, ValueError):
        pass
    if fresh:
        return cached, None, False
    failed_lately = time.time() - last_failure < 60
    if not failed_lately and lock.acquire(blocking=False):
        threading.Thread(target=fetch_osm, daemon=True).start()
    if cached:
        warning = "Showing saved map data. It could not be refreshed just now." if failed_lately else None
        return cached, warning, False
    if failed_lately:
        return [], "Water points could not be loaded. Please try again in a few minutes.", False
    return [], "Still loading water points. This can take a few minutes the first time.", True


def load_verified():
    try:
        entries = json.loads(VERIFIED.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        app.logger.error("Could not read verified_sources.json: %s", err)
        return []
    result = []
    for e in entries:
        try:
            checked = date.fromisoformat(e["checked"])
            status = e["status"]
            safety = e.get("safety", "unverified")
            note = e.get("safety_note", "")
            if status not in {"flowing", "not_flowing", "seasonal", "unknown"}:
                raise ValueError(f"unknown status {status!r}")
            if (date.today() - checked).days > STALE_DAYS:
                status, safety = "unknown", "unverified"
                note = "The last check is old. Treat water before drinking."
            result.append({
                "id": e["id"], "name": e["name"], "kind": e.get("kind", "Water source"),
                "lat": float(e["lat"]), "lng": float(e["lng"]),
                "status": status, "safety": safety, "safety_note": note,
                "checked": e["checked"], "origin": "Community check",
                "households": e.get("households"), "flow_lpm": e.get("flow_lpm"),
            })
        except (KeyError, TypeError, ValueError) as err:
            app.logger.error("Skipped bad verified entry %r: %s", e, err)
    return result


def load_examples():
    try:
        return json.loads(EXAMPLES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def google_key():
    key = os.environ.get("GOOGLE_MAPS_API_KEY", "")
    if not key and KEY_FILE.exists():
        key = KEY_FILE.read_text(encoding="utf-8-sig")
    return key.strip()


@app.post("/api/photo")
def upload_photo():
    photo = request.files.get("photo")
    data = photo.read() if photo else b""
    if not data.startswith(b"\xff\xd8\xff"):  # the page always sends JPEG
        return jsonify(error="Not a photo"), 400
    UPLOADS.mkdir(parents=True, exist_ok=True)
    if len(list(UPLOADS.glob("*.jpg"))) >= MAX_PHOTOS:
        return jsonify(error="Photo storage is full"), 507
    name = f"{uuid.uuid4().hex}.jpg"
    (UPLOADS / name).write_bytes(data)
    return jsonify(path=f"/photos/{name}")


@app.get("/photos/<name>")
def get_photo(name):
    return send_from_directory(UPLOADS, name)


@app.get("/")
def index():
    return render_template("index.html", number=WHATSAPP_NUMBER,
                           google_key=google_key())


@app.get("/healthz")
def healthz():
    return "ok"


@app.get("/api/sources")
def api_sources():
    osm, warning, loading = load_osm()
    merged = {s["id"]: s for s in osm}
    merged.update({s["id"]: s for s in load_verified()})
    return jsonify(sources=list(merged.values()) + load_examples(), warning=warning, loading=loading)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)))
