#!/usr/bin/env python3
"""
Seed the route store with known colectivo routes for the Yucatán peninsula.

Two sources:
  1. OpenStreetMap route relations (bus / share_taxi / minibus) inside
     Quintana Roo + Yucatán, via the Overpass API. These are real, community
     mapped lines (e.g. Playa del Carmen's CL01-CL20 colectivos, Valladolid's
     circuits). Data © OpenStreetMap contributors, ODbL.
  2. Hand-made tourist routes in data/curated_routes.json (the Hwy 307
     corridor, Tulum - Cobá, Tulum's hotel zone, ...). OSM has no relations
     for these vans, so each line is routed along real roads with OSRM
     through hand-picked points. Terminals, fares and frequencies are NOT
     verified - every route is flagged verified=False until someone rides it.

Writes data/routes.json in the shape the existing frontend expects
(points / returnPoints as [[lat, lng], ...]). Re-running replaces anything it
previously imported (matched on seedId) and leaves user-made routes alone.

Usage:  python3 scripts/import_routes.py
"""
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "routes.json"
CACHE = ROOT / "data" / ".cache"  # raw Overpass responses, so re-runs don't hammer the API
UA = "lasrutas-dev/0.1 (route seeding script)"
OSM_LICENSE = "© OpenStreetMap contributors, ODbL 1.0"

OVERPASS_MIRRORS = [
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
OSRM = "https://router.project-osrm.org/route/v1/driving/"

# Quintana Roo + Yucatán, west to Celestún (south, west, north, east).
# Stops short of Campeche city.
BBOX = (18.0, -90.45, 21.7, -86.6)
# ...and Petén, Guatemala (Flores, Tikal). Every area is fetched from OSM.
AREAS = [BBOX, (16.4, -90.6, 17.9, -89.0)]
# Currencies of the countries the app covers right now. Add "GTQ" / "BZD"
# (and un-dormant Tikal in curated_routes.json) to go beyond Mexico.
COUNTRIES_LIVE = {"MXN"}
# Rail track is fetched over a wider area: the Tren Maya runs Mérida -
# Campeche - Palenque, well west of the bus-route areas.
RAIL_AREAS = [BBOX, (17.3, -92.3, 20.95, -89.4)]


def currency_at(lat, lng):
    """Rough country test for routes imported from OSM: Petén (Guatemala) is
    roughly the box below; east of ~-89.15 and south of 18.5 is Belize;
    everything else we import is Mexico (Chiapas and Tabasco included).
    Hand-made routes set their currency explicitly."""
    if 15.8 <= lat < 17.82 and -91.35 <= lng < -89.15:
        return "GTQ"
    if 15.8 <= lat < 18.5 and -89.15 <= lng <= -87.4:
        return "BZD"
    return "MXN"

# Hand-made tourist routes (Hwy 307 corridor, Tulum, ...) live in a data file
CURATED = ROOT / "data" / "curated_routes.json"
TAGS = set(json.loads((ROOT / "src" / "tags.json").read_text())["tags"])
# colectivo / citybus / bus / train: coaches and trains get one fixed colour each
MODES = json.loads((ROOT / "src" / "modes.json").read_text())

# Rainbow for colectivos and city buses; never the coach / train colours
PALETTE = MODES["rainbow"]


def http(url, data=None, tries=6):
    body = urllib.parse.urlencode(data).encode() if data else None
    wait = 5
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=180) as r:
                raw = r.read()
            return json.loads(raw)
        except Exception as e:  # noqa: BLE001 - network flakiness, just retry
            print(f"  ! {url.split('/')[2]} attempt {attempt + 1}: {str(e)[:80]}", file=sys.stderr)
            time.sleep(wait)
            wait = min(wait * 2, 60)
    raise RuntimeError(f"giving up on {url}")


def overpass(query):
    last = None
    for mirror in OVERPASS_MIRRORS:
        try:
            return http(mirror, {"data": query}, tries=3)
        except RuntimeError as e:
            last = e
    raise last


# ---------- geometry helpers ----------

