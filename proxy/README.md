# Quant Terminal Browser Python proxy

[Русский](README.ru.md) · [Terminal guide](../README.md)

The proxy serves `public/` on `127.0.0.1`. It handles market data and news, SQLite candle caching, model requests, ChatGPT OAuth, Web Search and Web Fetch. Install [uv](https://docs.astral.sh/uv/getting-started/installation/). Run the commands below from the `quant-terminal-browser` root unless indicated otherwise.

## Quick start

Run `./proxyctl.sh start --open` on Linux or macOS or `.\proxyctl.bat start --open` in Windows PowerShell. This starts a background server with MOEX and SQLite. If it is already running, open [the terminal on port 4175](http://127.0.0.1:4175/).

On first use, uv selects Python 3.10 or later, creates `proxy/.venv` and installs dependencies from `proxy/uv.lock`. Missing packages require internet access. No manual activation is needed. If upgrading from the old layout, use the commands below and leave the existing candle database in place.

## Server controls

| Action | Linux and macOS | Windows PowerShell |
| --- | --- | --- |
| Start in background | `./proxyctl.sh start` | `.\proxyctl.bat start` |
| Check port | `./proxyctl.sh status` | `.\proxyctl.bat status` |
| Restart in background | `./proxyctl.sh restart` | `.\proxyctl.bat restart` |
| Stop | `./proxyctl.sh stop` | `.\proxyctl.bat stop` |
| Run in the current console | `./start-proxy.sh` | `.\start-proxy.bat` |

Foreground mode prints messages to the console. Press **Ctrl+C** to stop. Background mode survives closing the console and writes to `data/proxy-4175.log`.

A second `start` leaves the running process unchanged. Use `restart` and repeat all desired options. When choosing a different port, include it in every command, including `status` and `stop`. For example, run `./proxyctl.sh start --port 4180 --verify-moex` for strict certificate verification on 4180. Stop that instance with `./proxyctl.sh stop --port 4180`.

### Manual startup

From the repository root with MOEX on port 4175

```sh
uv run --project proxy --locked proxy/proxy.py --moex-proxy --port 4175
```

Alternatively, run from the proxy directory

```sh
cd proxy
uv run --locked proxy.py --moex-proxy --port 4175
```

Running `uv run --project proxy --locked proxy/proxy.py` from the root without flags serves the terminal and AI routes with market proxying and SQLite disabled. The port comes from `PORT` or defaults to 4173. An explicit `--port` takes precedence. Running `python3 proxy/proxy.py` directly requires a prepared environment with `cryptography` for ChatGPT OAuth.

| Option | Effect |
| --- | --- |
| `--moex-proxy` | Enables supported market and news feeds and SQLite. Only pass this directly to `proxy.py`. The launch scripts include it automatically. |
| `--port 4175` | Sets the terminal port. The model endpoint is configured separately. |
| `--open` | Opens a browser at startup. |
| `--verify-moex` | Prevents unverified retries for public ISS requests and six MOEX RSS feeds. |
| `--fresh-ohlcv` | Skips five-second reuse of current MOEX and Yahoo responses. Historical caching stays enabled. |
| `--no-ohlcv-cache` | Disables SQLite for this run. The database file and browser cache remain intact. |

## Connections

- **Quotes and news.** Open Settings → Data sources and proxy. The initial market proxy selection includes ISS, MOEX RSS, Finam and Finmarket. The proxy uses [bundled certificates](../certs/README.md). A ⚠ marks an unverified response that could have been altered. MOEX Passport connects directly to ISS.
- **Local model.** In AI → ⚙ → Model and provider, choose Local LLM, enter a base URL such as `http://127.0.0.1:8080/v1` and select Auto or Proxy. Start the model separately. For a model on another computer, use its private IP address. In Direct mode the browser contacts the model itself, so the model server may need to allow the terminal origin through CORS.
- **Cloud model.** Select the provider in AI. To store a key on the server side, set an environment variable such as `QT_OPENAI_API_KEY` or `QT_DEEPSEEK_API_KEY` before launch. For Custom, match the HTTPS URL in settings and `QT_CUSTOM_BASE_URL`. Restart from the same shell after changing variables. Keep keys out of `public/`.
- **ChatGPT OAuth.** Open the local terminal, choose ChatGPT (OAuth) and complete sign-in in the browser. The proxy keeps credentials in `~/.config/quant-terminal/openai-oauth.json`. Do not share that file with logs.

### GitHub Pages with a local proxy

1. Start one server on the browser computer from the project root. Use `./proxyctl.sh start` (Windows `.\proxyctl.bat start`) for Python or `npm run preview:moex` for Node.js. Restart after updating the server.
2. On GitHub Pages open **Settings → Data sources and proxy → Use local proxy**. Enter `http://127.0.0.1:4175` for Python or `http://127.0.0.1:4173` for Node.js. Adjust the port if needed. You can leave the external HTTPS proxy blank.
3. Select features and click **Check connection**. Allow pop-ups and local network access in the browser. Review the site and permissions in the local window and click **Allow**. Wait for the runtime name and **Connected**, then save. The page reloads.
4. Select **AI / LLM** and use **Auto** or **Proxy** in AI settings. Keep the model address in **Base URL**, for example `http://127.0.0.1:8080/v1`. Select **ChatGPT OAuth** separately for account access. The callback runs on the local server. Requests may consume account allowances.
5. Supported market and news routes take priority over external relays. MOEX Passport connects directly to ISS. For markets, news and SQLite use `--moex-proxy`, included in both commands above. SQLite on Node.js needs `node:sqlite`. Web Search and Web Fetch are independent options.

The default site is `https://alex-shur.github.io`. For another Pages site set `QT_PAGES_ORIGIN=https://your-login.github.io` before launch, using your login without a path or trailing slash. Projects on that domain share an origin. Only approve your own requests from a trusted tab. The grant stays in tab sessionStorage, is excluded from exports and expires on proxy restart. Uncheck and save to disconnect. Starting without a reachable proxy uses the usual browser settings. Check the connection again after restoring the server.

## Cache and troubleshooting

Python and SQLite-enabled Node.js share `data/ohlcv.sqlite3` and `ohlcv-cache.sql`. Historical data can be reused for seven days. Current MOEX and Yahoo responses may be reused for five seconds. Unverified TLS responses are excluded from SQLite. The browser cache remains available if SQLite fails. Clearing history cache in settings also clears the connected shared cache.

Both proxies cache public ISS bond quotes for up to five seconds and issuer pages, coupons and principal schedules for up to 24 hours. Editable issuer records, favorites and holdings stay in the browser’s IndexedDB and are included in terminal backups. MOEX Passport connects directly to ISS. Completed trading days of bond history are cached for up to seven days. Coupon months use ISS schedules cached for up to 24 hours.

| Symptom | What to check |
| --- | --- |
| Page does not load | Run `status` for the correct port. Read the log with `tail -n 40 data/proxy-4175.log` or PowerShell’s `Get-Content .\data\proxy-4175.log -Tail 40`. |
| `Port … is occupied by an unmanaged server` | Another process owns the port. Stop it in its original console or choose another port. |
| `403 Local requests only` | Open the local URL printed by the server. Check that the page and proxy share the same host and port. |
| Settings or chats missing after a port change | Browser storage is separate for each origin. Return to the previous address or transfer data using full terminal export and import. |
| Quotes fail with `--verify-moex` | Check the system clock, certificate files and trust chain. |
| Changed options have no effect | Use `restart` with all desired flags. When moving ports, stop the old instance on its original port first. |

Leave the control files `data/proxy-<port>.run` and `data/proxy-<id>.stop` intact while running. The `status` command checks the port. Check upstream availability separately.

Run the proxy tests from the project root on temporary local ports.

```sh
uv run --project proxy --locked python -B -m unittest discover -s test -p "test_*.py"
```
