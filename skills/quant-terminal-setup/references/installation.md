# Installation and updates

## Find or obtain Quant Terminal Browser

Use the user's checkout, fork or archive when provided. For a requested fresh install with no other source, verify the project repository is reachable and clone into a free directory.

```sh
git clone https://github.com/alex-shur/quant-terminal-browser.git
cd quant-terminal-browser
```

If cloning fails, check the URL, access and network before trying a different source. Never overwrite an existing folder. An archive works for installation but lacks Git tracking.

## Pick one way to run

| Need | Start from the root | Address |
| --- | --- | --- |
| Local terminal, public MOEX and AI | `./proxyctl.sh start` or PowerShell `.\proxyctl.bat start` | `http://127.0.0.1:4175/` |
| Python with AI only | `uv run --project proxy --locked proxy/proxy.py --port 4173` | `http://127.0.0.1:4173/` |
| Node.js with AI | `npm run serve` or `npm start` to open a browser. Equivalent launchers are `.\start-term.bat` (Windows), `start-term.command` (macOS) and `./start-term.sh` (Linux) | Default 4173 |
| Node.js with market proxy | `npm run preview:moex` | Default 4173 |
| Static preview with an existing Python interpreter | `python3 -m http.server 4180 --bind 127.0.0.1 --directory public` | `http://127.0.0.1:4180/` |

Check existing listeners first. The launch scripts and Python project are optional for static hosting. The browser app requires HTTP or HTTPS. Opening index.html via file URLs can break module loading.

- Python route: check `uv --version`. If missing, use the platform's supported package manager or the [official uv installation guide](https://docs.astral.sh/uv/getting-started/installation/). Respect installation permissions. The launcher creates `proxy/.venv` from `proxy/uv.lock` with Python 3.10+ and cryptography for OAuth. To prepare it separately run `uv sync --project proxy --locked`. A previous root-level virtual environment can still belong to a running process.
- Node.js route: check the repository's `engines.node` and use a supported Node version. Normal preview requires no npm install. To check SQLite support run `node -e "require('node:sqlite')"`. Node uses the PORT environment variable. Use the URL the server prints. The browser preview entry point is `scripts/preview.js`.

## GitHub Pages

Use the browser project as the repository root. Inspect `.github/workflows/pages.yml` and confirm the artifact path is `./public`. The current workflow supports main, master and manual dispatch. For an authorized deployment choose GitHub Actions as the Pages source, then use the existing workflow. A local install or request for instructions alone does not authorize pushing or publishing.

Verify index.html and js/app.js under the actual project subpath. Check that the JS response is JavaScript and not a fallback HTML page. The Pages site cannot execute the local proxy. For selected public feeds the external HTTPS relay setting is separate. Keep credentials out of relay URLs.

## Update an existing installation

1. Identify the running command, port, browser profile and launch flags. Record only non-sensitive details. Preserve the same scheme, hostname and port to keep the same browser storage.
2. Before a risky change use **Export → Export full terminal** on the existing origin if accessible. This unencrypted download can include temporary chats, code, CSV data and paper accounts. Keep it private. It excludes unsent drafts, API keys, OAuth grants, model files and quote caches. Preserve data/, custom/ and user configuration separately. Do not clear browser storage as an update step.
3. Check `git status --short --branch` and the tracked upstream. Use `git pull --ff-only` for a clean tracked branch when an update is requested. Preserve changes and report conflicts or divergence. For an archive, stage a separate copy and compare before replacing files. Avoid destructive resets.
4. Refresh dependencies from the new lockfile if needed. Restart only the affected service within the requested scope. Reuse its flags. An older process started before the proxy folder move may require stopping from its original console.
5. Check the original URL and requested features. For stale static assets close other tabs of that origin and reopen the terminal. Use full import only when restoration is intended. It replaces current state and requires a recovery download.
