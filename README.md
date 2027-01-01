# Quant Terminal Browser

[Python proxy and server controls](proxy/README.md)

**Just Open**  [https://alex-shur.github.io/quant-terminal-browser/](https://alex-shur.github.io/quant-terminal-browser/)

For use MOEX connection install Chromium-GOST 
- [Chromium-GOST на Github](https://github.com/deemru/Chromium-Gost)
- [Chromium-GOST](https://cryptopro.ru/products/chromium-gost)

**English** · [Русский](README.ru.md)

[Quant Terminal Community License 1.0](#license) · Free for personal trading. You may sell your own independent indicators and strategies.

Quant Terminal Browser runs on static hosting. The entire site is in `public/`. You can use it without an application server, a terminal account, a build step or a dependency install. The first chart opens `MOEX:SBER` with 3,000 hourly candles. Change the history length in **Settings**.

Open **HowTo** in the top tab bar and use **RU / EN** to switch guides. Read or download the Markdown files in [English](public/HowTo.en.md) or [Russian](public/HowTo.md).

The **AI** tab offers [Trading Buddy and WebMCP](public/HowTo.en.md#ai-and-webmcp). **AI → ⚙** defaults to `deepseek-v4.1-flash` at `http://127.0.0.1:8080/v1` with a choice of OpenAI Chat Completions or Anthropic Messages. Choose Auto, Direct or Proxy under **Model and provider → Connection**. For a model on another computer, enter its private IP and port in Base URL, for example `http://192.168.1.50:11434/v1`. In Auto mode, a local Node.js or Python (`proxy/proxy.py`) launch uses the built-in proxy for `/v1`. Direct access from GitHub Pages requires CORS on the model service. WebMCP is a separate opt-in that expires on reload. Chart edits and code drafts require approval.

**AI → ⚙ → Context and output → Tool router** defaults to **Hybrid**. The terminal selects tools locally and the model can request more groups via `load_tools`. Choose **All tools** for the previous behavior.

**Python in Trading Buddy is off by default.** Enable the [Python sandbox](public/HowTo.en.md#python-sandbox) under **AI → ⚙**. The browser loads Pyodide with NumPy, Pandas and Matplotlib from jsDelivr on demand (about 23 MB). Use `/python` for local work or approve `run_python` calls from Trading Buddy and WebMCP. Python code runs in the browser without network access.

Open **AI → ⚙ → Model and provider → Provider** and select **Local LLM** for a local model server such as Maya or **Browser WebGPU** for Qwen4, Inkling 2 Mini, Neutrino 2 or Gemma 4 (E2B or E4B) in the tab. Cloud options include OpenRouter, OpenAI, DeepSeek, Anthropic, Google Gemini, Groq, Mistral or Custom. For server models, click **Load models** or enter a model ID manually. Auto routes cloud requests through the local proxy when available. On GitHub Pages without a paired proxy, the browser connects directly if the provider allows CORS. Set an environment variable such as `QT_OPENROUTER_API_KEY` before starting the proxy to keep the key on the server. Keys entered in the browser stay in tab memory until reload. See [cloud provider setup](public/HowTo.en.md#cloud-providers).

To write a custom JavaScript indicator, start with the [indicator editor guide](public/HowTo.en.md#indicator-editor) and the [reference for all 60 methods of `ta`](public/HowTo.en.md#ta-methods).

The [Ehlers DSP group](public/HowTo.en.md#ehlers-dsp) has 33 studies. Choose **Autocorrelation Periodogram** to open the market cycle spectrogram.

## Setup with an AI agent

The [quant-terminal-setup skill](skills/quant-terminal-setup/SKILL.md) helps an agent install, update and diagnose this browser edition. It runs in a coding agent with access to the project folder. You can point the agent directly to the file.

> Read skills/quant-terminal-setup/SKILL.md. Check my existing installation. Start the Python proxy with MOEX on port 4175 if needed and verify the terminal loads.

To reuse the skill outside this checkout, copy the entire `skills/quant-terminal-setup` directory, including its references and scripts, to your agent’s skills directory. In Codex use `$CODEX_HOME/skills/` or `~/.codex/skills/` if CODEX_HOME is unset. Once the skill is available, invoke it with `$quant-terminal-setup`.

For a read-only check from the repository root, run `python3 skills/quant-terminal-setup/scripts/check_terminal.py --root . --port 4175 --expect python --markets`. It checks the local server and advertised capabilities without requesting quotes or contacting a model.

## WebGPU in Firefox and Google Chrome on Linux

The model runs in the tab using wllama, without an LLM server or API key. Trading Buddy requires a hardware WebGPU adapter with `shader-f16`. This mode has no CPU fallback.

### Enable WebGPU in Firefox

If [AI Lab](https://alex-shur.github.io/quant-terminal-browser/gemma.html) cannot detect WebGPU, check the preference in the [Firefox Configuration Editor](https://support.mozilla.org/en-US/kb/about-config-editor-firefox).

1. Type `about:config` in the Firefox address bar and press **Enter**.
2. If a warning appears, click **Accept the Risk and Continue**.
3. Search for `dom.webgpu.enabled`.
4. If the value is `false`, double-click the row to set it to `true`. If it is already `true`, leave it unchanged.
5. Restart Firefox.

#### Check WebGPU and FP16 availability in Firefox

Open the terminal on `localhost` or `http://127.0.0.1:4173/`. Press **F12**, select the **Console** tab and run this code.

```javascript
const adapter = await navigator.gpu?.requestAdapter();
console.log('WebGPU:', !!adapter);
console.log('FP16:', adapter?.features.has('shader-f16'));
```

Both values must be `true` to run WebGPU models in Trading Buddy. If you see `WebGPU: false`, the browser could not access an adapter. If you see `WebGPU: true` and `FP16: false`, the selected adapter does not expose `shader-f16`.

Reopen **AI Lab** and click **WebGPU**. Before running WebGPU models in Trading Buddy, check that the expected GPU and **FP16 · да** (yes) appear. This check requires no model download.

### If the model does not fit in one WASM instance

wllama uses WebAssembly even with WebGPU enabled. The error `The model does not fit in one wasm instance (4GB)` refers to the model data and working memory on the CPU side. It can occur even when the browser detects a GPU.

1. Save your changes. Restart the local server if it was running during the update.
2. Open the same URL with `?webgpu=1`, for example [the local terminal on port 4175](http://127.0.0.1:4175/?webgpu=1). On GitHub Pages, first open the regular page to register the service worker, then follow the link in the error message.
3. Under **AI → Settings → Model and provider**, check for `JSPI: true` and `Isolation: true`. Load the model again. If using a local file, select it again. Check the backend in settings after loading.

This mode requests four threads and lets wllama distribute data across WASM instances. Cross-origin isolation can affect external resources and popup sign-in flows. To switch back, remove `webgpu=1` from the URL and reload the page.

### Check WebGPU in Google Chrome

Open [AI Lab](https://alex-shur.github.io/quant-terminal-browser/gemma.html) in regular Chrome and click the **WebGPU** badge. If it shows the GPU you want and **FP16 · да** (yes), go straight to Trading Buddy setup. This check requires no model download. The `WebGPU: Hardware accelerated` line in `chrome://gpu` alone does not confirm FP16 support.

### Start Chrome with Vulkan on NVIDIA

If Chrome finds no adapter or shows **FP16 · нет** (no), check that graphics acceleration is enabled in `chrome://settings/system`. The following flags worked in the WebGPU test on Linux with Chrome 159.0.8154.112, NVIDIA Lovelace and driver 580.159.04. Run this command in a Linux terminal.

```bash
google-chrome \
  --user-data-dir="$HOME/.config/quant-terminal-chrome" \
  --enable-features=Vulkan \
  --use-angle=vulkan \
  --enable-dawn-features=vulkan_enable_f16_on_nvidia \
  "https://alex-shur.github.io/quant-terminal-browser/"
```

- The first two graphics flags enable Vulkan and select it for ANGLE. The last flag is an experimental Dawn override for FP16 on NVIDIA only. Omit the `--enable-dawn-features` line if FP16 is already available.
- The command uses a separate, persistent Chrome [user data directory](https://chromium.googlesource.com/chromium/src/+/main/docs/user_data_dir.md) with its own terminal settings and model cache. Reuse this directory on subsequent launches. Before changing flags, fully quit the Chrome instance using this directory.
- In the new window, check the command line in `chrome://version` and open **AI Lab** again in the same window. If the adapter is still missing, check your Vulkan driver and **Problems Detected** in `chrome://gpu`. See [Chrome WebGPU troubleshooting](https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips).

### Load a WebGPU model in Trading Buddy

1. Open the [terminal](https://alex-shur.github.io/quant-terminal-browser/) in the same profile. For local hosting, run `npm run serve` or `uv run --project proxy proxy/proxy.py` from the project directory and open `http://127.0.0.1:4173/`. Diagnostics are available in [local AI Lab](http://127.0.0.1:4173/gemma.html).
2. Select **AI → ⚙ → Model and provider → Provider → Browser WebGPU**.
3. Choose any model. The default **Hugging Face** source automatically downloads the selected model when you click **Load and save**. Later loads use the site cache. If the browser clears the cache, the model downloads again. To keep a separate copy on disk, click **Download model from Hugging Face**. To open it, choose **Model source → Local file → File on this device**. GitHub Pages and the local URL use separate caches. The **Thinking** setting is saved per model along with the source, context and output limit. It defaults to on for all WebGPU models (Neutrino 2 uses medium). At 64K context or above, Qwen4 and all models with Thinking enabled default to 32,768 output tokens. Other models with Thinking off default to 16,384. A 32K window uses 16,384 tokens. A 16k window defaults to 8,192 tokens and an 8k window to 2,048. A manual limit of up to 65,536 is saved per model. Clear **Max output** and leave the field to restore automatic limits.
4. Click **Load and save**. If GPU memory runs low, free some VRAM and reduce the context from 64k to 32k, 16k or 8k. After loading, try a short prompt in **Chat** mode.

**[Qwen4-35B-A3B GSQ-RCO IQ2_S](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF)** comes in two variants. [Q2-MSE](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/tree/main/Q2-MSE) uses 19.15 GB of disk space and 5.36 GiB of RAM for PLE. [Q1](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/tree/main/Q1_0) uses 16.27 GB of disk space and 2.68 GiB of RAM for PLE.

**Qwen4-35B-A3B UD** comes in [IQ1_S](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/tree/main/IQ1_S) (13.25 GB) and [IQ2_XXS](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/tree/main/IQ2_XXS) (15.28 GB). Both default to High reasoning and Full reasoning history. For Vision use [mmproj-BF16.gguf](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/blob/main/mmproj-BF16.gguf) from the UD repository.

Hugging Face downloads the files automatically. For local loading, select both GGUF shards from the same folder. Choose the file ending in `00001-of-00002.gguf` in the first field and `00002-of-00002.gguf` in the second. For GSQ-RCO Vision also select [mmproj-Qwen4-35B-A3B-BF16.gguf](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/blob/main/mmproj-Qwen4-35B-A3B-BF16.gguf). Tarkh files are incompatible with these profiles.

Under **Memory and context → VRAM profile** choose the memory available to Qwen4. The default is **Standard · 16 GiB** with a 128K context. This profile suits 64–256K. Saved profiles take precedence. Auto uses the wllama profiles for all four variants.

| VRAM | Expert placement with MTP on Auto | Auto KV cache |
|---|---|---|
| Economy · 12 GiB | System RAM with a 7 GiB GPU cache at 64K or less and 6 GiB at 128K and 256K. MTP off | Q8_0 through 128K, Q4_0 at 256K |
| Standard · 16 GiB | All experts on GPU, MTP on | Q8_0 through 128K, Q4_0 at 256K |
| Max · 20 GiB | All experts on GPU, MTP on | Q8_0 through 256K |
| Max · 24 GiB | All experts on GPU, MTP on | Q8_0 through 512K, Q4_0 at 1M |

In **Memory and context**, set **Multi-token prediction (MTP)** to **Auto**, **On** or **Off**. Auto enables MTP from 16 GiB. On also works with cached experts. At 12 GiB and 128K, switching MTP on changes the expert cache from 6144 to 5376 MiB and the automatic batch sizes from 512/512 to 256/256. Save and reload the model to apply the profile. MTP may improve generation speed while slowing prompt processing.

PLE stays in system RAM. Built-in MTP proposes up to two tokens per step. The VRAM estimate uses measurements for the selected MTP profile and accounts for optional Vision. With Q8_0 and Q4_0, MTP adds 10% to the KV cache. Leave room for other applications. Select Auto for KV, Batch and UBatch to follow the profile. Manual overrides can increase memory use. For windows below 64K, the 64K profile uses your actual context length.

Defaults include 128k context (up to 1M on the 24 GiB profile), 32,768 output tokens, an 8,192-token reasoning budget and Q8_0 KV cache. Full mode keeps reasoning and text tool calls with results in memory for the current chat as context permits. Changing system instructions or the tool list may require recomputation. Unloading the model clears the KV cache.

**[Inkling 2 Mini IQ2_S](https://huggingface.co/ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF/tree/main)** (8.98 GB) loads from Hugging Face or the local file `Inkling-2-Mini-GSQ-RCO-IQ2_S.gguf`. For images, enable Vision and use `mmproj-Inkling-2-Mini-BF16.gguf` (0.64 GB). Vision is off by default. The default profile uses High reasoning, a 128K context and Q8_0 KV cache. Both `n_batch` and `n_ubatch` are set to 512. The runtime can reduce the internal microbatch to fit working memory. Saved context settings take precedence.

**[Neutrino 2](https://huggingface.co/shurenberg23/Neutrino-2-GGUF/tree/main)** defaults to text only. For chart screenshots, set **Model source → Hugging Face**, turn on **Images** and choose a **Vision projector**. Click **Load and save** to download the model (5.23 GB) and one projector, Q8_0 (346 MB, default) or BF16 (642 MB). Switching projectors reuses the cached model if it is still available.

If you previously selected local files, that choice is preserved. For **Local file**, select `neutrino-2-packed.gguf` and, for images, either `mmproj-Q8_0.gguf` or `mmproj-BF16.gguf`.

**Gemma 4 E2B** (3.11 GB) and **E4B** (4.98 GB) have **Images** enabled by default. Each uses its own `mmproj-F16.gguf` (0.99 GB). Choose the projector from the same repository as the model. For local loading, download both files using the links below the model selector and select them in the two file fields. For text only, turn **Images** off before loading.

See [HowTo](public/HowTo.en.md#webgpu-models-in-the-browser) for reloading and unloading the model.

## Compare LiteRT-LM and wllama in the browser

Run `npm run serve` and open [AI Lab](http://127.0.0.1:4173/gemma.html). On HTTPS hosting, open `gemma.html` beside the terminal. The test page is in Russian and runs independently of Trading Buddy.

| Model | LiteRT-LM | wllama GGUF Q4_K_M |
|---|---:|---:|
| Gemma 4 E2B | 2.39 GB | 3.11 GB |
| Gemma 4 E4B | 3.36 GB | 4.98 GB |
| LFM2-8B-A1B (MoE) | — | 5.04 GB |
| [LFM2.5-8B-A1B](https://huggingface.co/LiquidAI/LFM2.5-8B-A1B-GGUF) (MoE) | — | 5.16 GB |

1. Select the engine and model. For a speed comparison use 8k context, 512 output tokens, streaming on and images, thinking and tools off. Click **Загрузить**, then **Запустить**. Run the same prompt twice and record both runs.
2. Use **Выгрузить** to switch engines. The comparison table and JSON export include the backend. The two engines use different weight formats and report their own decoding speeds. Export before closing the page.
3. To use an existing model, choose its card and open **Выбрать локальный файл модели** before loading. For wllama, select a single GGUF of that model (other quantizations work too). For Gemma vision, select its matching `mmproj*.gguf` alongside the weights. Online vision adds about 1 GB per GGUF model. The MoE presets are text-only.

LFM2.5 always uses Thinking. Its output limit includes reasoning tokens. The default for this model is 2,048 tokens. For UD-Q4_K_S, select the same model card and load your local file. The comparison table and JSON show the quantization detected from the file name. LFM2 has Thinking disabled. Compare both decoding speed and total time to a complete answer.

Trading Buddy and AI Lab share a local build of wllama 4.1.0 (based on `3be7da8` with WebGPU expert caching and MTP for Qwen4, WASM build `7a8844fe`). The JavaScript and WASM files ship together. Use a browser with JSPI and relaxed SIMD for WebGPU. The terminal does not load the compatibility build from a CDN. LiteRT comes from jsDelivr. Hugging Face weights are cached separately by engine, profile and site address. A selected local file is read directly. Prompts and images are processed locally. The Tools preset uses simulated quotes.

Check the WebGPU badge and FP16 status. LiteRT uses WebGPU. Without WebGPU FP16, the lab uses CPU for wllama. Large CPU models need cross-origin isolation and multithreaded WebAssembly. The local preview sets the required headers only for the lab and its worker. GitHub Pages does not provide these headers by default.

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

### GitHub Pages with a local proxy

1. Start one server on the browser computer from the project root. Use `./proxyctl.sh start` (Windows `.\proxyctl.bat start`) for Python or `npm run preview:moex` for Node.js. Restart after updating the server.
2. On GitHub Pages open **Settings → Data sources and proxy → Use local proxy**. Enter `http://127.0.0.1:4175` for Python or `http://127.0.0.1:4173` for Node.js. Adjust the port if needed. You can leave the external HTTPS proxy blank.
3. Select features and click **Check connection**. Allow pop-ups and local network access in the browser. Review the site and permissions in the local window and click **Allow**. Wait for the runtime name and **Connected**, then save. The page reloads.
4. Select **AI / LLM** and use **Auto** or **Proxy** in AI settings. Keep the model address in **Base URL**, for example `http://127.0.0.1:8080/v1`. Select **ChatGPT OAuth** separately for account access. The callback runs on the local server. Requests may consume account allowances.
5. Supported market and news routes take priority over external relays. MOEX Passport connects directly to ISS. For markets, news and SQLite use `--moex-proxy`, included in both commands above. SQLite on Node.js needs `node:sqlite`. Web Search and Web Fetch are independent options.

The default site is `https://alex-shur.github.io`. For another Pages site set `QT_PAGES_ORIGIN=https://your-login.github.io` before launch, using your login without a path or trailing slash. Projects on that domain share an origin. Only approve your own requests from a trusted tab. The grant stays in tab sessionStorage, is excluded from exports and expires on proxy restart. Uncheck and save to disconnect. Starting without a reachable proxy uses the usual browser settings. Check the connection again after restoring the server.

### ChatGPT via OAuth

Open the [terminal on 4175](http://127.0.0.1:4175/) with the Python launch scripts or [on 4173](http://127.0.0.1:4173/) with `npm run serve`. Choose **AI → ⚙ → Model and provider → ChatGPT (OAuth) → Continue with ChatGPT**. Approve plan usage, return to the terminal, select a model and save. `uv` installs the Python dependencies automatically. Node.js needs no additional packages.

Access depends on the account’s permissions. On GitHub Pages enable ChatGPT OAuth on the paired proxy for the local callback. The existing **OpenAI** provider still uses an API key. See the [OAuth instructions](public/HowTo.en.md#chatgpt-oauth).

### Python proxy with uv

Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and open a console at the repository root. Run `./proxyctl.sh start --open` on Linux or macOS or `.\proxyctl.bat start --open` in Windows PowerShell. This starts a background server with MOEX and SQLite. If it is already running, open [the terminal on port 4175](http://127.0.0.1:4175/).

| Action | Linux and macOS | Windows PowerShell |
| --- | --- | --- |
| Start in background | `./proxyctl.sh start` | `.\proxyctl.bat start` |
| Check port | `./proxyctl.sh status` | `.\proxyctl.bat status` |
| Restart in background | `./proxyctl.sh restart` | `.\proxyctl.bat restart` |
| Stop | `./proxyctl.sh stop` | `.\proxyctl.bat stop` |
| Run in the current console | `./start-proxy.sh` | `.\start-proxy.bat` |

Foreground mode prints messages to the console. Press **Ctrl+C** to stop. Background mode survives closing the console and writes to `data/proxy-4175.log`.

A second `start` leaves the running process unchanged. Use `restart` and repeat all desired options. When choosing a different port, include it in every command, including `status` and `stop`. For example, run `./proxyctl.sh start --port 4180 --verify-moex` for strict certificate verification on 4180. Stop that instance with `./proxyctl.sh stop --port 4180`.

Running `uv run --project proxy --locked proxy/proxy.py` directly without flags uses port 4173 unless `PORT` is set. Add `--moex-proxy` for market data and SQLite. Use `--verify-moex` to prevent unverified retries with the [MOEX certificates](certs/README.md). Each port has its own browser storage.

See the [Python proxy guide](proxy/README.md) for all options, AI connections, caching, troubleshooting and tests.

### Temporary MOEX proxy on Node.js

You can use a launcher in the `quant-terminal-browser` folder in place of `npm start`. Run `.\start-term.bat` on Windows, double-click `start-term.command` on macOS, or run `./start-term.sh` on Linux.

Use `npm run serve` or `npm start` without the market proxy. To test MOEX, run

```sh
npm run preview:moex
```

Open the [terminal with the test proxy](http://127.0.0.1:4173/). Press **Ctrl + C** in the launch console to stop it. To use a different port on Linux, run `PORT=4174 npm run preview:moex`.

- `scripts/preview.js` listens only on `127.0.0.1`. On first launch in this mode, MOEX ISS, MOEX RSS, Finam and Finmarket use the proxy. The test proxy address and provider selection are stored separately from your regular proxy settings.
- For public MOEX ISS data and six MOEX RSS feeds the proxy checks TLS with the [bundled certificates](certs/README.md). If an issuer is missing or a certificate expires, the proxy can retry without verification. **A ⚠ warning means the data might have been altered.** To require verification, run `npm run preview:moex -- --verify-moex`.
- The local proxy accepts GET requests only to permitted MOEX ISS, MOEX RSS, Finam, Finmarket, Yahoo Finance, Nasdaq, Fair Economy and Cointelegraph addresses. It excludes browser cookies and authorisation headers and does not follow redirects to other servers.
- The static edition starts with a blank proxy address. For direct MOEX access, the browser must trust the ISS certificate.

### SQLite candle cache

With `--moex-proxy`, Python and Node.js builds with `node:sqlite` share `data/ohlcv.sqlite3` outside the website directory. No separate database server is required. If SQLite is unavailable the proxy still works. Without the market proxy, including on GitHub Pages, the terminal keeps using the browser cache alone.

- When IndexedDB has no usable history, the terminal asks the proxy for previously assembled series of closed candles. This covers public MOEX data and requests for at least 200 native bars on Binance, Bybit, BloFin, Coinbase and Deriv. Each archive holds up to 120,000 candles for 7 days. SQLite frees pages for reuse above roughly 128 MiB. The file may retain its size.
- Identical MOEX history responses for past dates can be reused for 7 days. MOEX requests including today and Yahoo Finance Chart responses may be up to 5 seconds old. Use `--fresh-ohlcv` to skip this short reuse or `--no-ohlcv-cache` to disable SQLite. For example, run `uv run --project proxy proxy/proxy.py --moex-proxy --fresh-ohlcv` or `npm run preview:moex -- --fresh-ohlcv`.
- **Settings → Clear history cache** clears local history and the connected proxy’s shared cache. Other browser profiles retain their own IndexedDB copies. MOEX Passport bypasses the proxy. Unverified TLS responses are excluded from SQLite.
- Local endpoints require `X-QT: 1`. Read with `GET __ohlcv?key=<sha256>`, write with `POST` to the same URL using JSON `{since, bars, from?, until?}`, and clear with `POST __ohlcv/clear`. Keys identify the source, instrument and native interval. Bar timestamps and range bounds are Unix seconds, while `since` is in milliseconds. Inspect the `X-QT-Cache` response header in the Network tab for `HIT`, `MISS` and `STORED`.

## Deploying to GitHub Pages

1. Place the contents of this folder at the root of a separate repository. Exclude local data, key files and logs. Review `.gitignore`.
2. In your repository, select **Settings → Pages → Build and deployment → Source → GitHub Actions**. See [GitHub’s instructions for publishing via Actions](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
3. Select **Actions → Deploy static terminal to Pages → Run workflow**. Changes under `public/` or to `.github/workflows/pages.yml` on `main` or `master` also trigger deployment.

The [deployment workflow](.github/workflows/pages.yml) uploads only `public/`. All paths are relative, including when you host the site under a path such as `/quant-terminal-browser/`. The project retains `lib/` and `server.js` for compatibility with the original tests. The browser does not load them. The proxy runs on the user’s computer.

## Data sources and CORS

These observations come from public requests in Chromium on a test page with an address like `https://…github.io/quant-terminal-browser/`. Actual availability depends on your network, region, browser settings and provider limits.

| Source | Observed behaviour with a direct connection |
| --- | --- |
| MOEX ISS | The test browser did not trust the certificate. With a trusted connection, ISS permitted cross-origin access. |
| Yahoo Finance | CORS blocked candles and search. This also affected related Forex, CME and Indian stock data. |
| Fair Economy | CORS blocked the Forex Factory economic calendar. |
| Cointelegraph RSS | CORS blocked the crypto news feed. |
| MOEX RSS, Finam RSS, Finmarket RSS | CORS may require a proxy. On MOEX charts, **News** shows a market-wide overview and individual feeds. |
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

With Passport enabled, all ISS requests go directly over HTTPS, including watchlist quotes. Both the temporary and custom proxies are disabled for ISS. Public RSS settings remain independent of Passport. If the browser distrusts the certificate, stop before signing in. To return to public data and the previous proxy configuration, clear the Passport checkbox and save.

### Your own proxy

Open **Settings → Data sources and proxy**, enter a trusted HTTPS proxy URL and select the providers to route through it. Save any drafts before applying changes. A connection change reloads the tab. All other sources continue to connect directly.

- For `https://proxy.example/market`, the terminal appends `?url=` and the full encoded URL of the source.
- For another parameter name, use `https://proxy.example/market?target={url}`. The query string accepts one placeholder.
- The proxy must accept GET, return the original JSON or RSS and allow the site to read responses through CORS. Restrict domains and paths on the proxy. A proxy sees requests and can alter responses.
- This setting covers public HTTPS market data requests only. WebSockets and webhooks connect directly. Keep secrets out of the URL. The browser edition has no server-key integrations for OANDA, Alpaca or Polygon.

## Browser storage

Use **Export → Export full terminal** for one JSON file with charts, strategies, indicator code, CSV data, AI settings, chats (including temporary ones), alerts and paper accounts. **Import full terminal** opens a preview and requires a recovery download before replacement. The file is unencrypted. Only restore trusted indicator scripts. See [full backup and exclusions](public/HowTo.en.md#full-terminal-backup).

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
## License

[Quant Terminal Community License 1.0](LICENSE) applies to the original contributions offered under it in this browser edition. [Russian translation](LICENSE.ru.md).

- Individuals may trade their own funds and keep the profits. Noncommercial research, education and testing are free.
- **You may sell independent indicators and strategies**, including by subscription. You choose the price and license and may keep the source private. Calling the API or using the strategy format is allowed. Distribute your product separately from the Terminal.
- Free public hosting and free forks are permitted. Preserve notices, identify and date changes, share the corresponding editable source and license modifications to covered material on the same terms. Donations must be voluntary and confer no benefits.
- Selling access to the Terminal, advertising-funded hosting, paid bundles, commercial white-label versions and commercial integration are prohibited for the covered material.

The original Quant Terminal by Lewis Jackson and earlier MIT grants retain their [MIT terms](LICENSE-MIT). [NOTICE](NOTICE) lists third-party components. Market data, external services and model weights have separate terms.
