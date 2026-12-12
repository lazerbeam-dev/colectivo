# Las Rutas (formerly Rutas Colectivos)

A map of Mexican colectivo / combi routes, starting with the Yucatán peninsula
tourist corridor (Cancún – Playa del Carmen – Tulum).

Built on open data: OpenStreetMap for the map and route data, OSRM for road
routing, Nominatim for place search. No Google Maps key needed.

## Run locally

```bash
cp .env.example .env      # set JWS_SECRET to any long random string
npm install
npm run server            # API on :8000 (uses JSON files in ./data when MONGO_URI is empty)
npm run serve             # app on :8080
```

## Route data

`data/routes.json` is seeded by `scripts/import_routes.py`:

- OpenStreetMap bus / share_taxi relations in Quintana Roo and Yucatán.
  Relations with missing ways are rebuilt by routing through their mapped stops.
- The Highway 307 corridor, routed along the highway between approximate
  terminal points.

```bash
python3 scripts/import_routes.py            # uses cached OSM data in data/.cache
python3 scripts/import_routes.py --refresh  # re-download from Overpass
```

Re-running replaces imported routes and keeps routes people added in the app.
Fares, hours and frequencies are not in the data yet, and every route is
`verified: false` until someone rides it.

Route data © OpenStreetMap contributors, ODbL 1.0.

Hand-made routes live in `data/curated_routes.json`; tags come from the fixed
list in `src/tags.json` (the importer rejects unknown tags).

## Directions

`GET /plan?from=lat,lng&to=lat,lng` finds up to three trips (walk → colectivo →
change → … → walk) over all routes; see `planner.js` for the assumptions
(boarding anywhere along a route, estimated speeds and waits). Waits use the
frequency riders have filled in, so plans get better as data comes in.

## Safety notes and moderators

Anyone signed in can report a safety concern on a route. Reports stay hidden
until a moderator publishes them, and published notes expire after six months
unless a moderator confirms they're still true. To make someone a moderator:

```bash
node scripts/make_admin.js someone@example.com
```

## Before production

- Map tiles: OSM's own tile servers are for light use only. Use a tile provider or self-host.
- Routing: run our own OSRM (`OSRM_URL` / `VUE_APP_OSRM_URL`) instead of the public demo server.
- Search: Nominatim's public server allows 1 request/second; same story.
