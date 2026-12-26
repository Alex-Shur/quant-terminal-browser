#!/bin/sh
set -eu
cd "$(dirname "$0")/proxy"
exec uv run --locked manage.py "$@"
