#!/bin/sh
# Seed the route list into the data volume the first time; after that the
# volume's copy is the live one (riders' edits are saved there).
set -e
mkdir -p "$DATA_DIR"
[ -f "$DATA_DIR/routes.json" ] || cp seed/routes.json "$DATA_DIR/routes.json"
exec node server.js
