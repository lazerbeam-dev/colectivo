#!/usr/bin/env bash
# Copies the server's nightly rider-data backups to this machine (off-server copy).
# They hold account password hashes: keep them out of git (~/lasrutas-backups by default).
set -euo pipefail
dest="${1:-$HOME/lasrutas-backups}"
mkdir -p "$dest" && chmod 700 "$dest"
rsync -az lasrutas:/opt/lasrutas/backups/ "$dest/"
ls -1 "$dest" | tail -3
