# Python proxy and MOEX

Use the actual version's proxy/README.md or proxy/README.ru.md for the full option list. From the project root run one command per action.

| Action | Linux and macOS | Windows PowerShell |
| --- | --- | --- |
| Start in background | `./proxyctl.sh start` | `.\proxyctl.bat start` |
| Check listener | `./proxyctl.sh status` | `.\proxyctl.bat status` |
| Restart in background | `./proxyctl.sh restart` | `.\proxyctl.bat restart` |
| Stop | `./proxyctl.sh stop` | `.\proxyctl.bat stop` |
| Foreground | `./start-proxy.sh` | `.\start-proxy.bat` |

Both launchers enable market routes and default to 4175. Foreground sessions accept Ctrl+C. For another port append `--port 4180` to each command. A repeated start leaves an existing server unchanged. Restart applies only the new flags, so preserve existing options such as `--verify-moex`. For a requested port move, stop the intended old instance on its original port. Check process ownership before stopping anything. A port collision alone gives no authority to terminate a process.

Direct equivalent from the project root

```sh
uv run --project proxy --locked proxy/proxy.py --moex-proxy --port 4175
```

Inside proxy/ use `uv run --locked proxy.py --moex-proxy --port 4175`. Without --moex-proxy the Python entry point omits market routes and SQLite. Without --port it reads PORT or defaults to 4173. The manager already supplies --moex-proxy and does not accept it as an extra option.

## Market checks

- Serve the page from the local proxy origin. Open Settings → Data sources and proxy and check which sources are selected. Check the chart provider, ticker, interval, warnings, replay state and whether bars came from cache. For a requested live test use a public instrument such as MOEX:SBER. Check for actual bars and timestamps. A closed market or delayed feed can produce a valid older close.
- Public ISS and six RSS feeds use certificates in certs/. The default configuration can retry without verification after a certificate error. Report the ⚠ warning and possible data tampering. Use --verify-moex for strict verification. For trust failures check the clock and certs/README.md. Avoid changing system trust or relaxing TLS as a troubleshooting shortcut. Passport uses direct browser requests and needs browser trust.
- For news, check the selected feed and manual refresh independently of candles. For CORS on a static site, distinguish an external relay from the built-in local proxy.
- With market mode, data/ohlcv.sqlite3 is shared by Python and SQLite-capable Node.js. The browser also uses IndexedDB. Historical reuse lasts up to seven days. Current MOEX and Yahoo responses may be reused for five seconds. --fresh-ohlcv skips this short reuse. --no-ohlcv-cache disables SQLite for the launch. Inspect the X-QT-Cache response header where available. Clearing history cache affects the connected shared cache too.
