# Quant Terminal Browser

**Just Open**  [https://alex-shur.github.io/quant-terminal-browser/](https://alex-shur.github.io/quant-terminal-browser/)

For use MOEX connection install Chromium-GOST 
- [Chromium-GOST на Github](https://github.com/deemru/Chromium-Gost)
- [Chromium-GOST](https://cryptopro.ru/products/chromium-gost)

**English** · [Русский](README.ru.md)

Quant Terminal Browser runs on static hosting. The entire site is in `public/`. You can use it without an application server, a terminal account, a build step or a dependency install. The first chart opens `MOEX:SBER` with 3,000 hourly candles. Change the history length in **Settings**.

Open **HowTo** in the top tab bar and use **RU / EN** to switch guides. Read or download the Markdown files in [English](public/HowTo.en.md) or [Russian](public/HowTo.md).

To write a custom JavaScript indicator, start with the [indicator editor guide](public/HowTo.en.md#indicator-editor) and the [reference for all 60 methods of `ta`](public/HowTo.en.md#ta-methods).

The [Ehlers DSP group](public/HowTo.en.md#ehlers-dsp) has 33 studies. Choose **Autocorrelation Periodogram** to open the market cycle spectrogram.

## Instrument tabs

Click **+** above the toolbar and choose a symbol in the directory. Press **Esc** to cancel. Regular symbol search replaces the instrument in the current tab. Open the same symbol several times to compare timeframes. The **⌄** button shows all open symbols with their exchanges and intervals.

When a tab has focus, press **←** or **→** to switch charts and **Delete** to close the tab. The last tab stays open. Each chart in a multi-chart layout has its own set of tabs. A workspace saves the open tabs, active tab and chart settings. Zoom and scroll position are preserved when you switch during the same session.

## Browser limitations

The terminal fetches quotes and checks conditions in the browser tab. Background tabs can update more slowly. Checks stop when you close the tab or put the computer to sleep.

### Watchlist

**A watchlist price can go stale even while the chart continues to update.** The terminal tries to refresh the list every five seconds. It skips a cycle if the previous request is still running. For MOEX it can reuse quotes for ten seconds. The exchange may also publish delayed data.

- After a failed request, a row may keep its last price or show a dash for the change or volume. If a quote is unavailable, the terminal tries the latest daily candle.
- **Updated** below the chart refers only to the active chart. Watchlist rows have no individual timestamp for the last successful refresh.
- **All lists** requests quotes even for collapsed groups. One slow provider can hold up the whole list. If this happens, group symbols by exchange and open only the list you need.

### Other features

| Feature | What can happen | What to check |
| --- | --- | --- |
| Charts and history | A lost connection can stop the latest candle from updating. **Saved history** identifies a local copy with no live updates. | Check the last candle’s date and time. Click the source name below the chart to reload. |
| Crypto | If Binance fails, the terminal may load a spot chart in USD from Coinbase or Kraken, or a perpetual contract from Bybit. Prices and volumes can differ. | Check the source in the status bar, especially before running a backtest. |
| Search and directory | Results can be incomplete when an exchange fails to respond. | Enter a full ticker such as `MOEX:SBER` or `BINANCE:BTCUSDT`. The provider must still be reachable to load candles. |
| Screener and heatmap | Provider errors can leave the table or map empty. Technical scans skip instruments without candle data. | Refresh and scan again. The technical filter checks up to 100 of the highest-volume symbols in the filtered set. |
| Alerts and webhooks | At least 15 seconds pass between checks. With delayed data, a brief crossing can be missed. | Keep the tab open. Check HTTPS and CORS on the receiving end. Webhooks connect directly, outside the market data proxy. |
| Paper trading | Stop and limit orders are checked when prices arrive. A level can be touched while the tab is closed or the connection is down. | After a break, review open positions, pending orders and fill history. |
| Strategy tester | The tester uses the active chart’s candles. Partial history shortens the test period. | Check the dates and **Candles on chart**. Import a CSV for repeatable tests. |
| News, calendar and financials | Blocked requests to Cointelegraph, Fair Economy or Nasdaq can leave these views empty. | Review the [source test results](#data-sources-and-cors). For a CORS block, set up [your own proxy](#your-own-proxy) for that source. |

Settings, lists and drawings stay in the current browser. [Export your settings](#browser-storage) before clearing site data or moving from a local address to GitHub Pages.

## Local preview

Run the commands from `quant-terminal-browser`. The browser needs HTTP or HTTPS to load the modules.

You can use any static file server. For example, with Python run the following command.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory public
```

Open the [local site](http://127.0.0.1:8080/). If you have Node.js installed, `npm run serve` serves static files on port 4173. The `npm start` command also opens the browser.

### Temporary MOEX proxy

```sh
npm run preview:moex
```

Open the [terminal with the test proxy](http://127.0.0.1:4173/). Press **Ctrl + C** in the launch console to stop it. To use a different port on Linux, run `PORT=4174 npm run preview:moex`.

- `scripts/preview.js` listens only on `127.0.0.1`. On first launch in this mode, only MOEX uses the proxy. The test proxy address and provider selection are stored separately from your regular proxy settings.
- For public requests to `iss.moex.com`, the proxy first checks the certificate. If the certificate is untrusted or expired, it retries without verification and keeps that mode for ISS until the process stops. **MOEX data could be altered in this mode.** The status bar shows ⚠. Use this mode only for testing.
- The local proxy accepts GET requests only to permitted ISS, Yahoo Finance, Nasdaq, Fair Economy and Cointelegraph addresses. It excludes browser cookies and authorisation headers and does not follow redirects to other servers.
- The static edition starts with a blank proxy address. For direct MOEX access, the browser must trust the ISS certificate.

## Deploying to GitHub Pages

1. Place the contents of this folder at the root of a separate repository. Exclude local data, key files and logs. Review `.gitignore`.
2. In your repository, select **Settings → Pages → Build and deployment → Source → GitHub Actions**. See [GitHub’s instructions for publishing via Actions](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
3. Select **Actions → Deploy static terminal to Pages → Run workflow**. Changes under `public/` or to `.github/workflows/pages.yml` on `main` or `master` also trigger deployment.

The [deployment workflow](.github/workflows/pages.yml) uploads only `public/`. All paths are relative, including when you host the site under a path such as `/quant-terminal-browser/`. The project retains `lib/` and `server.js` for compatibility with the original tests. The browser does not load them. GitHub Pages has no local test proxy.

## Data sources and CORS

These observations come from public requests in Chromium on a test page with an address like `https://…github.io/quant-terminal-browser/`. Actual availability depends on your network, region, browser settings and provider limits.

| Source | Observed behaviour with a direct connection |
| --- | --- |
| MOEX ISS | The test browser did not trust the certificate. With a trusted connection, ISS permitted cross-origin access. |
| Yahoo Finance | CORS blocked candles and search. This also affected related Forex, CME and Indian stock data. |
| Fair Economy | CORS blocked the Forex Factory economic calendar. |
| Cointelegraph RSS | CORS blocked the crypto news feed. |
| Nasdaq | History, quote and screener requests returned an HTTP/2 error. CORS could not be confirmed as the cause. |
| Binance, Binance Data, Binance US, Binance Futures, Bybit, BloFin, Coinbase, Kraken, CoinGecko | Direct requests succeeded. Binance’s main domain responded intermittently. |
| Deriv | The public WebSocket worked. |

Through the temporary proxy, Cointelegraph RSS loaded at first, then returned HTTP 502. Nasdaq history requests also failed. A proxy can address CORS restrictions, but the upstream service and network must still be available.

To repeat the checks, run `npm run test:sources` or `npm run test:sources -- MOEX`. The script creates a local test page in Chromium and sends real requests to providers without API keys. No deployment is required.

### MOEX Passport

The terminal uses public data by default. If you have a [MOEX market data subscription](https://www.moex.com/ru/orders?realtime=), you can use an existing browser session.

1. Open **Settings → Data sources and proxy**. Click **Sign in on MOEX** and sign in on the exchange site using the same browser profile.
2. Return to the terminal, enable **Use MOEX Passport** and click **Check SBER access**. You can run the check before saving. It checks SBER only.
3. Save your settings. Once the tab reloads, each MOEX chart determines its access level from the [ISS response header](https://docshub.moex.com/docs/protocols/ISS/developer_guide/authentication) on that instrument’s candle request.

| Chart status | Meaning |
| --- | --- |
| Real time | ISS returned `granted`. The terminal still refreshes the chart with periodic requests. |
| 15 min delay | ISS returned `denied` along with data. Check your subscription for this market, your session and third-party cookie permissions. |
| Access unknown | The browser cannot see confirmation from ISS. Prices may be delayed. |
| Access denied | ISS rejected the request. Check your sign-in and subscription rights. |
| No connection | The browser could not retrieve data directly. Check your network and whether the browser trusts the ISS certificate. |

The terminal saves only the selected mode. It never requests your password, reads session cookies or writes Passport history to persistent storage. The browser decides whether to send cookies to `https://iss.moex.com/iss/`. On GitHub Pages, third-party cookie restrictions or CORS may interfere.

With Passport enabled, all MOEX requests go directly over HTTPS, including watchlist quotes. Both the temporary and custom proxies are disabled for MOEX. If the browser distrusts the certificate, stop before signing in. To return to public data and the previous proxy configuration, clear the Passport checkbox and save.

### Your own proxy

Open **Settings → Data sources and proxy**, enter a trusted HTTPS proxy URL and select the providers to route through it. Save any drafts before applying changes. A connection change reloads the tab. All other sources continue to connect directly.

- For `https://proxy.example/market`, the terminal appends `?url=` and the full encoded URL of the source.
- For another parameter name, use `https://proxy.example/market?target={url}`. The query string accepts one placeholder.
- The proxy must accept GET, return the original JSON or RSS and allow the site to read responses through CORS. Restrict domains and paths on the proxy. A proxy sees requests and can alter responses.
- This setting covers public HTTPS market data requests only. WebSockets and webhooks connect directly. Keep secrets out of the URL. The browser edition has no server-key integrations for OANDA, Alpaca or Polygon.

## Browser storage

- Workspaces, lists, drawings, the paper account and alerts live in localStorage. Downloaded history, imported CSV files and custom indicators live in IndexedDB. Changing the address, port, site path or browser profile opens a separate store.
- **Settings → Browser storage → Export settings** saves workspaces, appearance, lists, drawings, strategies and the paper account. Use **Import settings** to restore them. You can select a trusted `data/state.json` file from the original terminal. CSV files, user scripts, alerts, the proxy address and candle cache are excluded from the backup. Clearing site data deletes local records.
- For public MOEX charts, the terminal reuses completed trading dates for up to 30 days. When the date, chart length or timeframe changes, it reuses candles with the same source interval and trading board, requests missing dates and refreshes the latest session. Weekly and monthly charts refresh the current period. With MOEX Passport enabled, this history stays in the tab’s memory.
- For Binance, Bybit, BloFin, Coinbase and Deriv, requests for at least 200 native bars refresh recent bars and merge saved ones only when timestamps match. Other sources keep their usual loading behaviour. The in-memory cache lasts 1.5 to 60 seconds depending on the interval.
- IndexedDB holds up to 80 entries, including offline chart copies. The 30-day limit applies to reusing history online. An older copy can remain available offline. To request history again, choose **Settings → Clear history cache** and reopen the chart. This preserves settings, imported CSV files and indicators.
- In normal mode, a service worker saves the interface and both HowTo guides after the first successful load. If a source is unavailable, the terminal opens the latest saved chart copy for the same symbol, timeframe and history length, with its date. Click the provider name in the status bar to reload. The local proxy preview does not register a service worker.
- Alerts are checked only while the tab is open. The browser can slow down background timers. A webhook receiver must accept HTTPS requests from the browser and allow CORS.
- Code from the custom indicator editor runs in the page context. Use only code you trust. Trading in the terminal is simulated.

## Development checks

`npm test` runs unit and compatibility tests. To run `npm run test:ui` or `npm run test:sources`, install Playwright and Chromium as shown in the [CI workflow](.github/workflows/ci.yml). The UI test serves the site locally under a subpath and uses simulated provider responses.

See [LICENSE](LICENSE) and [NOTICE](NOTICE) for licensing and component credits.