def dist(a, b):
    """Rough metres between two (lat, lng) points - good enough for stitching."""
    dy = (a[0] - b[0]) * 111_320
    dx = (a[1] - b[1]) * 111_320 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(dx, dy)


def stitch_ordered(ways):
    """Join ways in relation order, flipping each one as needed."""
    line = list(ways[0])
    if len(ways) > 1:
        nxt = ways[1]
        # orient the first way so its tail meets the second way
        if min(dist(line[0], nxt[0]), dist(line[0], nxt[-1])) < \
           min(dist(line[-1], nxt[0]), dist(line[-1], nxt[-1])):
            line.reverse()
    for w in ways[1:]:
        if dist(line[-1], w[-1]) < dist(line[-1], w[0]):
            w = list(reversed(w))
        line.extend(w[1:] if dist(line[-1], w[0]) < 1 else w)
    return line


def stitch_greedy(ways):
    """Chain ways by always taking the nearest unused endpoint. Rescues
    relations whose member order is scrambled."""
    left = [list(w) for w in ways]
    line = left.pop(0)
    while left:
        best = None
        for i, w in enumerate(left):
            for flip in (False, True):
                head = w[-1] if flip else w[0]
                for at_end in (True, False):
                    d = dist(line[-1] if at_end else line[0], head)
                    if best is None or d < best[0]:
                        best = (d, i, flip, at_end)
        _, i, flip, at_end = best
        w = left.pop(i)
        if flip:
            w.reverse()
        if at_end:
            line.extend(w)
        else:
            line[:0] = list(reversed(w))
    return line


def jumps(line):
    """Total length of gaps > 50 m - a measure of how broken a stitch is."""
    return sum(d for d in (dist(line[i], line[i + 1]) for i in range(len(line) - 1)) if d > 50)


def max_step(line):
    return max((dist(line[i], line[i + 1]) for i in range(len(line) - 1)), default=0)


def stitch(ways):
    """Join way polylines into one line, using whichever method leaves fewer gaps."""
    ways = [w for w in ways if len(w) >= 2]
    if not ways:
        return []
    return min(stitch_ordered(ways), stitch_greedy(ways), key=jumps)


def clean(points):
    out = []
    for lat, lng in points:
        p = [round(lat, 6), round(lng, 6)]
        if not out or out[-1] != p:
            out.append(p)
    return out


# ---------- OSM relations ----------

ROUTE_KEY = re.compile(r"\b(CL\d+|R\d{2,4})\b")

# Private shuttles that are tagged as bus routes but aren't public colectivos
EXCLUDE = {
    21826146, 21826141,  # Barceló Maya resort internal shuttle
    19595961, 19595972,  # Puerto Cancún development shuttle
}


def parse_name(name):
    """Route names come in a few shapes:
         'Bus CL05: A => B => C'                          (Playa)
         'R1001 Circuito Poniente (A => B)'               (Valladolid)
         'R33 - A => B',  'R96 - Something (A => B)'      (Mérida)
       Returns (route number or None, origin, destination)."""
    key_m = ROUTE_KEY.search(name)
    paren = re.search(r"\(([^()]*=>[^()]*)\)", name)
    if paren:
        body = paren.group(1)
    elif ":" in name:
        body = name.split(":", 1)[1]
    else:
        body = re.sub(r"^\s*(?:CL\d+|R\d{2,4})\s*-?\s*", "", name)
    # "=>" separates stops; only fall back to " - " when there are no arrows
    parts = [p.strip() for p in (body.split("=>") if "=>" in body else re.split(r"\s-\s", body)) if p.strip()]
    origin = parts[0] if parts else name
    dest = parts[-1] if len(parts) > 1 else origin
    return (key_m.group(1) if key_m else None), origin, dest


