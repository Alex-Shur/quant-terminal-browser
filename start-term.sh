#!/bin/sh
# Run ./start-term.sh to start Quant Terminal.
cd "$(dirname "$0")" && node scripts/preview.js --open
