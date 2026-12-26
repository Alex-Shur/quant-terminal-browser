# Troubleshooting by symptom

Use the smallest relevant check. Keep diagnostics read-only until a fix is requested.

| Symptom | Evidence and next decision |
| --- | --- |
| Missing project files | Confirm the browser project root. A public-only download lacks proxy/, certs/ and launchers. Check for an older root-level proxy.py before applying the new layout. |
| uv unavailable or wrong environment | Check uv --version and proxy/pyproject.toml. The environment is proxy/.venv. Use the locked project from the root as described in installation.md. Inspect the error before changing dependencies. |
| Port occupied | On Linux use `ss -ltnp 'sport = :4175'`, on macOS `lsof -nP -iTCP:4175 -sTCP:LISTEN`, or on Windows `Get-NetTCPConnection -LocalPort 4175 -State Listen`. Identify the executable and working directory. Avoid exposing command arguments containing keys. A stopped manager status and an unmanaged listener require different fixes. |
| Server starts but page is wrong | Inspect the actual URL and response. Background logs are in data/proxy-PORT.log. For the standard port use `tail -n 40 data/proxy-4175.log` or `Get-Content .\\data\\proxy-4175.log -Tail 40`. Redact private fields. Leave manager .run and .stop files alone. |
| 403 Local requests only | Confirm the page was loaded from the serving proxy itself. Opening a local process leaves a GitHub Pages tab on its old origin. Check that the selected route is supported there. |
| Missing history or settings | Match browser profile, scheme, hostname and port. localhost and 127.0.0.1 have separate storage. Preserve data before any reset. |
| MOEX or AI failure | Follow proxy.md or ai-models.md. Separate server reachability, certificate trust, provider access and application parsing. Record the request path, status, response type and short sanitized error. |
| Startup fails after deployment | Check the deployed subpath, JS MIME type, current static assets and service worker. Never expose the entire project root to solve a missing file. |

## Interpreting the helper

Run `check_terminal.py --help` for options. Exit 0 means the requested local checks passed. Exit 1 reports a missing file, unavailable service or mismatch. Exit 2 means invalid arguments. A sandbox that blocks loopback can also cause a failed probe.

For manual checks, GET the page and its relative js/app.js. Look for the terminal's instrumentTabs element and the script tag for js/app.js. Inspect the original HTML response for these server-injected meta names.

| Marker | Meaning |
| --- | --- |
| qt-proxy-runtime with content Python | Python proxy |
| qt-local-model | Local AI route advertised. The bundled Node preview includes it without the Python marker. |
| qt-local-preview with content moex | Market proxy enabled |
| qt-ohlcv-cache | SQLite cache advertised |

These markers describe the server configuration. Confirm the application renders, then verify the specific user-facing operation if requested. Without a local proxy, static hosting can still render the terminal.
