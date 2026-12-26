#!/bin/sh
set -eu
cd "$(dirname "$0")/proxy"
exec uv run --locked proxy.py --moex-proxy --port 4175 "$@"