def ordered_stops(members):
    """Stops in the order the relation lists them. Relations often hold both a
    stop_position (on the road) and a platform (kerbside) for each stop; prefer
    the on-road ones, and drop near-duplicates."""
    nodes = [m for m in members if m["type"] == "node" and "lat" in m]
    on_road = [m for m in nodes if m.get("role", "").startswith("stop")]
    chosen = on_road or [m for m in nodes if m.get("role", "").startswith("platform")]
    stops = []
    for m in chosen:
        s = {"name": m.get("tags", {}).get("name"), "lat": m["lat"], "lng": m["lon"]}
        if stops and dist((stops[-1]["lat"], stops[-1]["lng"]), (s["lat"], s["lng"])) < 25:
            continue
        stops.append(s)
    return stops


def fetch_osm_routes():
    cached = CACHE / "osm_relations.json"
    if cached.exists() and "--refresh" not in sys.argv:
        print(f"Using cached OSM relations ({cached.relative_to(ROOT)}; --refresh to refetch)")
        data = json.loads(cached.read_text())
    else:
        print("Fetching OSM route relations…")
        boxes = "".join(f'rel({s},{w},{n},{e})["type"="route"]["route"~"^(bus|share_taxi|minibus)$"];'
                        for s, w, n, e in AREAS)
        data = overpass(f"""[out:json][timeout:180];
({boxes});
out geom;""")
        CACHE.mkdir(parents=True, exist_ok=True)
        cached.write_text(json.dumps(data))
    rels = []
    for el in data["elements"]:
        tags = el.get("tags", {})
        name = tags.get("name")
        if not name or el["id"] in EXCLUDE:
            continue  # nameless relations are too ambiguous to show tourists
        ways = [[(p["lat"], p["lon"]) for p in m["geometry"]]
                for m in el.get("members", [])
                if m["type"] == "way" and m.get("role", "") in ("", "forward", "backward")
                and m.get("geometry")]
        stops = ordered_stops(el.get("members", []))
        points = clean(stitch(ways))
        if len(points) < 2:
            continue
        key, origin, dest = parse_name(name)
        rels.append({
            "id": el["id"], "name": name, "key": key or tags.get("ref") or name,
            "origin": origin, "destination": dest, "points": points, "stops": stops,
            "operator": tags.get("operator"), "mode": tags.get("route"),
            "ref": key or tags.get("ref"),
        })
    # Mexico only for now: routes in Guatemala / Belize wait until we expand
    rels = [r for r in rels if currency_at(*r["points"][0]) in COUNTRIES_LIVE]
    print(f"  {len(rels)} usable relations")
    return rels


def pair_directions(rels):
    """Put A=>B and B=>A of the same line together as points / returnPoints."""
    groups = {}
    for r in rels:
        groups.setdefault(r["key"], []).append(r)
    routes = []
    for i, (key, members) in enumerate(sorted(groups.items())):
        colour = PALETTE[i % len(PALETTE)]
        if len(members) == 2:
            routes.append(make_osm_route(members, colour))
        else:
            for m in members:
                routes.append(make_osm_route([m], colour))
    return routes


def make_osm_route(members, colour):
    out = members[0]
    ret = members[1] if len(members) > 1 else None
    if "=>" not in out["name"]:
        title = out["name"]  # e.g. "R1051 Santo Domingo Sur" - already a good name
    elif ROUTE_KEY.search(out["name"]):
        title = f"{out['ref']} {out['origin']} ⇄ {out['destination']}"
    else:
        title = f"{out['origin']} ⇄ {out['destination']}"
    return {
        "seedId": "osm:" + "+".join(str(m["id"]) for m in members),
        "name": title,
        "ref": out["ref"],
        "origin": out["origin"],
        "destination": out["destination"],
        "points": out["points"],
        "returnPoints": ret["points"] if ret else None,
        "stops": out["stops"],
        "returnStops": ret["stops"] if ret else None,
        "operator": out["operator"],
        # OSM tags some colectivos as buses; trust the name when it says so
        "mode": "citybus" if out["mode"] == "bus" and "colectivo" not in out["name"].lower() else "colectivo",
        "currency": currency_at(*out["points"][0]),
        "colour": colour,
        "frequency": None, "price": None,
        "startTime": None, "endTime": None, "returnStartTime": None, "returnEndTime": None,
        "likes": [], "dislikes": [],
        "verified": False, "tags": [],
        "source": {"type": "openstreetmap", "relations": [m["id"] for m in members],
                   "license": OSM_LICENSE},
        # `notes` is shown to riders; `reviewNotes` is for whoever verifies the route
        "notes": None,
        "reviewNotes": "Imported from OpenStreetMap; fare, hours and frequency unknown.",
    }


# ---------- rail lines (Tren Maya) ----------
#
# OSM has the Tren Maya track and stations but no Cancún-Mérida route
# relation, so we trace the line along the rails from station to station.

def fetch_rail():
    cached = CACHE / "rail.json"
    if cached.exists() and "--refresh" not in sys.argv:
        return json.loads(cached.read_text())
    print("Fetching rail track and stations…")
    parts = "".join(f'nwr({s},{w},{n},{e})["railway"~"^(station|halt)$"];way({s},{w},{n},{e})["railway"="rail"];'
                    for s, w, n, e in RAIL_AREAS)
    data = overpass(f"""[out:json][timeout:240];
({parts});
out geom tags;""")
    CACHE.mkdir(parents=True, exist_ok=True)
    cached.write_text(json.dumps(data))
    return data


def rail_line(station_names):
    """Trace the rails through the named stations, in order.
    Returns (points, stops)."""
    import heapq
    data = fetch_rail()["elements"]
    graph = {}  # (lat, lng) -> {(lat, lng): metres}
    for el in data:
        if el["type"] != "way" or el["tags"].get("railway") != "rail":
            continue
        pts = [(round(q["lat"], 7), round(q["lon"], 7)) for q in el["geometry"]]
        for a, b in zip(pts, pts[1:]):
            d = dist(a, b)
            graph.setdefault(a, {})[b] = d
            graph.setdefault(b, {})[a] = d

    stations = {}
    for el in data:
        if el["tags"].get("railway") not in ("station", "halt") or not el["tags"].get("name"):
            continue
        g = el.get("geometry") or [{"lat": el.get("lat"), "lon": el.get("lon")}]
        g = [q for q in g if q and q.get("lat") is not None]
        if g:
            stations[el["tags"]["name"]] = (sum(q["lat"] for q in g) / len(g), sum(q["lon"] for q in g) / len(g))

    def track_point(name):
        if name not in stations:
            raise ValueError(f"no station called {name!r} in OSM data")
        c = stations[name]
        return min(graph, key=lambda q: dist(q, c))

    def shortest(a, b):
        best, prev, heap = {a: 0}, {}, [(0, a)]
        while heap:
            d, u = heapq.heappop(heap)
            if u == b:
                break
            if d > best[u]:
                continue
            for v, w in graph[u].items():
                if d + w < best.get(v, float("inf")):
                    best[v], prev[v] = d + w, u
                    heapq.heappush(heap, (d + w, v))
        if b not in best:
            raise ValueError("stations are not connected by track")
        path = [b]
        while path[-1] != a:
            path.append(prev[path[-1]])
        return path[::-1]

    ends = [track_point(n) for n in station_names]
    line = [ends[0]]
    for a, b in zip(ends, ends[1:]):
        line.extend(shortest(a, b)[1:])
    stops = [{"name": n.replace("Estación ", "") + " station", "lat": stations[n][0], "lng": stations[n][1]}
             for n in station_names]
    return clean(line), stops


# ---------- hand-made (curated) routes ----------

def osrm_line(via):
    """Route through via points: [lat, lng] or [lat, lng, bearing]. A bearing
    (degrees, direction of travel) makes the point snap to the carriageway
    going that way - needed on divided avenues with one-way sides."""
    coords = ";".join(f"{p[1]},{p[0]}" for p in via)
    extra = ""
    if any(len(p) > 2 for p in via):
        extra = "&bearings=" + ";".join(f"{p[2]},30" if len(p) > 2 else "" for p in via)
    data = http(f"{OSRM}{coords}?overview=full&geometries=geojson{extra}")
    if data.get("code") != "Ok":
        raise RuntimeError(f"OSRM: {data.get('code')}")
    return clean([(lat, lng) for lng, lat in data["routes"][0]["geometry"]["coordinates"]])


def curated_routes():
    routes = []
    for c in json.loads(CURATED.read_text())["routes"]:
        if c.get("dormant"):
            continue
        mode = c.get("mode", "colectivo")
        if mode not in MODES["modes"]:
            raise ValueError(f"{c['seedId']}: unknown mode {mode!r} (see src/modes.json)")
        colour = MODES["modes"][mode].get("colour") or c["colour"]
        unknown = set(c.get("tags", [])) - TAGS
        if unknown:
            raise ValueError(f"{c['seedId']}: unknown tags {unknown} (see src/tags.json)")
        if c.get("railVia"):
            print(f"Tracing {c['name']} along the rails…")
            out, stops = rail_line(c["railVia"])
            back = out[::-1]
        else:
            print(f"Routing {c['name']} with OSRM…")
            out = osrm_line(c["via"])
            time.sleep(1)
            # reversing a route flips each bearing too
            back = osrm_line(c.get("returnVia") or [p[:2] + [(p[2] + 180) % 360] if len(p) > 2 else p
                                                    for p in reversed(c["via"])])
            time.sleep(1)
            stops = c.get("stops", [])
        for st in stops:  # a stop far from the line usually means a wrong coordinate
            miss = min(seg_dist((st["lat"], st["lng"]), out[i], out[i + 1]) for i in range(len(out) - 1))
            if miss > 150:
                print(f"  ! stop '{st['name']}' is {miss:.0f} m from the line")
        routes.append({
            "seedId": c["seedId"], "name": c["name"], "ref": None,
            "origin": c["origin"], "destination": c["destination"],
            "points": out, "returnPoints": back, "stops": stops, "returnStops": None,
            "operator": None, "colour": colour,
            "frequency": None, "price": None,
            "startTime": None, "endTime": None, "returnStartTime": None, "returnEndTime": None,
            "likes": [], "dislikes": [],
            "verified": False, "tourist": True, "tags": c.get("tags", []),
            "source": {"type": "osrm-routed", "license": OSM_LICENSE, "refs": c.get("sources", [])},
            "notes": c.get("notes"),
            "reviewNotes": c.get("reviewNotes"),
            # how it runs: colectivo (default), bus or train. Buses and trains
            # usually only stop at their listed stops.
            "mode": mode,
            "currency": c.get("currency", "MXN"),
            "stopsOnly": bool(c.get("stopsOnly")),
            "speedKmh": c.get("speedKmh"),
            "defaultWaitMin": c.get("defaultWaitMin"),
        })
        print(f"  {line_length(out) / 1000:.1f} km, {len(out)} / {len(back)} points")
    return routes


# ---------- repairing broken OSM relations ----------
#
# Many relations are missing ways, so the stitched line jumps straight across
# blocks and can miss its own stops by kilometres. Their ordered stop lists
# are usually good though, so for those we route through the stops with OSRM.
# Tested on CL01/05/10/19/22: the stitched lines' 90th-percentile stop miss was
# 350 m - 2.1 km; routed through stops it was 8 - 13 m.

GAP_LIMIT = 150      # a straight step longer than this (m) may mean missing ways
DETOUR_LIMIT = 1.6   # routed length / straight stop-to-stop length
STOP_FIT_OK = 30     # a line whose stops are within this (m) passes them fine


def seg_dist(p, a, b):
    """Metres from point p to segment a-b (local flat-earth approximation)."""
    k = math.cos(math.radians(p[0])) * 111_320
    ax, ay = (a[1] - p[1]) * k, (a[0] - p[0]) * 111_320
    bx, by = (b[1] - p[1]) * k, (b[0] - p[0]) * 111_320
    dx, dy = bx - ax, by - ay
    t = 0 if dx == dy == 0 else max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
    return math.hypot(ax + t * dx, ay + t * dy)


def stop_fit(line, stops):
    """90th-percentile distance (m) from the stops to the line: how well a
    line actually passes its own stops."""
    misses = sorted(min(seg_dist((s["lat"], s["lng"]), line[i], line[i + 1])
                        for i in range(len(line) - 1)) for s in stops)
    return misses[len(misses) * 9 // 10]


def line_length(line):
    return sum(dist(line[i], line[i + 1]) for i in range(len(line) - 1))


def through_stops(stops):
    coords = [(s["lat"], s["lng"]) for s in stops]
    line = []
    for i in range(0, len(coords) - 1, 79):  # stay well under OSRM's waypoint cap
        chunk = osrm_line(coords[i:i + 80])
        line.extend(chunk if not line else chunk[1:])
        time.sleep(1)  # fair use on the public demo server
    return clean(line)


def repair_direction(points, stops):
    """Returns (points, problem-or-None)."""
    if not points:
        return points, None
    if len(stops) < 2:
        if max_step(points) > GAP_LIMIT:
            return points, f"{max_step(points) / 1000:.1f} km gap and no stops to route through"
        return points, None
    fit = stop_fit(points, stops)
    # Suspect the OSM line if it jumps (missing ways) or misses its own stops
    if max_step(points) <= GAP_LIMIT and fit <= STOP_FIT_OK:
        return points, None
    routed = through_stops(stops)
    # A long straight step can be a real straight road, and mapped geometry
    # beats routed geometry, so only swap when the routed line is clearly better.
    if stop_fit(routed, stops) + 5 >= fit:
        return points, None
    ratio = line_length(routed) / max(line_length([(s["lat"], s["lng"]) for s in stops]), 1)
    if ratio > DETOUR_LIMIT:
        return routed, f"routed line is {ratio:.1f}x the stop-to-stop distance - check for detours"
    return routed, None


def repair_osm_route(r):
    problems = []
    rebuilt = False
    for pts_key, stops_key, label in (("points", "stops", "outbound"),
                                      ("returnPoints", "returnStops", "return")):
        before = r.get(pts_key)
        after, problem = repair_direction(before, r.get(stops_key) or [])
        if after is not before:
            r[pts_key] = after
            rebuilt = True
        if problem:
            problems.append(f"{label}: {problem}")
    if rebuilt:
        r["geometry"] = "osrm-through-stops"
        r["reviewNotes"] += " Line rebuilt by routing through the mapped stops (OSM route was incomplete)."
        print(f"  rebuilt {r['name'][:50]}")
    if problems:
        r["needsReview"] = "; ".join(problems)


# Fields that come from people using the app, not from the import
CARRY_OVER = ["price", "startTime", "endTime", "returnStartTime", "returnEndTime", "frequency",
              "fieldInfo", "likes", "dislikes", "verified"]


def main():
    seeded = curated_routes() + pair_directions(fetch_osm_routes())

    existing = json.loads(OUT.read_text()) if OUT.exists() else []
    kept = [r for r in existing if not r.get("seedId")]  # user-made routes
    by_seed = {r.get("seedId"): r for r in existing}
    for r in seeded:  # keep _id stable across re-imports
        old = by_seed.get(r["seedId"])
        r["_id"] = old["_id"] if old else __import__("secrets").token_hex(12)
        if old:
            # never throw away what people added in the app: fares, hours,
            # votes, moderator checks - or a line someone hand-corrected
            for key in CARRY_OVER:
                if old.get(key) not in (None, [], {}):
                    r[key] = old[key]
            if old.get("geometry") == "user-edited":
                for key in ("points", "returnPoints", "geometry"):
                    r[key] = old.get(key)
        r["startLat"], r["startLng"] = r["points"][0]
        r["endLat"], r["endLng"] = r["points"][-1]
        if r["source"]["type"] == "openstreetmap":
            repair_osm_route(r)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(kept + seeded, ensure_ascii=False, indent=1))
    print(f"Wrote {len(seeded)} seeded routes (+{len(kept)} kept) to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
