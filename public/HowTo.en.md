# Quant Terminal

**User guide for the browser and server editions.** Start with an hourly chart of Sberbank shares, or load the [sample CSV](#your-own-data-and-signals) to try the terminal without a market data connection.

[Quick start](#quick-start) · [AI](#ai-and-webmcp) · [Local LLMs and CORS](#local-llms-and-cors) · [MOEX Passport](#moex-passport) · [Indicators](#indicators) · [Ehlers DSP](#ehlers-dsp) · [Custom indicators](#indicator-editor) · [Strategy tester](#strategy-tester) · [Backups](#saving-and-moving-your-data) · [Troubleshooting](#troubleshooting)

**HowTo** opens in the terminal’s language the first time you use it. The **RU / EN** buttons in the title bar switch the guide language and keep you in the same section. Use the download button to save the selected guide as `HowTo.md` in Russian or `HowTo.en.md` in English.

Choose a section on the left. On a narrow screen, use the list below the search box. Type at least two characters, such as `cache`. Press **Enter** for the next match or **Shift + Enter** for the previous one. Press **Esc** to return to the chart. The guide remembers your reading position during this session.

## Quick start

1. Click the symbol above the chart. Expand **MOEX → Stocks** in the market tree and select **SBER**. You can also type `MOEX:SBER` in the search box and press **Enter**.
2. Select **1h**, then **Chart type → Candles**. Each candle represents one hour of trading. Check the source and last refresh time below the chart.
3. Open **Indicators**, search for `EMA` and select **Exponential Moving Average**. Click the gear in the chart legend and set the length to **21**. A moving average will appear on the price chart.
4. Click **+** in the top row, select `MOEX:GAZP` and set the interval to **1D**. Switch back to **SBER**. It still has the hourly interval and the EMA.
5. Open **Watchlist** on the right. Use **Browse** to add both stocks and see their prices together.
6. Open **Workspaces** at the top, name your workspace “Stocks” and click **Save**. Use **Apply** to restore these tabs and settings later.

> If the chart is blank, click the data source below it. Read the error message and see [Troubleshooting](#troubleshooting). You can use local CSV files without a connection to an exchange.

## Editions and startup

| Feature | Browser edition | Server edition |
| --- | --- | --- |
| Where it runs | In a browser tab, including on GitHub Pages | In a browser with a running Node.js process |
| Data requests | Directly to providers or through your selected proxy | Through the terminal’s local server |
| MOEX Passport | Uses your current browser session | No Passport sign-in in this edition |
| Storage | In the browser profile for this site | In files on the server computer |
| Alert checks | While the page is running | While the server is running |

### Browser edition

If you have the site address, open it in your browser. The hosted terminal runs without installing Node.js. To host it yourself, publish the **entire contents of `public/`** and preserve its subdirectories. Place `index.html` at the root of the published site.

For local use, open a command prompt in `quant-terminal-browser` and choose a launch method.

- [Python proxy](#python-proxy) with MOEX and SQLite. Install uv and run `./proxyctl.sh start --open` on Linux or macOS or `.\proxyctl.bat start --open` in Windows PowerShell. Open `http://127.0.0.1:4175/`.
- For Node.js, use `npm start` to open a browser or `npm run serve` to start the server without opening one. Both include AI routes. The usual URL is `http://127.0.0.1:4173/`.
- `npm run preview:moex` starts a local test preview with a temporary proxy for public MOEX data. See [Data sources and proxies](#data-sources-and-proxies).

In either edition, you can use a launcher in the corresponding project folder in place of `npm start`. Run `.\start-term.bat` on Windows, double-click `start-term.command` on macOS, or run `./start-term.sh` on Linux.

Use an HTTP or HTTPS address. Double-clicking `index.html` can cause the browser to block module loading. Use the `stop` command for a background Python proxy. Press **Ctrl+C** to stop a foreground process.

### Server edition

Install Node.js 18 or later. Run `npm start` in the `quant-terminal` folder. Use `npm run serve` to start without opening a browser automatically. Visit the address printed in the console, usually `http://127.0.0.1:3777/`. Check the actual port if that one is busy. Run `npm run doctor` to check your setup.

Keep the process running. Press **Ctrl + C** in its console to stop the server. This also stops server-side alert checks.

## Finding your way around

| Area | What you can do |
| --- | --- |
| Top row | Switch and close tabs, open a new one with **+**, read **HowTo** |
| Toolbar above the chart | Choose a workspace, symbol, interval or chart type. Add indicators, compare symbols, create alerts, replay bars, change the layout, export data and open settings |
| Left toolbar | Choose the cursor, draw lines and shapes, measure ranges, annotate a chart or plan a position |
| Chart | Inspect candles and indicator values, change the scale and edit drawings |
| Right panel | Open the watchlist, alerts, calendar and news |
| Below the chart | Check the feed, last update and time zone |
| Bottom panel | Open the strategy tester, screener, heatmap, seasonals, financials, paper trading and indicator editor |

Hover over an icon for a description. Look under **⋯ More** when space is limited. The toolbar also contains theme, fullscreen and side panel controls. Click a bottom tab to open it and click again to collapse it. Drag the divider to adjust the panel height or use the expand button.

**Right-click the chart** for actions at the selected point. From here you can search for a symbol, add an indicator, create an alert, add a symbol to a watchlist, fit the data to the chart or open settings.

## Tabs and layouts

### Two ways to change symbols

- To **keep the current chart open**, click **+** in the tab strip. The symbol browser opens immediately. Select a symbol or press **Esc** to cancel. The new tab inherits the interval, chart type and indicators, and starts with an empty comparison list.
- To **replace the symbol in the current tab**, click its name, choose a watchlist row or start typing a ticker with the chart in focus.

You can open the same symbol more than once. For example, keep `SBER` on `1D` for an overview and on `15m` for detail. Click **⌄** to see all tabs with their sources and intervals. When the strip fills up, scroll it with the mouse wheel. Click **×** to close a tab. The last tab stays open.

Each tab remembers its zoom and scroll position when you switch during the same session. Reloading restores the tabs and chart settings. Use workspaces to save several arrangements.

### Displaying multiple charts

1. Under **Layout**, choose a single chart, two charts side by side or stacked, or a grid of 3, 4, 6, 8 or 16 charts.
2. Click a chart to activate it. A border identifies the active chart and the top row shows its tabs. Each grid cell has its own set of tabs.
3. For several intervals of one symbol, enable **Sync symbols** on the top toolbar and select a symbol. Set each chart’s interval separately. Turn sync off when you want different symbols.
4. You can link crosshairs in settings. Replay has a separate option for playing all charts together.

More visible charts require more candles and calculations. If loading slows down, reduce the history length or the number of visible charts.

### Workspaces and chart templates

A **workspace** saves the layout, tabs, chart settings, appearance, time zone, panel sizes and active list. Open the layers menu, enter a name and save. To update a workspace, reuse the name and confirm replacement. Apply or delete saved entries from the menu. List contents and drawings are shared across workspaces.

A **chart template** applies a chart type, interval, scale and indicator set to the selected symbol. Set up a reference chart, open **Chart templates** and save it as “Trend”. Switch to another symbol and apply “Trend”. The selected symbol stays in place.

## Symbol search

In **Symbol search**, choose an exchange and market in the tree on the left, then a row on the right. Filter by exchange, ticker or part of a name. Use the up and down arrow keys to highlight a result and press **Enter**. While the directory is loading, you can enter the full `EXCHANGE:TICKER`. The prefix distinguishes identical tickers on different markets.

| Market | Example | Notes |
| --- | --- | --- |
| MOEX stocks | `MOEX:SBER`, `MOEX:GAZP` | To specify a trading board, use `MOEX:SBER@TQBR` |
| MOEX indices and currencies | `MOEX:IMOEX`, `MOEX:CNYRUB_TOM` | Candle availability depends on the board and session |
| MOEX bonds and futures | Pick a code under **Bonds** or **Futures** | For futures, check the contract series and expiry |
| Crypto spot | `BINANCE:BTCUSDT`, `COINBASE:BTC-USD`, `KRAKEN:XBTUSD` | Prices and volumes differ by exchange |
| Perpetual futures | `BINANCE:BTCUSDT.P`, `BYBIT:BTCUSDT.P`, `BLOFIN:BTCUSDT.P` | The `.P` suffix identifies a perpetual contract |
| US stocks and ETFs | `US:AAPL`, `US:SPY` | Check the actual feed below the chart |
| Other exchanges and indices | `YAHOO:RELIANCE.NS`, `YAHOO:^FTSE` | Use the provider’s notation, including exchange suffixes |
| Currency pairs and metals | `FX:EURUSD`, `FX:XAUUSD` | Check the units of the quote |
| Futures | `CME:ES1!` | A continuous series can span several contracts |
| Synthetic indices | `DERIV:R_75` | Requires access to Deriv |
| Imported data | `CSV:DEMO` | Import `demo.csv` first |

If the directory fails to load, click **Retry**. A symbol can appear in search results even when its candle feed is unavailable.

### Comparisons and formulas

Open the first symbol, click **Compare** and find the second in the directory. The percentage scale helps you compare changes in assets with different price levels. Remove the added series with **×** in the comparison legend.

To chart a calculated series, type an expression with two operands in symbol search. Put spaces around the operator, especially `+` and `-`, to distinguish it from characters in a ticker.

- `MOEX:SBER / MOEX:GAZP` shows the price ratio at matching timestamps.
- `MOEX:SBER - MOEX:GAZP` shows the difference.
- `MOEX:SBER * 10` multiplies the price by ten.

If trading sessions differ, the result can be shorter than either input series. The terminal derives highs and lows from the two input candles and sets volume to zero. Check the currencies and interval before comparing.

## Charts and time

### Reading candles and adjusting the scale

Move the crosshair over a candle. The legend shows **O** for open, **H** for high, **L** for low and **C** for close or the latest price of a forming candle. The percentage compares the close to the previous close. Add **Volume** to see numeric volume values. The source determines the units. The last candle can change until the next interval starts.

| Goal | Action |
| --- | --- |
| View earlier candles | Drag the chart to the right |
| Return to the latest candle | When the latest candle is offscreen to the right, click **»** at the bottom right. This preserves the time scale. In replay, it returns to the current replay candle |
| Change how many candles are visible | Scroll over the chart or drag the time axis |
| Adjust the price scale | Drag the right-hand price axis up or down |
| Restore automatic scaling | Double-click the price axis |
| See all loaded candles | Right-click and select **Fit data** |
| Compare relative moves | Enable **Logarithmic price scale** on a series with positive prices |
| Change the displayed time | Click the clock below the chart and choose local time, UTC or MSK |

Hover over the status dot below the chart to check source availability. **Close in** shows the time left in the current intraday interval. **Updated** is the last successful request for the active chart. Check the feed delay and the time of the last trade separately.

### Intervals and history length

Under **Timeframes**, pick a preset or enter a custom interval such as `7m`, `2h`, `3D` or `2W`. Case matters. **1m** is one minute and **1M** is one month. Click the star to pin up to eight intervals to the toolbar. Only some providers offer one-second bars.

MOEX can supply one-minute, ten-minute, hourly, daily, weekly and monthly bars. The terminal combines smaller bars for other intervals. It accounts for Moscow time in intraday ISS data and preserves the trading date for daily bars. Changing the time zone changes how times are displayed.

Under **Settings → Chart → Bars to load per chart**, enter **200** to **50,000**. The default is 3,000. The provider may return fewer bars because of the instrument’s age, archive depth or intraday limits. Zooming changes how much of the loaded history you see.

### Choosing a chart type

| Type | What you see |
| --- | --- |
| Candles, hollow candles, bars | Open, high, low and close for each interval |
| Heikin Ashi | Smoothed, calculated candles |
| Line, line with markers, step line | A sequence of values with different ways of connecting points |
| Area, baseline, columns | Prices with shading, relative to a baseline or drawn as columns |
| Renko, Line break, range bars, Kagi, point & figure | A transformed series in which price movement determines when an element appears |

Return to regular candles when checking historical prices or reviewing trades. The shapes, prices and number of elements on transformed charts may differ from the original exchange candles.

## Settings

Click the gear on the top toolbar or open **Settings** from the chart menu. Click **Save** to apply your changes. The toolbar also has a separate light and dark theme button.

| Setting | How to use it |
| --- | --- |
| Language | Choose English or Russian. Indicator names, ticker codes and some provider messages may stay in English |
| Density | **Compact** fits more on screen, **Normal** uses the standard spacing, **Comfortable** adds room around controls |
| Bars to load per chart | Reduce this on a slow connection or increase it for longer calculations |
| Time axis | Choose **Moscow (MSK)** to check MOEX times or **UTC** to compare with a file in UTC |
| Volume on the price chart | Show or hide the volume columns. For a separate scale, add the Volume indicator |
| After placing a drawing | Choose **Back to cursor** for single drawings or **Keep the tool** to draw several objects in a row |
| Crosshair across charts | Use **Synced** to inspect the same time on multiple charts |
| Up candles, Down candles | Click the candle colour sample to choose a shade from the inline palette or enter a HEX code |
| Background | **Follow the theme** changes with the theme. Choose **My colour** to use a fixed background |
| Grid lines | Show both directions, vertical only, horizontal only or none |
| Candle borders, Wicks | Control the outlines of candle bodies and the lines showing highs and lows |
| Last price line | Show the most recent price level on the chart |

**Default look** restores the standard chart appearance. **Clear history cache** removes downloaded history. The browser edition also has [connection settings](#data-sources-and-proxies) and [settings backup and restore](#saving-and-moving-your-data).

## Drawings and measurement

Select a tool on the left, click to place points and return to **Cursor**. **Esc** exits drawing mode. Hold **Ctrl** or **Cmd** on a Mac to snap to a candle’s open, high, low or close. Hold **Shift** to constrain the direction to 45° steps.

| Tool | How to place it |
| --- | --- |
| Trend line, ray, extended line | Choose two points. The segment ends at the points, a ray continues in one direction and an extended line continues in both |
| Horizontal line, horizontal ray, vertical line | Click the desired price or time. A ray begins at the point you select |
| Parallel channel | The first two points set the direction and the third sets the width |
| Rectangle | Mark opposite corners of the area |
| Fib retracement | Mark the start and end of the move. Point order sets the direction of the levels |
| Price range / measure | Select the start and end points and read the change between them |
| Long position, short position | Mark an entry and levels on the chart. This drawing places no orders |
| Text note | Click where you want the label and enter the text |

Right-click a line or the inside of a rectangle and choose **Drawing settings**. Adjust colour, thickness, line style, opacity and caption. Check the sample line. Click **Apply** to save or press **Esc** to cancel. You can also edit drawings added by Trading Buddy. Right-clicking an empty area opens the usual chart menu.

Select a drawing with the cursor. Drag the object to move it or drag its control points to resize it. **Delete** or the trash button removes the selected object. The separate **×** button on the left removes all drawings for the current symbol after confirmation. Drawings are shared across workspaces.

For an alert on a crossing, select a trend line, ray or horizontal level and click the **bell** on the left toolbar. Review the condition in the form. After moving a drawing, recheck the saved alert condition.

## Indicators

1. Open **Indicators** and search by name or abbreviation. Click the star to add an indicator to **Favorites**.
2. Choose a row. **On price** puts the plot on the price chart. **Own pane** gives it a separate area and scale.
3. Click the gear in the legend. Choose the inputs and timeframe. Try length 14 for **RSI** or 21 for **EMA**. Under **Appearance**, expand a line to choose from 80 colours in the inline palette or enter a HEX code such as `#2962ff` or `#09c`. An outline marks the selected shade. Use the arrow keys to move between swatches and **Enter** or **Space** to select one. Choose **Thickness** from 1 to 4 pixels and a **Line style**. The sample updates immediately. Click **Apply** to save.
4. Move the crosshair between candles and compare the values in the legend. The eye hides a plot temporarily. **×** removes the indicator. Save a useful combination under **Chart templates**.

Right-click an indicator line or its name in the legend and select **Indicator settings**. The menu shows the name and parameters, for example **EMA 21**. If a separate pane contains one indicator, right-click anywhere in its plot area. For overlapping lines, use the corresponding legend row.

**Automatic colours.** Add several EMAs with different periods. Each new line takes the next of 20 colours, then the sequence repeats. Each chart tab remembers its position. Removing an indicator leaves the others unchanged. Special colours such as bullish and bearish pairs are preserved. Each custom output without `color` gets the next shade. Explicit colours take precedence.

Trading Buddy and WebMCP share the chart palette. Try “Add EMA 9, 21 and 55 with automatic colours.” To request a specific colour, pass `color` as `#RRGGBB` to `add_indicator` or `update_indicator`.

Set **Opacity** with the slider or enter a percentage. At 100% the plot keeps its original colour. At 50% it has half the original opacity. At 0% it disappears while calculations and legend values remain available. Dots and histogram bars also have opacity settings. For example, keep both MACD lines at 100% and dim the histogram to 35%. **Esc** discards edits. **Defaults** restores the inputs and [appearance defined in the indicator code](#indicator-outputs).

If a source field is available, choose the close, another price field or an output of a previously added indicator. For instance, add RSI, then a moving average and set its source to RSI.

To calculate on a higher timeframe, choose it in the indicator settings. On a **5m** chart, a **1h** indicator shows one value across all 12 bars of each hour. For example, at 11:20 the points from 10:00 through 10:55 show the final value for 10:00–11:00. The line connects 10:55 to the next value at 11:00. The points from 11:00 through 11:20 update together.

The final value becomes known only when the hour closes. Use **Bar replay** to see what was known at a particular bar. At the 10:20 step, the terminal builds the current hourly candle from the five visible bars from 10:00 through 10:20 inclusive.

**Shift (bars)** in the indicator settings counts bars of the indicator’s own timeframe. **0** shows the current period. Set **1** to display the previous bar’s value on the current bar or **2** to go back two bars. Trading breaks are skipped.

For example, on a **5m** chart set the indicator timeframe to **1h**, enter **1** for the shift and click **Apply**. Every point from 11:00 through 11:55 will show the result for 10:00–11:00. The legend shows the shift. Points with insufficient history remain blank.

A negative shift moves the line to the left. With **−1**, historical points show the next bar’s value, which was unknown at the time. Replay uses only bars reached so far. Volume profiles have no shift setting.

**Time anchors.** For Anchored VWAP, click the first candle. To move the anchor, open settings and click **Pick on chart**. Press **Esc** to cancel. Try scrolling a chart with VPVR. Its profile tracks the visible range, SVP uses sessions and FRVP uses a selected range.

### Plot types and fills

Click the indicator gear, open **Appearance** and expand the output you want to edit. Choose **Plot type** for each output independently and click **Apply**. Calculations, signals and historical values stay the same.

| Type | What the chart shows |
| --- | --- |
| Line, Line with markers, Dots | Connected values, a line with a mark at each bar, or individual points |
| Step line, Curved line | Steps between observations or a curve through the points. The curve only changes the drawing |
| Histogram | Columns extending from the base value to the plotted value |
| Area | A line shaded down to the bottom of the pane |
| Baseline | Different colours above and below a chosen level |
| Candles, Bars | OHLC supplied by a script. For a numeric series the previous value opens the bar, the current value closes it and the body sets both extremes |
| Band, Cloud | Fill between two outputs of the same indicator. A cloud switches colour when the boundaries cross |

**Bollinger Bands.** Set **Upper** to **Band** and choose **Lower** under **Fill to**. Set fill opacity to 25% and enable **Gradient**. Configure the fill on just one edge. Band and Cloud require a second output.

**Ichimoku Cloud.** Set **Leading span A** to **Cloud** and fill to **Leading span B**. Use **Primary** for A above B and **Secondary** for A below B. Keep the second line straight to match both boundaries exactly. Missing values and explicit breaks split the fill.

**Colour by.** For RSI, choose **By value** and set the base to 50. Values below 50 use the secondary colour and values at or above 50 use the primary colour. **By direction** uses the secondary colour when the value falls from the previous indicator bar. **Single colour** overrides automatic column colours, for example on MACD. **Automatic** preserves scripted histogram colours and distinguishes rising and falling candles.

Area, Baseline, Band and Cloud have a separate **Fill opacity**. It multiplies the overall plot opacity. For example, 80% and 25% give 20%. Gradient fades the fill towards the bottom, or towards the chosen level for Baseline.

### Built-in indicator reference

Search for the names and abbreviations below. Load enough history for long periods. The first values in a series may be blank while the indicator collects enough bars.

| Purpose | Search terms |
| --- | --- |
| Price smoothing | SMA, EMA, WMA, VWMA, HMA, DEMA, TEMA, SMMA / RMA, ALMA, LSMA, McGinley Dynamic |
| Multiple averages | MA Cross, Moving Average Ribbon, Guppy Multiple Moving Average |
| Volume- or time-weighted prices | VWAP, Anchored VWAP, TWAP |
| Bands and channels | Bollinger Bands, Bollinger Bands %B, Bollinger BandWidth, BBTrend, Keltner Channels, Donchian Channels, Envelope |
| Dispersion and range | ATR, Standard Deviation, Historical Volatility, Relative Volatility Index |
| Price position and momentum | RSI, RSI Candle Colours, Connors RSI, Stochastic, Stochastic RSI, MACD, CCI, Williams %R, Fisher Transform, ROC, Momentum |
| Oscillators | Chande Momentum Oscillator, Rank Correlation Index, TRIX, Awesome Oscillator, Ultimate Oscillator, True Strength Index, SMI Ergodic, PPO |
| Changes in momentum | Coppock Curve, Know Sure Thing, Detrended Price Oscillator, Elder Ray, Balance of Power, Relative Vigor Index |
| Trend direction and strength | DMI / ADX, ADX, Aroon, Vortex, Choppiness Index, Chop Zone, Trend Strength Index, Mass Index |
| Trend lines and stops | Parabolic SAR, Supertrend, Volatility Stop, Chande Kroll Stop, Ichimoku Cloud, Williams Alligator |
| Extremes and levels | Pivot Points Standard, Previous Day High/Low, Pivot Points High Low, Zig Zag |
| Volume and money flow | Volume, MFI, OBV, Chaikin Money Flow, Accumulation/Distribution, Chaikin Oscillator, Price Volume Trend |
| Price movement and volume | Ease of Movement, Elder Force Index, Klinger Oscillator, Volume Oscillator, Net Volume |
| Volume profiles | VPVR, SVP, FRVP |
| Patterns and regimes | Candlestick Patterns, Williams Fractals, Markov Regime |

If a feed supplies no volume, check the raw candles before using volume-based studies. Zig Zag and fractal extremes may be confirmed several bars after the point marked on the chart.

### If Zig Zag is missing

In the legend, **Zig Zag 0.5% 10** shows the price movement threshold (**Deviation (%)**) and the minimum number of bars between confirmed pivots (**Depth**). On the chart, the threshold defaults to **0.5%** for intraday indicator timeframes, including **5m** and **15m**, and **5%** for daily and higher timeframes. A manually entered threshold stays fixed across timeframes. **Defaults** restores automatic selection and resets the other indicator settings.

If the loaded history has no line segments, click **No legs · Settings**. Try lowering **Deviation (%)** to `0.2` or loading more bars. The line ends at the latest extreme, so it may stop before the current bar. The default threshold for `ta.compute` and strategy rules remains 5%.

## Ehlers DSP

Open **Indicators** and search for `Ehlers DSP` to see all 33 studies. Super Smoother, Ultimate Smoother, MAMA + FAMA, FRAMA, Decycler, Instantaneous Trendline, Butterworth Filter, Gaussian Filter, Laguerre Filter and Ehlers Filter overlay price. The other studies open in separate panes when applied to prices. Use the gear to set the source, timeframe, shift, colour and line style.

- **Adaptive studies** use Dominant Cycle Period on their own timeframe. At a measured period of 28 bars, Adaptive RSI, Adaptive Stochastic and Adaptive Center of Gravity use the last 14 bars. If the period grows to 40 bars, the window grows to 20. Adaptive Cyber Cycle varies the filter coefficient and Adaptive Momentum varies the lookback for price change. Period estimation needs at least 33 consecutive samples and some price movement.
- **Inverse Fisher Transform** defaults to RSI(5) on the selected price, followed by WMA(9) and the transformation. To use an existing RSI, add it first. In the Inverse Fisher settings select **Oscillator 0–100**, pick the RSI output as the source and keep the chart timeframe. For an already centred signal choose **Raw**. The result appears on its own scale from −1 to 1.
- **Hilbert Transform** shows phase in degrees and period in bars. A change from 359° to 0° marks the start of a new phase rotation. Add Dominant Cycle Period to see the period on its own scale. In **Super Passband Filter**, +RMS and −RMS show the root mean square amplitude over the selected window.
- **Ehlers Stochastic** and **Adaptive Stochastic** use levels of 0.2 and 0.8. Smoothing may briefly push the line outside 0–1. **Adaptive RSI** uses a 0–100 scale.

### Market cycle spectrogram

1. Search for `spectrogram` or `acp` and click **Autocorrelation Periodogram**. Drag the divider above the new pane upwards for a taller map.
2. Time runs horizontally. The vertical scale shows periods in bars of the **indicator timeframe**. A period of 24 on 5m represents 120 trading minutes. Set the indicator to 1h on the same chart and it represents 24 hourly bars.
3. Move the crosshair over a cell to read its period and relative power at the top. Dark blue shows weak cycles, teal shows intermediate power and gold marks the strongest cycles. The scale uses a gradually decaying maximum. A reading of 80% describes power relative to that maximum. It gives no probability of a successful trade.
4. The default range is **10–48** bars with a **3**-bar correlation window. The map starts after 53 consecutive source values. With other settings, the first column requires `maxPeriod + window + 2` samples.
5. The white line is the power-weighted mean of periods with at least 50% power. When none qualify, the line breaks and the map remains. You can change the line colour and style. Use the numeric `period` output for rules and CSV exports.

**Dominant Cycle Period** independently estimates a 6–50 bar period with a Hilbert transform. Its result may differ from the white spectrogram line. **MESA Sine Wave** uses this estimate to measure phase. Lead Sine is 45° ahead of Sine in phase. Both use only bars available at that time.

[JavaScript methods](#ta-methods) · [IDs and settings](#tacompute-directory)

## Indicator editor

A custom indicator in Quant Terminal is a JavaScript module with a `calc(bars, p, ta)` function. The terminal runs it on candle history and plots the result. You need a `name` of 1 to 80 characters and a `calc` function. Start with the example below or jump to a reference section.

[Inputs](#indicator-inputs) · [Outputs and styling](#indicator-outputs) · [ta reference](#ta-methods) · [Complete examples](#indicator-examples) · [ta.compute directory](#tacompute-directory)

| Module component | Purpose | Example |
| --- | --- | --- |
| `inputs` | Describes the fields in the settings window | A length field with an initial value of 14 |
| `p` | Holds the current field values | `p.length` becomes 21 when you enter 21 in settings |
| `bars` | Contains the candles, oldest first | `bars[i].close` is the close of candle `i` |
| `ta` | Provides calculation functions | `ta.ema(prices, p.length)` calculates an EMA series |
| `outputs` | Specifies which numeric series to display and how to plot them | A line with the key `value` |
| `return` in `calc` | Passes the calculated arrays back under the same keys | `return { value: average }` |

### Plot your first line in five steps

1. Open an hourly chart with at least 50 bars. Click **Indicator editor → New indicator** at the bottom.
2. Enter `demo-ema` in the field above the code, without an extension. This determines the file name and ID. The `name` inside your code is the display name in the catalog and on the chart.
3. Replace the entire template with the following code. Copy from `export default` through the final closing brace.

```js
export default {
  name: "Demo EMA",
  overlay: true,
  inputs: [
    { key: "length", label: "Length", type: "int", default: 14, min: 1 },
    { key: "source", label: "Source", type: "source", default: "close" }
  ],
  outputs: [
    { key: "value", label: "EMA", kind: "line",
      color: "#e5a331", lineWidth: 2, lineStyle: 2, opacity: 80 }
  ],
  calc(bars, p, ta) {
    const prices = ta.source(bars, p.source)
    const average = ta.ema(prices, p.length)
    return { value: average }
  }
}
```

4. Click **Save and add to chart**. Find “Demo EMA” in the legend. Click its gear, change the length to 21 and click **Apply**. Add the built-in 21-bar EMA with the same source. The lines should coincide.
5. When editing an indicator already on the chart, select **Edit** beside its file and click **Save** after making changes. **Save and add to chart** adds another instance. Each instance has its own settings.

### What calc receives

The first candle is at index `0` and the last at `bars.length - 1`. For candle `i`, `prices[i]` and `average[i]` refer to the same time. Each `bars[i]` has `time`, `open`, `high`, `low`, `close` and `volume` fields. Time is in Unix seconds. To display the timestamp in JavaScript, use `new Date(bars[i].time * 1000).toISOString()`.

Consider four closes, `[10, 12, 14, 16]`. Calling `ta.sma(prices, 3)` returns `[NaN, NaN, 12, 14]`. Keeping the two empty positions aligns the first valid average with the third candle, when three prices are available.

- `calc` runs synchronously on the entire supplied series. Return an object containing arrays. Calculate each moving average once before you loop through the candles.
- Treat `bars` and `p` as read-only inputs. Create sums and counters inside `calc`. The terminal may call it again for the same period, another symbol or another instance.
- For a result at candle `i`, use only indices `0` through `i`. A condition using `bars[i + 1]` looks into the future. Check `i > 0` before reading the previous candle.
- A chart runs the calculation on the displayed candle type. The strategy tester uses the original bars. To compare results, use regular candles and the same interval, source and settings.
- The editor runs JavaScript. You can also import the output of a Python program or another platform into the tester as a [CSV signal](#your-own-data-and-signals).

### Where the code lives

The file `demo-ema.js` has the ID `custom:demo-ema`. For compatibility across editions, use Latin letters, digits and hyphens for the file name. You can use other languages in `name` and `label`. Save under a different file name to create an independent variation.

In the browser edition, code lives in IndexedDB for the current site. Keep a separate copy of the source because settings exports omit it. In the server edition, the files are under `custom/`. You can place your own `.js` file there and load it on the next launch. Saved indicators appear in **Indicators → Custom** and in the editor list.

> Use only code you trust. A module can access the terminal page in the browser. The server edition also runs it in Node.js. The trial calculation on save checks the format and the calculation but does not restrict the script’s permissions.

## Indicator inputs

`inputs` is an array of field definitions. Omit it if you have no settings. Each field needs a `key`, `type` and `default`. Provide a clear `label` as well. Read the field inside `calc`, for example as `p.length`. If you hardcode `14` in the formula, changing the length in settings will have no effect.

| Property | What to provide |
| --- | --- |
| `key` | A unique input name. Start with a Latin letter, then use Latin letters, digits or `_`. Case matters |
| `label` | A caption for the settings window, such as `"ATR length"` |
| `type` | One of the five types below |
| `default` | An initial value of the correct type. Enter numbers without quotation marks |
| `min`, `max` | Optional numeric bounds. Check valid ranges in your code too, as the form may allow values outside these limits |
| `options` | Required for `select`. Supply a nonempty array of strings and use one of them as the exact `default` |

### Five field types

Each definition below is one element of the `inputs` array. You can combine them in a single module.

| Type | Definition | What to read in calc |
| --- | --- | --- |
| `int` | `{ key: "length", label: "Length", type: "int", default: 20, min: 1 }` | `p.length` is an integer |
| `float` | `{ key: "mult", label: "Width", type: "float", default: 1.5, min: 0 }` | `p.mult` is a numeric multiplier |
| `select` | `{ key: "method", label: "Average", type: "select", options: ["EMA", "SMA"], default: "EMA" }` | `p.method` is the string `"EMA"` or `"SMA"` |
| `source` | `{ key: "source", label: "Price", type: "source", default: "hlc3" }` | `ta.source(bars, p.source)` gives you the selected series |
| `time` | `{ key: "start", label: "Start", type: "time", default: 0 }` | `p.start` is a Unix timestamp in seconds or `0` until you select a point |

For an on/off switch, use `select` with `["Yes", "No"]` and check `p.enabled === "Yes"`. The editor has no separate `bool` type. For a positive integer period, check `Number.isInteger(p.length) && p.length > 0`.

### Price, volume and another indicator’s output

A `source` field always has the key `"source"`, so you can define only one. When a formula needs several series at once, call `ta.source` for each. For example, `ta.source(bars, "high")` and `ta.source(bars, "low")` give you two arrays of equal length.

| Source name | Value for each candle |
| --- | --- |
| `open`, `high`, `low`, `close` | Open, high, low or close. Calling `ta.source(bars)` selects `close` |
| `hl2` | `(high + low) / 2` |
| `hlc3` | `(high + low + close) / 3` |
| `ohlc4` | `(open + high + low + close) / 4` |
| `hlcc4` | `(high + low + 2 * close) / 4` |
| `volume` | Bar volume, or 0 if missing. Call `ta.source(bars, "volume")` in your code. The price list in the settings window omits this option |

To smooth RSI, add it to the chart, open the settings for “Demo EMA” and choose the RSI output under **Source → Another indicator**. Leave the timeframe at **Same as chart**. The terminal supplies the selected value as `open`, `high`, `low` and `close` and sets `p.source` to `"close"`. The average appears in the source indicator’s pane. Time and volume stay unchanged.

A separate higher timeframe uses the candles from that interval. In this mode, the close replaces the output selected from another indicator. To calculate both series on the higher timeframe, call `ta.compute` inside your module.

### Starting candle

The `time` field works well for cumulative calculations. Adding the indicator through **Indicators** prompts you to click a bar for the first time anchor. After adding it from the editor, click the gear and use **Pick on chart** beside the field. You can also enter a date and time in the browser’s local time zone.

You decide how to interpret zero. For instance, `if (p.start && bar.time < p.start) return NaN` skips bars before the selected date. With `p.start === 0`, the calculation begins at the first available bar.

## Indicator outputs

The property is **`outputs`** in the plural, even for one line. Each entry describes one plot. In the result of `calc`, the key for that plot must point to an array of numbers or, for candles and bars, OHLC objects. For example, for the keys `upper` and `lower`, return `{ upper: topValues, lower: bottomValues }`. If your variables are already named `upper` and `lower`, write `return { upper, lower }`.

| Output property | Rule |
| --- | --- |
| `key` | Required and unique among outputs. Use the same naming rules as for `inputs`. This key is what you select in alert and strategy conditions |
| `label` | A readable caption, such as `"Upper band"` |
| `kind` | `line` (default), `linemarkers`, `step`, `curved`, `dots`, `histogram`, `area`, `baseline`, `candles`, `bars`, `band`, `cloud` |
| `colorBy` | `"auto"` (default), `"fixed"` for a single colour, `"value"` to compare with `baseValue`, or `"direction"` to compare with the previous sample |
| `downColor` | Secondary `"#RRGGBB"` colour. Defaults to `"#ef5350"`. Used for falling values, values below the threshold, down candles or the lower side of a cloud |
| `baseValue` | Numeric threshold for `value`, histogram origin or `baseline` level. Defaults to 0 |
| `fillTo` | Required for `band` and `cloud`. Key of a different output in the same `outputs` array, for example `"lower"`. Output order is arbitrary |
| `fillOpacity` | Integer percentage of fill from 0 to 100. Defaults to 25 |
| `gradient` | Set to `true` for a fading fill on `area`, `baseline`, `band` or `cloud`. Defaults to `false` |
| `color` | Supply a colour such as `"#2962ff"`. Hex format works with the settings colour picker |
| `lineWidth` | An integer from 1 to 4 for a line. Defaults to 1 |
| `opacity` | An integer percentage from 0 to 100. Defaults to 100. Use `80` to retain 80% of the original colour opacity |
| `lineStyle` | The default stroke for a line. Use an integer from 0 to 4. Omit it for a solid line |

If you omit `outputs` entirely, the terminal adds one orange line named `value`. Return `{ value: array }` from the function. If you define `outputs` yourself, include at least one entry. An empty array `[]` fails custom indicator validation.

### How to set a line style in code

In the `outputs` array, add `lineStyle` next to `color` on the line you want to style. In “Demo EMA”, `lineWidth: 2, lineStyle: 2` draws a dashed line two pixels wide. For a dotted line of the same width, change only `lineStyle: 2` to `lineStyle: 1`. Leave `calc` unchanged.

| Value in code | Line style in settings |
| --- | --- |
| `lineStyle: 0` | Solid |
| `lineStyle: 1` | Dotted |
| `lineStyle: 2` | Dashed |
| `lineStyle: 3` | Long dash |
| `lineStyle: 4` | Sparse dots |

Use a number without quotes. Each line has its own style. The [ATR channel example](#indicator-examples) uses dashed bands and a solid centre line. The `lineStyle` field has no effect on `kind: "histogram"` columns, individual markers or horizontal `levels`.

If the chart still shows the previous style after a code change, click the indicator’s gear. Saved plot type, colours, fills, thickness, opacity and line style take precedence for that instance. **Defaults** restores the appearance from the code and also resets the inputs and shift.

### Where to plot the result

- `overlay: true` draws in the price pane. This is the default and works well for averages, levels and channels.
- `overlay: false` creates a separate pane, useful for RSI or histograms. Set `levels: [30, 50, 70]` alongside `outputs` in the module to add dashed horizontal lines.
- All outputs in a module share a pane. Putting a price line and a 0/1 signal on one scale may compress the price chart. Use `markers` to mark points on the price chart or `overlay: false` to plot a separate signal.

### What to return from calc

**Every numeric array** must have `bars.length` elements. Use ordinary JavaScript arrays. Use `NaN` or `null` for unavailable points. For calculations and signals, `NaN` is usually preferable because JavaScript can convert `null` to zero in arithmetic. Check values with `Number.isFinite(x)`. Convert `true` and `false` into `1` and `0` for numeric outputs, for example with `cross.map(Number)`.

You can return additional fields alongside your numeric outputs. Leave these fields out of `outputs`.

| Result field | Format and purpose |
| --- | --- |
| `markers` | An array of just the events that need markers on the price chart. Take each timestamp from `bars[i].time` |
| `colors` | One colour per bar, shared by all histograms in automatic mode |
| `barColors` | An array of `bars.length` colours for the price candles themselves. Use `null` to keep a candle’s original colour |
| `breaks` | An array of flags. When `breaks[i] === true`, a line breaks just before point `i`. Useful at session boundaries |

A sample `markers` entry is `{ time: bars[i].time, position: "belowBar", shape: "arrowUp", color: "#26a69a", text: "RSI" }`. Use `"aboveBar"`, `"belowBar"` or `"inBar"` for `position` and `"arrowUp"`, `"arrowDown"`, `"circle"` or `"square"` for `shape`.

Leave the timeframe at **Same as chart** to display markers and candle colours. Recolouring applies to regular candles, hollow candles and bars. Use a numeric output for an alert condition. A marker by itself cannot trigger an alert.

## ta methods

The third argument of `calc(bars, p, ta)` exposes 60 methods. There is no library to import or HTTP request to make. Call these functions directly inside `calc` in either edition.

**Reading the tables.** `bars` is an array of candles. `s` is a numeric array, for example `const s = ta.source(bars, "close")`. For `v`, use `const v = ta.source(bars, "volume")`. The period `n` is measured in bars. In a signature, `n = 14` means the function uses 14 if you omit that argument. For instance, `ta.atr(bars)` and `ta.atr(bars, 14)` give the same result.

Most methods return an array the same length as the input series. The elements of `crossover` and `crossunder` are booleans. The results of `macd`, `supertrend`, `dmi`, `mama`, `mesaSineWave`, `instantaneousTrendline`, `superPassbandFilter`, `hilbertTransform`, `autocorrelationPeriodogram` and `compute` are objects with named fields.

### Sources and rolling windows

| Call | Result | Example |
| --- | --- | --- |
| `ta.source(bars, name = "close")` | Array of prices or volumes. See [all sources](#indicator-inputs) | `ta.source(bars, "hlc3")` |
| `ta.change(s, n = 1)` | Signed difference `s[i] - s[i - n]` in the units of the series | `ta.change(s, 5)` |
| `ta.sum(s, n)` | Sum of the last `n` points, including the current one. All `n` values must be present | `ta.sum(v, 20)` |
| `ta.highest(s, n)` | Highest value in the window, including the current point | `ta.highest(ta.source(bars, "high"), 20)` |
| `ta.lowest(s, n)` | Lowest value in the window, including the current point | `ta.lowest(ta.source(bars, "low"), 20)` |
| `ta.stdev(s, n)` | Population standard deviation, with variance calculated using a divisor of `n` | `ta.stdev(s, 20)` |
| `ta.dev(s, n)` | Mean absolute deviation from the simple average within the window | `ta.dev(s, 20)` |
| `ta.linreg(s, n, offset = 0)` | Value of the linear regression line at `n - 1 - offset` in the current window. Use `n` of at least 2 | `ta.linreg(s, 30)` |

To detect a breakout above the **previous** 20 candles, calculate `const highs = ta.highest(ta.source(bars, "high"), 20)` and test `i >= 20 && bars[i].close > highs[i - 1]`. The current candle’s high is already included in `highs[i]`. For missing values and empty windows, also check `Number.isFinite`.

### Moving averages

| Call | Calculation | Example |
| --- | --- | --- |
| `ta.sma(s, n)` | Simple average of a complete window | `ta.sma(s, 20)` |
| `ta.ema(s, n)` | Exponential moving average with coefficient `2 / (n + 1)` | `ta.ema(s, 9)` |
| `ta.rma(s, n)` | Wilder’s smoothing with coefficient `1 / n` | `ta.rma(s, 14)` |
| `ta.wma(s, n)` | Linearly weighted average. The latest point has weight `n`, the oldest has weight 1 | `ta.wma(s, 10)` |
| `ta.vwma(s, v, n)` | Volume-weighted average. Pass the volume array second. Zero total volume gives `NaN` | `ta.vwma(s, v, 20)` |
| `ta.hma(s, n)` | Hull moving average based on short, full and smoothing WMAs | `ta.hma(s, 21)` |
| `ta.dema(s, n)` | Double EMA calculated as `2 * EMA1 - EMA2` | `ta.dema(s, 20)` |
| `ta.tema(s, n)` | Triple EMA calculated as `3 * EMA1 - 3 * EMA2 + EMA3` | `ta.tema(s, 20)` |
| `ta.alma(s, n, offset = 0.85, sigma = 6)` | Arnaud Legoux moving average with Gaussian weights. `offset` sets the centre and `sigma` affects the width | `ta.alma(s, 9, 0.85, 6)` |

EMA and RMA start with the mean of the first `n` valid values. In DEMA and TEMA, each successive EMA smooths the previous one. On an uninterrupted series with a length of 10, the first valid EMA appears on bar 10, DEMA on bar 19 and TEMA on bar 28.

### Range, momentum and trend

| Call | Return value |
| --- | --- |
| `ta.tr(bars)` | True range. First bar is `high - low`. Thereafter use the largest of the bar’s range and the absolute distances from its high and low to the previous close |
| `ta.atr(bars, n = 14)` | Average true range in price units. Equivalent to `ta.rma(ta.tr(bars), n)` |
| `ta.rsi(s, n = 14)` | RSI based on smoothed gains and losses. You need at least 15 prices for 14 changes |
| `ta.macd(s, fast = 12, slow = 26, signal = 9)` | Object `{ macd, signal, hist, colors }`. `macd` is fast EMA minus slow EMA. `signal` is the EMA of that difference. `hist` is MACD minus the signal line. `colors` supplies the column colours |
| `ta.supertrend(bars, factor = 3, len = 10)` | Object `{ st, dir }`. `st` is the line and `dir` is the direction. Once ATR is available, `-1` indicates an uptrend and `1` a downtrend. Pass the multiplier first, then the ATR length |
| `ta.psar(bars, start = 0.02, inc = 0.02, max = 0.2)` | A single array of Parabolic SAR values. The numbers set the initial acceleration, increment and upper limit |
| `ta.dmi(bars, diLen = 14, adxLen = 14)` | Object `{ plus, minus, adx }` containing +DI, −DI and ADX. The first period controls DI and the second controls ADX smoothing |

For one line, read the field you need, for example `const adx = ta.dmi(bars).adx`. To get several series at once, use `const { macd, signal, hist } = ta.macd(s)`.

### Ehlers DSP

The calls below show defaults for a numeric array `s`. For `frama`, obtain `high` and `low` with `ta.source(bars, "high")` and `ta.source(bars, "low")`. A gap restarts the calculation. MAMA and Dominant Cycle Period require at least 33 samples and MESA Sine Wave requires 64.

| Call | Result and limits |
| --- | --- |
| `ta.superSmoother(s, 10)` | Two-pole price smoother. Minimum length 2 |
| `ta.ultimateSmoother(s, 20)` | Smooths by removing the high-pass component. Minimum length 2 |
| `ta.roofingFilter(s, 10, 48)` | Band-pass filter. The short period must be at least 2 and below the long period |
| `ta.mama(s, 0.5, 0.05)` | Returns `{ mama, fama }`. Fast limit first, then slow. `0 < slowLimit ≤ fastLimit ≤ 1` |
| `ta.frama(s, 16, high, low)` | Fractal average. Even length ≥ 4. Pass arrays of highs and lows to match the chart. Both default to `s` |
| `ta.laguerreRsi(s, 0.5)` | Oscillator from 0 to 1, levels 0.2 and 0.8. `0 ≤ gamma < 1` |
| `ta.cyberCycle(s, 0.07)` | Cycle series. `0 < alpha ≤ 1`. The `ta.compute` version also returns a one-bar delayed `trigger` |
| `ta.reflex(s, 20)` | Normalised deviation from the line joining the window endpoints. Minimum length 4 |
| `ta.trendFlex(s, 20)` | Trend-preserving variant of Reflex. Minimum length 4 |
| `ta.autocorrelationPeriodogram(s, 10, 48, 3)` | Returns `{ period, power, minPeriod, maxPeriod }`. Integer periods `4 ≤ minPeriod < maxPeriod ≤ 96`, window 3–48 |
| `ta.dominantCycle(s)` | Estimated cycle length in bars |
| `ta.mesaSineWave(s)` | Returns `{ sine, leadSine }`. Both range from −1 to 1 |
| `ta.decycler(s, 125)` | Trend after subtracting a two-pole high-pass filter. Period ≥ 4 |
| `ta.instantaneousTrendline(s, 0.07)` | `{ trend, trigger }` with `trigger[i] = 2 * trend[i] - trend[i-2]`. 0 < alpha ≤ 1 |
| `ta.butterworthFilter(s, 15)` | Two-pole low-pass filter, period ≥ 2 |
| `ta.gaussianFilter(s, 20, 4)` | Gaussian smoothing. Period ≥ 2, poles from 1 to 9 |
| `ta.laguerreFilter(s, 0.5)` | Four-stage Laguerre filter. Larger gamma gives more smoothing. 0 ≤ gamma < 1 |
| `ta.ehlersFilter(s, 15)` | Nonlinear filter weighted by the sum of squared distances to earlier smoothed prices. Length 2–512 |
| `ta.inverseFisherTransform(s, 0, 1)` | `tanh((x - center) * scale)`, from −1 to 1. For an existing RSI use `ta.inverseFisherTransform(rsi, 50, 0.1)` |
| `ta.centerOfGravity(s, 10)` | Centre of gravity relative to the midpoint of a 2–512 bar window. The chart adds a one-bar `trigger` |
| `ta.decyclerOscillator(s, 125)` | Half-period high-pass filter on Decycler as a percentage of the source. Returns `NaN` when dividing by zero |
| `ta.superPassbandFilter(s, 40, 60, 50)` | `{ band, upper, lower }`. Difference of two exponential filters and ±RMS bands. 5 ≤ short < long, RMS window ≥ 2 |
| `ta.ehlersStochastic(s, 20, 10, 48)` | Stochastic of the Roofing Filter output smoothed by Super Smoother. Window 2–512, then short and long periods |
| `ta.evenBetterSinewave(s, 40, 10)` | Cycle component normalized by three-sample RMS. From −1 to 1. Period ≥ 4, smoothing ≥ 2 |
| `ta.hilbertTransform(s)` | `{ phase, period }`. Phase in degrees from 0 to 360 and smoothed period in bars. Requires 64 samples |
| `ta.homodyneDiscriminator(s)` | Period estimate of 6–50 bars before the final smoothing in Dominant Cycle Period. Requires 33 samples |
| `ta.bandPassFilter(s, 20, 0.3)` | Band-pass filter. Centre period ≥ 4, relative bandwidth greater than 0 and at most 1 |
| `ta.hurstCoefficient(s, 30, 20)` | Estimates `2 − D` from the ranges of two half-windows. Even length ≥ 4, smoothing ≥ 2. Flat input yields 0.5 |
| `ta.adaptiveRsi(s)` | Gains as a percentage of total absolute changes over half a cycle, from 0 to 100 |
| `ta.adaptiveStochastic(s, 3)` | Position in the half-cycle range followed by Super Smoother. Smoothing period ≥ 2 |
| `ta.adaptiveCyberCycle(s)` | Cyber Cycle with `alpha = 2 / (period + 1)`. The chart adds a one-bar `trigger` |
| `ta.adaptiveCenterOfGravity(s)` | Half-cycle centre of gravity. The chart adds a one-bar `trigger` |
| `ta.adaptiveMomentum(s, 8)` | Change over `floor(period - 1)` bars with three-pole smoothing. Cutoff period ≥ 3 |

**Spectrogram example.** Inside `calc`, use `const spec = ta.autocorrelationPeriodogram(s)`. Read power at period 20 on bar `i` with `spec.power[i]?.[20 - spec.minPeriod] ?? NaN`. Each column `power[i]` is `null` during warm-up, then a `Float32Array` of values from 0 to 1. To plot a single power series, declare an output named `value` and use `return { value: spec.power.map(col => col?.[20 - spec.minPeriod] ?? NaN) }`. For the period line, use `return { value: spec.period }`.

### Crossings

| Call | When element i is true |
| --- | --- |
| `ta.crossover(a, b)` | `a` is now strictly above `b` and was below or equal to `b` on the previous bar |
| `ta.crossunder(a, b)` | `a` is now strictly below `b` and was above or equal to `b` on the previous bar |

Here `a` is an array. The second argument `b` can be an array of equal length or a number. The first result is always `false`. For example, `ta.crossover([29, 30, 31, 32], 30)` returns `[false, false, true, false]`. Reaching the level exactly on the current candle does not yet count as a crossing.

The expression `ta.crossover(ta.ema(s, 9), ta.ema(s, 21))` marks only the crossing. To identify **every** candle above a level, use `s.map(x => Number(x > 100))`.

### Calling another indicator

**`ta.compute(id, bars, params = {})`** runs a registered indicator on the supplied candles with the specified settings. Missing parameters take their default values. The call returns an object with named fields. Internal names are case-sensitive. An unknown `id` raises an `Unknown indicator` error.

| Goal | Expression inside calc |
| --- | --- |
| EMA of the typical price | `ta.compute("ema", bars, { length: 20, source: "hlc3" }).value` |
| Upper Bollinger band | `ta.compute("bb", bars, { length: 20, mult: 2 }).upper` |
| Both stochastic lines | `const { k, d } = ta.compute("stoch", bars, { k: 14, d: 3 })` |
| Supertrend direction | `ta.compute("supertrend", bars, { atrLength: 10, factor: 3 }).direction` |
| A saved module | `ta.compute("custom:demo-ema", bars, { length: 21 }).value` with “Demo EMA” loaded |

Pay attention to the return type. `ta.rsi(s, 14)` returns an array of numbers. `ta.compute("rsi", bars, { length: 14 })` returns an object with `value` and `ma` arrays. The direct Supertrend call returns `st` and `dir`. The built-in indicator returns `up`, `down` and `direction`.

Avoid calling the same indicator from its own calculation, either directly or through a chain of indicators. This would create endless recursion. The [ta.compute directory](#tacompute-directory) lists all built-in IDs, parameters and result keys.

## Indicator examples

Below are five complete modules for the editor. Create each under a separate name with **New indicator**. Start with regular candles and at least 100 bars. [Your first EMA](#indicator-editor) shows the shortest route from settings to a plotted line.

### OHLC indicator and a baseline

Save as `demo-change-bars`. This study expresses each price as a percentage change from the previous close. A candle or bar can return an object with four finite numbers at each index. The high must cover the open and close, and the low must be at or below both. Return `null` for a gap. The chart uses the timestamp of the input bar. The legend, `ta.compute`, chained indicators and strategy rules use the close.

```js
export default {
  name: "Change candles",
  overlay: false,
  outputs: [
    { key: "mean", kind: "baseline", baseValue: 0,
      color: "#009688", downColor: "#e91e63", gradient: true, fillOpacity: 45 },
    { key: "move", kind: "candles", color: "#26a69a", downColor: "#ef5350" }
  ],
  calc(bars, p, ta) {
    const move = bars.map((b, i) => {
      const prev = bars[i - 1]?.close
      if (!(prev > 0)) return null
      const pct = x => 100 * (x / prev - 1)
      return { open: pct(b.open), high: pct(b.high),
        low: pct(b.low), close: pct(b.close) }
    })
    const mean = ta.sma(move.map(v => v?.close ?? NaN), 10)
    return { move, mean }
  }
}
```

Change `"candles"` to `"bars"` to show the same OHLC values as bars. To draw the average as a gradient area with a colour change at zero, set `kind: "area", colorBy: "value", baseValue: 0, gradient: true` on `mean`.

### Cloud between two averages

Save as `demo-ema-cloud`. The fill uses the order of the two curves. The slow line independently changes colour with its slope.

```js
export default {
  name: "EMA cloud",
  overlay: true,
  outputs: [
    { key: "fast", kind: "cloud", fillTo: "slow", fillOpacity: 32,
      color: "#009688", downColor: "#ef5350" },
    { key: "slow", kind: "line", lineWidth: 2, colorBy: "direction",
      color: "#2962ff", downColor: "#ff9800" }
  ],
  calc(bars, p, ta) {
    const src = ta.source(bars, "close")
    return { fast: ta.ema(src, 9), slow: ta.ema(src, 26) }
  }
}
```

### SMA or EMA channel with ATR width

Name the file `demo-atr-channel` in the editor. The `method` field switches between averages, `length` sets the period of the average and ATR, and `mult` sets the distance from the centre in ATR units. Each of the three lines has its own colour and style.

```js
export default {
  name: "ATR channel",
  overlay: true,
  inputs: [
    { key: "length", label: "Length", type: "int", default: 20, min: 1 },
    { key: "mult", label: "Width in ATR", type: "float", default: 1.5, min: 0 },
    { key: "method", label: "Average", type: "select",
      options: ["EMA", "SMA"], default: "EMA" },
    { key: "source", label: "Source", type: "source", default: "hlc3" }
  ],
  outputs: [
    { key: "upper", label: "Upper", kind: "band", fillTo: "lower",
      gradient: true, fillOpacity: 30, color: "#26a69a", lineStyle: 2 },
    { key: "basis", label: "Centre", kind: "line", color: "#5688ff", lineWidth: 2 },
    { key: "lower", label: "Lower", kind: "line", color: "#ef5350", lineStyle: 2 }
  ],
  calc(bars, p, ta) {
    if (!Number.isInteger(p.length) || p.length < 1) {
      throw new Error("Length must be an integer of at least 1")
    }
    if (!Number.isFinite(p.mult) || p.mult < 0) {
      throw new Error("Width cannot be negative")
    }
    const s = ta.source(bars, p.source)
    const basis = p.method === "SMA" ? ta.sma(s, p.length) : ta.ema(s, p.length)
    const atr = ta.atr(bars, p.length)
    const upper = basis.map((x, i) => x + p.mult * atr[i])
    const lower = basis.map((x, i) => x - p.mult * atr[i])
    return { upper, basis, lower }
  }
}
```

**Check the result.** With width 0, the lines coincide. With width 1.5 and ATR of 2, the bands are 3 units above and below the centre line. Select **SMA** and compare the centre to the built-in SMA with the same source.

### RSI signal, histogram and arrows

Name the file `demo-rsi-pulse`. The example uses `ta.compute` to calculate the built-in RSI. The histogram shows a positive column for a move back above 30 and a negative one for a move below 70. On other candles, `pulse` is 0. Coloured markers appear on the price chart.

```js
export default {
  name: "RSI pulses",
  overlay: false,
  levels: [0],
  inputs: [
    { key: "length", label: "RSI length", type: "int", default: 14, min: 1 }
  ],
  outputs: [
    { key: "pulse", label: "Event", kind: "histogram", color: "#5688ff" }
  ],
  calc(bars, p, ta) {
    const rsi = ta.compute("rsi", bars, { length: p.length, maLength: 0 }).value
    const up = ta.crossover(rsi, 30)
    const down = ta.crossunder(rsi, 70)
    const pulse = bars.map((bar, i) => up[i] ? 1 : down[i] ? -1 : 0)
    const colors = pulse.map(x => x > 0 ? "#26a69a" : "#ef5350")
    const barColors = pulse.map((x, i) => x === 0 ? null : colors[i])
    const markers = []
    pulse.forEach((x, i) => {
      if (x === 0) return
      markers.push({
        time: bars[i].time,
        position: x > 0 ? "belowBar" : "aboveBar",
        shape: x > 0 ? "arrowUp" : "arrowDown",
        color: colors[i],
        text: x > 0 ? "RSI ↑ 30" : "RSI ↓ 70"
      })
    })
    return { pulse, colors, barColors, markers }
  }
}
```

**Check the result.** Add a regular RSI with the same length and inspect the two values around an arrow. For example, a move from 28 to 32 produces `+1`, then a bar with RSI of 35 produces 0. If there are no such crossings in the selected history, no arrows appear. Try reducing the RSI length on a short sample.

**Alerts.** Open **Alert**, select **RSI pulses**, enter length 14 and choose **is above → Value → 0**. This example has a single output, `pulse`, so you need no separate output selection. For a negative column, choose **is below → Value → 0**. Use **Once per bar close** to exclude crossings that disappear before the bar closes.

**Tester and screener.** Choose the same indicator and comparison in the rule builder. Indicators with several outputs show a list of keys such as `upper`, `basis` and `lower` for the channel. The compact rule form lets you change the indicator’s first numeric input. Other inputs use their defaults. Settings from a chart instance do not automatically carry over to a rule.

In a strategy JSON object, add `"r": { "id": "custom:demo-rsi-pulse", "params": { "length": 14 } }` under `indicators`. Use `{ "left": "r.pulse", "op": ">", "right": 0 }` in the condition. The module must be saved and available in this installation.

### A calculation from a selected candle

Name the file `demo-anchored-vwap`. This example accumulates values within one `calc` call without looking at future bars. It calculates the volume-weighted average price from a selected date. Use a symbol with nonzero volume for testing.

```js
export default {
  name: "VWAP from a selected candle",
  overlay: true,
  inputs: [
    { key: "start", label: "Start", type: "time", default: 0 },
    { key: "source", label: "Price", type: "source", default: "hlc3" }
  ],
  outputs: [
    { key: "value", label: "VWAP", kind: "line", color: "#ae80ff", lineWidth: 2 }
  ],
  calc(bars, p, ta) {
    const price = ta.source(bars, p.source)
    const volume = ta.source(bars, "volume")
    let total = 0
    let weight = 0
    const value = bars.map((bar, i) => {
      if (p.start && bar.time < p.start) return NaN
      if (Number.isFinite(price[i]) && Number.isFinite(volume[i]) && volume[i] > 0) {
        total += price[i] * volume[i]
        weight += volume[i]
      }
      return weight > 0 ? total / weight : NaN
    })
    return { value }
  }
}
```

**Check the result.** Open the indicator settings, click **Pick on chart** and select a candle with volume. All earlier points stay blank. The first point equals the selected price of that candle. For two bars with prices of 100 and 110 and volumes of 2 and 3, the second value is `(100 * 2 + 110 * 3) / 5 = 106`.

### Diagnosing errors

Before registration, the terminal checks the module definition and runs `calc` with the defaults on 300 sample candles. Error messages appear below the code. Also test your formula on a short history, after changing its settings and in **Replay**.

| Message or symptom | What to check |
| --- | --- |
| `an int input needs a whole-number default` | Enter a whole number, such as `default: 14`. Remove quotation marks from a value like `"14"` |
| `the key is used twice` | Rename the duplicate input or output key and update references to it |
| `calc() returned no list for it` | Match the result key to `outputs[].key`. For `key: "fast"` return `{ fast: values }` |
| `returned … values, but there are 300 bars` | Keep earlier points in the array. Replace missing values with `NaN` and avoid shortening the series with `slice` or `filter` |
| `every value must be a number` | Convert crossing booleans to numbers and extract the numeric array from an object, for example `ta.macd(s).hist` |
| `Unknown indicator` or `is not a function` | Check case and method availability. Bollinger Bands are available as `ta.compute("bb", bars)`. There is no `ta.bb` method |
| `Its source indicator is missing` | Restore the source indicator and select its output again, or switch the source to `close` |
| Blank plot after saving successfully | Check the available history, warm-up periods for chained averages, volume, anchor date and possible division by zero |
| A rule disagrees with the chart | Compare the symbol, bar type, interval, source, output key, rule parameters and whether the bar has closed |

## ta.compute directory

All 122 built-in indicators are listed below. Search HowTo by ID or name. In `ta.compute("id", bars, params)`, replace `id` with the exact code from the first column. The second column gives a ready-to-use settings object. You can pass just the fields you want to change or omit the third argument to use all defaults.

For example, for `bb`, the call `const bands = ta.compute("bb", bars, { length: 10 })` changes the period to 10 and keeps the remaining defaults. Read `bands.upper` for the upper band, `bands.basis` for the moving average and `bands.lower` for the lower band.

The third column lists the keys in the return object. “Also” identifies additional fields alongside the declared plots. “Only” means the indicator has no numeric series for plotting a line. For example, `patterns` returns markers and `vpvr` returns settings for drawing a volume profile.

**Special cases.** Some arrays from Ichimoku and Alligator extend into the future. To plot one as an output of a custom module, keep the first `bars.length` elements, for example `result.spanA.slice(0, bars.length)`. When building trading conditions, avoid backward-shifted values and markers that are only confirmed several bars after the date they mark.

### Moving averages

| ID and name | Default parameters | Returned fields |
| --- | --- | --- |
| `sma` · Moving Average (SMA) | `{ length: 20, source: "close" }` | `value` |
| `ema` · Exponential Moving Average (EMA) | `{ length: 9, source: "close" }` | `value` |
| `wma` · Weighted Moving Average (WMA) | `{ length: 20, source: "close" }` | `value` |
| `vwma` · Volume Weighted Moving Average (VWMA) | `{ length: 20, source: "close" }` | `value` |
| `hma` · Hull Moving Average (HMA) | `{ length: 20, source: "close" }` | `value` |
| `dema` · Double EMA (DEMA) | `{ length: 20, source: "close" }` | `value` |
| `tema` · Triple EMA (TEMA) | `{ length: 20, source: "close" }` | `value` |
| `smma` · Smoothed Moving Average (SMMA / RMA) | `{ length: 20, source: "close" }` | `value` |
| `alma` · Arnaud Legoux Moving Average (ALMA) | `{ length: 20, source: "close", offset: 0.85, sigma: 6 }` | `value` |
| `lsma` · Least Squares Moving Average (LSMA) | `{ length: 20, source: "close" }` | `value` |
| `mcginley` · McGinley Dynamic | `{ length: 14, source: "close" }` | `value` |
| `macross` · MA Cross | `{ fast: 9, slow: 21, type: "EMA", source: "close" }` | `fast`, `slow`. Also `markers` |
| `ribbon` · Moving Average Ribbon | `{ source: "close" }` | `m20`, `m50`, `m100`, `m200` |
| `guppy` · Guppy Multiple Moving Average | `{}` | `ema3`, `ema5`, `ema8`, `ema10`, `ema12`, `ema15`, `ema30`, `ema35`, `ema40`, `ema45`, `ema50`, `ema60` |

- For `macross`, `type` accepts `"EMA"`, `"SMA"`.

### Ehlers DSP

| ID and name | Default settings | Result fields |
| --- | --- | --- |
| `supersmoother` · Super Smoother | `{ length: 10, source: "close" }` | `value` |
| `ultimatesmoother` · Ultimate Smoother | `{ length: 20, source: "close" }` | `value` |
| `roofingfilter` · Roofing Filter | `{ shortPeriod: 10, longPeriod: 48, source: "close" }` | `value` |
| `mama` · MAMA + FAMA | `{ fastLimit: 0.5, slowLimit: 0.05, source: "close" }` | `mama`, `fama` |
| `frama` · FRAMA | `{ length: 16, source: "close" }` | `value` |
| `laguerrersi` · Laguerre RSI | `{ gamma: 0.5, source: "close" }` | `value` |
| `cybercycle` · Cyber Cycle | `{ alpha: 0.07, source: "close" }` | `cycle`, `trigger` |
| `reflex` · Reflex | `{ length: 20, source: "close" }` | `value` |
| `trendflex` · TrendFlex | `{ length: 20, source: "close" }` | `value` |
| `acp` · Autocorrelation Periodogram | `{ minPeriod: 10, maxPeriod: 48, window: 3, source: "close" }` | `period`. Also `power`, `minPeriod`, `maxPeriod` |
| `dominantcycle` · Dominant Cycle Period | `{ source: "close" }` | `period` |
| `mesasinewave` · MESA Sine Wave | `{ source: "close" }` | `sine`, `leadSine` |
| `decycler` · Decycler | `{ length: 125, source: "close" }` | `value` |
| `instantaneoustrendline` · Instantaneous Trendline | `{ alpha: 0.07, source: "close" }` | `trend`, `trigger` |
| `butterworthfilter` · Butterworth Filter | `{ length: 15, source: "close" }` | `value` |
| `gaussianfilter` · Gaussian Filter | `{ length: 20, poles: 4, source: "close" }` | `value` |
| `laguerrefilter` · Laguerre Filter | `{ gamma: 0.5, source: "close" }` | `value` |
| `ehlersfilter` · Ehlers Filter | `{ length: 15, source: "close" }` | `value` |
| `inversefishertransform` · Inverse Fisher Transform | `{ mode: "RSI(5) + WMA(9)", source: "close" }` | `value` |
| `centerofgravity` · Center of Gravity | `{ length: 10, source: "close" }` | `value`, `trigger` |
| `decycleroscillator` · Decycler Oscillator | `{ length: 125, source: "close" }` | `value` |
| `superpassbandfilter` · Super Passband Filter | `{ shortPeriod: 40, longPeriod: 60, rmsLength: 50, source: "close" }` | `band`, `upper`, `lower` |
| `ehlersstochastic` · Ehlers Stochastic | `{ length: 20, shortPeriod: 10, longPeriod: 48, source: "close" }` | `value` |
| `evenbettersinewave` · Even Better Sinewave | `{ length: 40, smoothing: 10, source: "close" }` | `value` |
| `hilberttransform` · Hilbert Transform | `{ source: "close" }` | `phase`, `period` |
| `homodynediscriminator` · Homodyne Discriminator | `{ source: "close" }` | `period` |
| `bandpassfilter` · BandPass Filter | `{ length: 20, bandwidth: 0.3, source: "close" }` | `value` |
| `hurstcoefficient` · Hurst Coefficient | `{ length: 30, smoothing: 20, source: "close" }` | `value` |
| `adaptiversi` · Adaptive RSI | `{ source: "close" }` | `value` |
| `adaptivestochastic` · Adaptive Stochastic | `{ smoothing: 3, source: "close" }` | `value` |
| `adaptivecybercycle` · Adaptive Cyber Cycle | `{ source: "close" }` | `value`, `trigger` |
| `adaptivecenterofgravity` · Adaptive Center of Gravity | `{ source: "close" }` | `value`, `trigger` |
| `adaptivemomentum` · Adaptive Momentum | `{ cutoff: 8, source: "close" }` | `value` |

### Trend and levels

| ID and name | Default parameters | Returned fields |
| --- | --- | --- |
| `dmi` · Directional Movement (DMI / ADX) | `{ diLength: 14, adxSmoothing: 14 }` | `adx`, `plus`, `minus` |
| `adx` · Average Directional Index (ADX) | `{ diLength: 14, adxSmoothing: 14 }` | `adx` |
| `aroon` · Aroon | `{ length: 14 }` | `up`, `down` |
| `vortex` · Vortex Indicator | `{ length: 14 }` | `plus`, `minus` |
| `chop` · Choppiness Index | `{ length: 14 }` | `value` |
| `chopzone` · Chop Zone | `{}` | `value`. Also `colors` |
| `trendstrength` · Trend Strength Index | `{ length: 14 }` | `value` |
| `mass` · Mass Index | `{ length: 10 }` | `value` |
| `psar` · Parabolic SAR | `{ start: 0.02, inc: 0.02, max: 0.2 }` | `value` |
| `supertrend` · Supertrend | `{ atrLength: 10, factor: 3 }` | `up`, `down`. Also `direction` |
| `vstop` · Volatility Stop | `{ length: 20, factor: 2 }` | `up`, `down` |
| `cks` · Chande Kroll Stop | `{ p: 10, x: 1, q: 9 }` | `stopLong`, `stopShort` |
| `ichimoku` · Ichimoku Cloud | `{ conversion: 9, base: 26, spanB: 52, displacement: 26 }` | `conversion`, `base`, `lagging`, `spanA`, `spanB`. Also `extendBars` |
| `alligator` · Williams Alligator | `{ jawLength: 13, jawOffset: 8, teethLength: 8, teethOffset: 5, lipsLength: 5, lipsOffset: 3 }` | `jaw`, `teeth`, `lips`. Also `extendBars` |
| `pivots` · Pivot Points Standard | `{ period: "auto" }` | `r3`, `r2`, `r1`, `p`, `s1`, `s2`, `s3`. Also `breaks` |
| `pdhl` · Previous Day High/Low | `{ period: "day" }` | `high`, `low`. Also `breaks` |
| `pivotshl` · Pivot Points High Low | `{ left: 10, right: 10 }` | Only `markers` |
| `zigzag` · Zig Zag | `{ deviation: 5, depth: 10 }` | `value` |

- For `pivots`, `period` accepts `"auto"`, `"day"`, `"week"`, `"month"`, `"year"`.
- For `pdhl`, `period` accepts `"day"`, `"week"`, `"month"`.

### Volatility

| ID and name | Default parameters | Returned fields |
| --- | --- | --- |
| `bb` · Bollinger Bands | `{ length: 20, source: "close", mult: 2 }` | `upper`, `basis`, `lower` |
| `bbpb` · Bollinger Bands %B | `{ length: 20, source: "close", mult: 2 }` | `value` |
| `bbw` · Bollinger BandWidth | `{ length: 20, source: "close", mult: 2 }` | `value` |
| `bbtrend` · BBTrend | `{ short: 20, long: 50, mult: 2 }` | `value`. Also `colors` |
| `kc` · Keltner Channels | `{ length: 20, mult: 2, atrLength: 10, source: "close" }` | `upper`, `basis`, `lower` |
| `donchian` · Donchian Channels | `{ length: 20 }` | `upper`, `basis`, `lower` |
| `envelope` · Envelope | `{ length: 20, percent: 10, source: "close" }` | `upper`, `basis`, `lower` |
| `atr` · Average True Range (ATR) | `{ length: 14 }` | `value` |
| `stdev` · Standard Deviation | `{ length: 20, source: "close" }` | `value` |
| `hv` · Historical Volatility | `{ length: 10, annual: 365 }` | `value` |
| `rvi` · Relative Volatility Index | `{ length: 10, smoothing: 14 }` | `value` |

### Momentum

| ID and name | Default parameters | Returned fields |
| --- | --- | --- |
| `rsi` · Relative Strength Index (RSI) | `{ length: 14, source: "close", maLength: 14 }` | `value`, `ma` |
| `rsibars` · RSI Candle Colours | `{ length: 14, source: "close", z1: 20, z2: 30, z3: 50, z4: 70, z5: 80 }` | Only `barColors` |
| `crsi` · Connors RSI | `{ rsiLength: 3, streakLength: 2, rankLength: 100 }` | `value` |
| `stoch` · Stochastic | `{ k: 14, smoothK: 1, d: 3 }` | `k`, `d` |
| `stochrsi` · Stochastic RSI | `{ smoothK: 3, smoothD: 3, rsiLength: 14, stochLength: 14, source: "close" }` | `k`, `d` |
| `macd` · MACD | `{ fast: 12, slow: 26, signal: 9, source: "close" }` | `hist`, `macd`, `signal`. Also `colors` |
| `cci` · Commodity Channel Index (CCI) | `{ length: 20, source: "hlc3" }` | `value` |
| `willr` · Williams %R | `{ length: 14 }` | `value` |
| `fisher` · Fisher Transform | `{ length: 9 }` | `fisher`, `trigger` |
| `roc` · Rate Of Change (ROC) | `{ length: 9, source: "close" }` | `value` |
| `mom` · Momentum | `{ length: 10, source: "close" }` | `value` |
| `cmo` · Chande Momentum Oscillator | `{ length: 9, source: "close" }` | `value` |
| `rci` · Rank Correlation Index | `{ length: 9 }` | `value` |
| `trix` · TRIX | `{ length: 18 }` | `value` |
| `ao` · Awesome Oscillator | `{}` | `value`. Also `colors` |
| `uo` · Ultimate Oscillator | `{ fast: 7, middle: 14, slow: 28 }` | `value` |
| `tsi` · True Strength Index | `{ long: 25, short: 13, signal: 13 }` | `value`, `signal` |
| `smiergodic` · SMI Ergodic Indicator/Oscillator | `{ long: 20, short: 5, signal: 5 }` | `osc`, `smi`, `signal` |
| `ppo` · Price Oscillator (PPO) | `{ fast: 12, slow: 26, signal: 9, source: "close" }` | `value`, `signal` |
| `coppock` · Coppock Curve | `{ wma: 10, long: 14, short: 11 }` | `value` |
| `kst` · Know Sure Thing | `{ roc1: 10, roc2: 15, roc3: 20, roc4: 30, sma1: 10, sma2: 10, sma3: 10, sma4: 15, signal: 9 }` | `kst`, `signal` |
| `dpo` · Detrended Price Oscillator | `{ length: 21, centered: "Off" }` | `value` |
| `elder` · Elder Ray (Bull/Bear Power) | `{ length: 13 }` | `bull`, `bear` |
| `bop` · Balance of Power | `{}` | `value` |
| `rvgi` · Relative Vigor Index | `{ length: 10 }` | `value`, `signal` |

- For `dpo`, `centered` accepts `"Off"`, `"On"`.

### Volume and average price

| ID and name | Default parameters | Returned fields |
| --- | --- | --- |
| `vwap` · Volume Weighted Average Price (VWAP) | `{ source: "hlc3", anchor: "day" }` | `value`. Also `breaks` |
| `avwap` · Anchored VWAP | `{ anchor: 0, source: "hlc3", band1: 1, band2: 2 }` | `value`, `upper1`, `lower1`, `upper2`, `lower2` |
| `twap` · Time Weighted Average Price (TWAP) | `{ anchor: "day" }` | `value`. Also `breaks` |
| `mfi` · Money Flow Index (MFI) | `{ length: 14 }` | `value` |
| `volume` · Volume | `{ maLength: 20 }` | `value`, `ma`. Also `colors` |
| `obv` · On Balance Volume (OBV) | `{}` | `value` |
| `cmf` · Chaikin Money Flow | `{ length: 20 }` | `value` |
| `ad` · Accumulation/Distribution | `{}` | `value` |
| `chaikinosc` · Chaikin Oscillator | `{ fast: 3, slow: 10 }` | `value` |
| `pvt` · Price Volume Trend | `{}` | `value` |
| `eom` · Ease of Movement | `{ length: 14, divisor: 10000 }` | `value` |
| `efi` · Elder Force Index | `{ length: 13 }` | `value` |
| `kvo` · Klinger Oscillator | `{ fast: 34, slow: 55, signal: 13 }` | `kvo`, `signal` |
| `volosc` · Volume Oscillator | `{ short: 5, long: 10 }` | `value` |
| `netvol` · Net Volume | `{}` | `value`. Also `colors` |
| `vpvr` · Volume Profile, visible range (VPVR) | `{ rows: 24, width: 30, valueArea: 70 }` | Only `volumeProfile` |
| `svp` · Session Volume Profile (SVP) | `{ period: "Auto", rows: 24, width: 70, valueArea: 70 }` | Only `sessionProfile` |
| `frvp` · Volume Profile, fixed range / anchored (FRVP) | `{ from: 0, to: 0, rows: 24, width: 70, valueArea: 70 }` | Only `rangeProfile` |

- For `vwap`, `anchor` accepts `"day"`, `"week"`, `"month"`, `"year"`.
- For `twap`, `anchor` accepts `"day"`, `"week"`, `"month"`.
- For `svp`, `period` accepts `"Auto"`, `"Day"`, `"Week"`, `"Month"`.

### Patterns

| ID and name | Default parameters | Returned fields |
| --- | --- | --- |
| `patterns` · Candlestick Patterns | `{}` | Only `markers` |
| `fractals` · Williams Fractals | `{ periods: 2 }` | Only `markers` |

### Market regimes

| ID and name | Default parameters | Returned fields |
| --- | --- | --- |
| `markov` · Markov Regime (bull, bear, sideways) | `{ lookback: 20, threshold: 5, minHistory: 50 }` | `signal`, `pbull`, `pbear`. Also `state`, `colors` |

[ta methods](#ta-methods) · [Indicator examples](#indicator-examples) · [Indicator editor](#indicator-editor)

## Watchlist

Open **Watchlist** on the right. From the list menu, choose **New list** and enter a name such as “MOEX”. Choose another name in the same menu to switch lists. You must keep at least one list when deleting entries.

- **One symbol.** Type `MOEX:SBER` into **Add symbol** and press **Enter**. Right-click the chart and open **Add to watchlist**. A check mark shows which lists already contain this symbol. Click an unchecked list to add it or a checked list to remove it from that list only. Choose **New list**, enter a name and click **Add** to create a list containing the current symbol. The sidebar keeps its current selection, including **All lists**.
- **Several symbols.** Click **Browse**, expand an exchange, choose the instruments and add them to the active list.
- **Order.** Click a column header to cycle through ascending, descending and manual order. Drag rows in manual mode. In **All lists**, you can collapse groups and move symbols between them.
- **Labels.** Right-click a row to assign a colour or select **Clear label**.
- **Columns.** Open **Columns** and enable price, change, percentage, volume or trend. For MOEX, consider adding board, lot, price step and currency when the exchange supplies them. The small trend chart uses recent samples from this session.
- **Opening a chart.** Click a row to open the symbol in the active tab. Use the row’s remove button to take it off the watchlist.

### Why the watchlist price can differ from the chart

The watchlist has its own refresh cycle. The browser edition requests updates roughly every five seconds. It skips a cycle if the previous request is still running. A MOEX quote can be reused for about ten seconds. If a request fails, a row may retain the last price, show a dash or use the latest daily candle.

Check the feed, last candle time and delay on the chart itself. **Updated** refers only to the active chart. If the list is large, try opening a single exchange group. **All lists** requests data even for collapsed groups.

## MOEX bonds

Open **Bonds** between **Watchlist** and **AI** on the right. Use the expand button beside search for a full-width table. Click it again or press Esc to restore the panel.

1. In **Search**, click **Load issuers** to link issues by tax ID (INN). ISS sends the directory in pages. If cancelled or interrupted, the previous directory stays intact.
2. Search by name, SECID or ISIN. Issuer names and tax IDs become searchable after loading the directory. Filter by face currency, type, yield, price as a percentage of par, duration in days, coupon rate, maturity dates, daily trade count, manual rating and risk. Click a heading to sort. The **…** menu above the table controls columns and exports filtered rows across all pages to CSV.
3. Click a star to add to **Favorites**. Right-click a row or use its menu and choose **Open on MOEX** to open the issue page by SECID in a new tab. The menu also lets you open a chart, add a position, edit an issuer or annotate a favorite. Click the issue name to see details and payments.
4. In **Issuers**, click a name to edit it. Issues share an INN or, if absent, a MOEX issuer ID. You can set a name, rating, risk, agency, date, source, sector, weight limit and notes. Use **+** to add an issuer by INN. **Update issuers** keeps manual edits.
5. In **Portfolio → Purchased**, click **+**, select a bond and enter units and average clean price in percent of par. Choose an **Account** from the dropdown or select **Unassigned**. When editing a position, its current account is selected. Use **⚙** above the table to create an account. Use **+** to add the same issue to another account. Each account holds one position per issue with its own quantity and average price. Select an account above the table to recalculate the summary and issuer weights for that account. Select **All accounts** for combined figures. Use the row menu to edit or remove it. **By issuer** groups weights by currency and highlights breached limits. Values include accrued interest. Unpriced holdings are excluded from totals and weights. Click the clock to refresh quotes.

### Portfolio payment calendar

Open **Bonds → Portfolio → Payment calendar**. **Purchased** opens the selected account or all accounts. **Proposals** opens the selected plan. Switch accounts and proposals inside the calendar. All bonds in the chosen portfolio are included regardless of table filters. Fund units are excluded.

- Select **Monthly** or **Daily** and optionally a year. Click a date or month to see the issue, payment date, quantity, account, payment type and amount.
- **Coupons** shows interest payments. **Principal** includes partial and final redemption. **Total** combines both cash flows. Principal repayments are a return of capital. Totals are separate for each currency.
- Purchased holdings include dates from today in Moscow. Proposals include upcoming payments after the MOEX settlement date. If settlement is unavailable the calendar starts today and displays a warning.
- The estimate uses the published MOEX schedule and unchanged quantities before taxes, without modelling sales or early redemption. **?** marks unknown amounts. Choose **Retry** if some schedules failed to load. Successful schedules are reused while the window stays open.

### Bond yield calculator

Click the calculator in **Yield %** or choose **Calculate yield to maturity** from the row menu in Search, Favorites, Purchased or Proposals. In the issue details, select **Payments and yield**.

The calculator starts with the clean price from the table and requests the payment schedule from MOEX. Refresh the table first for a fresh quote. Enter a price as a percentage of par, such as `98.5`. The result updates without another request. **Quote** restores the starting price. **Avg. cost** uses the recorded purchase price with the current settlement date and accrued interest. Editing the price here leaves the portfolio unchanged.

The result is the effective annual yield to maturity based on dated cash flows (XIRR, ACT/365). Initial cost includes accrued interest. The calculation uses known future coupons and principal payments, excluding taxes, fees and early redemption. Expand **Future payments per bond** to review them. Unknown amounts or an incomplete principal schedule prevent calculation. The separate MOEX yield remains tied to the exchange quote.

### Money market funds

In **Bonds → Portfolio → Purchased**, click **+** and enter `MOEX:LQDT` or `LQDT`. Choose **Exchange-traded funds** to browse RUB-denominated exchange-traded funds on TQBR. This list also includes other fund categories. Select an account, enter the number of **units** and the average **RUB price per unit**. Convert lots to units before entering the quantity.

The position value is the unit count multiplied by the last trade price (LAST), falling back to the previous price (PREVPRICE). The details show the price source. If neither price is available, the holding is unpriced. Use Refresh to request new quotes.

Fund values contribute to portfolio totals and weights. **By issuer** displays each fund separately. Yield to maturity, duration, accrued interest and issuer count cover bonds only. No fixed return or daily price growth is assumed. Proposals and the screener still cover bonds only.

### Account directory

In **Bonds → Portfolio → Purchased**, click **⚙** next to the account selector. Enter a name and click **Create**. You can create accounts before recording purchases. Existing holdings supply the initial account names. Removing the last holding leaves the account in the list.

- Use the arrows to reorder accounts. The pencil renames an account and updates all its positions.
- Each row shows the position count and total value including accrued interest by currency. Unpriced holdings are counted separately.
- To delete an account with holdings, click the trash icon, select another account or **Unassigned**, then click **Transfer and delete**. If the destination already holds any of the same issues, the entire transfer is cancelled. Choose another destination or edit the conflicting positions first.
- IndexedDB stores the accounts, their order and holdings. A full terminal backup includes all three.

### Bond tables

All **Bonds** tables use DataTables. Search, Favorites, Issuers, Purchased, Proposals and the grouped issuer breakdown each save their own table settings. All proposals share one layout. The default is continuous scrolling. Select **… → Pages · 50 rows** to paginate or **… → Virtual scrolling** to switch back. The footer shows the row range and total matching rows.

- Open **☰** in a column header to sort, add or remove a sort key, or search that column. For example, combine **Contains** in Issuer with **Greater or equal** in Yield. Use **Clear Search** for a single column or **… → Clear column searches** for all columns. These searches are separate from filter presets.
- Click a header to sort. Hold **Shift** while clicking additional headers for multi-column sorting.
- Drag headers to reorder columns. The first column (issue or issuer) stays pinned. Open **Column visibility ▾** (the columns icon in narrow panels). Check marks indicate visible columns. Click a name to toggle it immediately or **Show all** to restore all columns. **Restore defaults** restores the original order and selection of columns. Search shows 14 columns by default. Other tables show all available columns. To see the minimum daily trade count, enable a multi-session liquidity check and select **Min trades/day** in the column list. Press Esc or click outside to close. Use **…** to reset column order. The display mode, visibility, column order and sorting are saved in IndexedDB.
- **Export Excel** and **Export CSV** save the visible columns of all filtered rows in sort order. Coupon months are included only for issues already loaded.

### Bond filter presets

Under **Search → Filters**, set your criteria, enter a name and click **Save as new**. Presets include all criteria in the dialog, including liquidity checks. Search text, sorting and columns remain separate.

Select a preset, review its values and click **Apply**. To change criteria or rename a preset, edit it and click **Update**. To keep the original, enter another name and click **Save as new**. **Delete** asks for confirmation and leaves the current field values intact. Presets are stored in IndexedDB and included in full backups.

### Purchased bonds and proposals

Record actual holdings manually under **Purchased** after buying through your broker. With permission the AI can read actual holdings. Its tools cannot edit them. The terminal does not submit broker orders.

Under **Portfolio → Proposals**, select **New proposal**, enter a name and description, then use **+** to add an issue and planned units. Edit units or remove a row from its menu. Pick an alternative from the list. Use the pencil to rename or edit notes, the copy icon to duplicate a proposal and the trash icon to delete one. Estimated cost includes accrued interest at current quotes. Proposals do not affect actual issuer weights.

In **Bonds** mode, try “Build and save two alternatives for RUB 100,000 each. Use only OFZ for the first and include corporate bonds in the second.” To edit, specify the name, e.g. “In the OFZ proposal, halve the units of the longest maturity and save to the same proposal.” Approve each write. Each proposal supports up to 100 distinct issues. Full backups include all proposals.

The AI **Bonds** mode shares these holdings, favorites and editable directory. Records are stored in IndexedDB for the terminal address. Screener filters, sorting, search text and column selection are stored separately in the same database. Use full backup and restore to move them. Clearing site data deletes them. Clearing the proxy cache leaves them intact.

### Liquidity and coupon months

Open **Search** filters. Enter the minimum daily trades and session count. Zero uses today's session. For 1–60 sessions the terminal uses the latest published bond market trading dates before today in Moscow. For example, 30 and 5 require at least 30 trades on the selected board on each of five days. A missing day disqualifies the issue. **Min trades/day** shows the lowest daily count. Retry if history fails to load. Narrowing the screen first can speed up the initial check.

In Search, Favorites or Portfolio positions, use **Load coupon months** for the visible table rows in virtual mode or the current page (up to 50 rows) or **Load** in one issue's cell. Enable the column under **… → Columns** if hidden. Numbers 01–12 show unique months across all published coupons from today onward. Dates can shift across years. Open the issue for exact dates. CSV includes months already loaded. Progress shows the stage, data volume or processed records. Click × to cancel.

### Portfolio summary

Market values including accrued interest weight the average ISS yield in percent and duration in days for each currency. Accrued interest per bond is multiplied by units and summed. Missing values are excluded separately per metric. For example, (3/4) indicates three holdings with available data out of four. Issuer count uses unique tax IDs or MOEX issuer IDs. **Issuers** shows each issuer's share of priced holdings by currency and highlights breached limits.

## Alerts and notifications

### Creating a price crossing alert

1. Open `MOEX:SBER`. Click **Alert** at the top or **Alerts → New alert** on the right.
2. Check the symbol, choose **Just this symbol** and select **1h**. To monitor a whole watchlist, choose it under **Check**.
3. Build the condition **Price (close) → crosses above → Value**. Enter a sample level such as `300`. For a crossing, the previous value must be at or below the level and the current value above it. Use **is above** to check only the current position.
4. To add a filter, click **+ Condition**. For example, choose **RSI** with length 14 **is above** 50. You can use up to five conditions in one alert. Choose **all are true** or **any is true**.
5. Set the trigger frequency and optional message. Create the alert and check that it appears under **Alerts** on the right.

| Trigger | When to expect a notification |
| --- | --- |
| Only once | On the first match. A watchlist tracks this separately for each symbol |
| Once per bar | As soon as the condition is met during the current bar, at most once per bar |
| Once per bar close | The finished bar is checked when the next one appears |

For a sloping level, select a [drawing](#drawings-and-measurement) and click the bell. In the alerts panel you can stop, restart or delete an alert. **Recent** shows the firing history.

### Delivery

Enable **Desktop notifications** in your browser. If you previously declined permission, check the site permissions. For external delivery, enter your receiver’s webhook address under **Also send to (optional)**. The **Test** button sends a real test message. Keep URLs containing tokens private.

Checks run about every 15 seconds or less frequently. A brief move between checks can be missed. In the server edition, the running server continues to check alerts. Keep the page open to see messages in the interface. In the browser edition, closing the tab stops checks. Background tabs and sleeping computers can delay events. For delivery from a browser, the webhook receiver must support HTTPS and CORS.

## Calendar and news

Open **Calendar** on the right and select the type of event.

- **Economic** shows this week’s events. Show all events, medium and high impact together or high impact only.
- **Earnings** lists upcoming company results.
- **Dividends** shows available dividend events.

For earnings and dividends, check **My watchlists** if available. An empty view may mean no events match the filter or the source is unavailable.

Under **News**, the feed depends on the active symbol. Change the chart symbol or click **Refresh** above the headlines. Click a headline to open the publication. If the feed fails, check your connection and data sources.

**MOEX news.** Open **News → Market overview** on a MOEX chart. The feed covers the entire market. It combines [ISS](https://iss.moex.com/iss/sitenews.json), [Finam company news](https://www.finam.ru/analysis/conews/rsspoint/) and [Finmarket headlines](https://www.finmarket.ru/rss/mainnews.asp). If ISS is empty or unavailable, the overview tries the MOEX all-news RSS feed. Search titles and summaries using part of a company name, such as “Сбер”. Trading Buddy's `get_news` tool reads up to ten headlines from the overview.

Select a source or a [MOEX category](https://www.moex.com/a40) for all news, top news, trading results, listing news, risk parameters or events. The terminal reads up to 50 entries per source and caches results for five minutes. **Refresh** requests fresh data. Other feeds remain available if one source fails. Check **MOEX ISS**, **MOEX RSS**, **Finam RSS** and **Finmarket RSS** under **Data sources and proxy**.

## Screener and heatmap

### Finding instruments with filters

1. Open **Screener** at the bottom and select a market. MOEX has separate groups for stocks, bonds, futures, indices and currencies. Other markets include crypto, US stocks and ETFs, and a selection from the NSE.
2. Under **Filters**, set a lower bound for the daily percentage change and a minimum volume, for example. You can also limit price and market cap or search by name. Check the volume units for that market.
3. Choose **Columns**, drag a header edge to adjust its width and click a header to sort. **Show more** reveals additional rows.
4. For an indicator condition, set the technical filter and timeframe. Click **Scan top 100**. The terminal checks up to 100 of the highest-volume instruments among those remaining. It may skip symbols without available history.
5. Open a chart from the results or add a symbol to the active list. Click **Save filters**, enter a name and use **Saved filters** to recall it. Refresh the table and rerun the technical scan for current results. **Clear scan** clears the scan result.

### Heatmap

Select US stocks, crypto or MOEX stocks. The US selection covers up to 200 of the largest stocks. Crypto and MOEX show up to 100 of the most traded symbols. **Size by** controls tile area. Colour shows today’s change. Click a tile to open the chart.

## Seasonals and financials

**Seasonals** uses daily history for the active symbol. Select the number of years and compare the months across yearly rows. **Average** shows the mean change for a month. **% of years up** shows how often it was positive. Check the number of observations. A short trading history can leave many cells blank.

**Financials** covers supported US stocks and cryptocurrencies. For a company, switch between annual and quarterly figures and open the income statement, balance sheet, cash flow or ratios. Compare like periods and units. Crypto has a different set of statistics. A MOEX chart can work even when its financials tab is empty.

## Replay and paper trading

### Replaying history

1. Load your period, click **Replay** and select the starting candle. Later candles disappear.
2. Use **Step forward**, **Step back**, **Play / pause** and **Speed**. To start elsewhere, use **Jump to…** or pick a new start bar.
3. In a multiple-chart layout, turn on **All charts** to synchronise replay by time. Charts with different intervals can display different bar counts.
4. Open **Paper trading** for practice. Replay uses a separate practice account. Advance the replay to test order fills.
5. Click **Back to live** to leave replay. Check which account is displayed.

### Placing a paper order

**All fills are simulated. No real orders are sent to an exchange.** Choose a symbol on the chart and open **Paper trading**. Check the fee under **Account**. To start over with another balance, enter the new starting balance and click **Reset account**. Resetting clears positions, orders and history for the selected practice account.

| Type | What to enter |
| --- | --- |
| Market order | The amount. A current price must be available for a fill |
| Limit | The amount and the limit price for your purchase or sale |
| Stop | The amount and activation price, reached on a move up for a buy or down for a sell |

Enter the position value in quote units under **Amount**. At a price of 300, an amount of 3,000 represents 10 units. For MOEX, check the exchange lot size, price step and contract specification separately. The simulation divides the amount by price and can produce fractional quantities.

You can enter a **Stop loss** and **Take profit** as percentages of the entry price. When both exits are linked, filling one cancels the other. Click **Buy** or **Sell / short**. A sale can open a short position.

Follow **Working orders**, **Positions** and **History**. Cancel a pending order or close an open position. Check cash, equity and total profit or loss after fees. If a price disappears, the terminal shows a dash and pauses fills for that symbol. Account valuation requires prices for every position. After a break, review outstanding orders.

## Strategy tester

### Your first run

1. Open regular candles, choose the symbol and interval and wait for loading to finish. The tester uses the active chart’s available history, including candles outside the visible range. In replay, the calculation ends at the current step.
2. Open **Strategy tester → Strategy** at the bottom. Under **Load a strategy…**, choose the EMA crossover example or a saved strategy.
3. Review the rules and open **Properties**. Set capital, position size and trading costs.
4. Click **Run on chart**. Check the dates, trade count, chart markers and **Trades** table. Run again after changing the symbol, interval or rules.
5. Click **Save strategy** and enter a name to reuse it. Download fills with **Export trades (CSV)**. **Clear chart marks** removes the markers from the chart.

### JavaScript strategies

Choose **Strategy → JavaScript**. Start with the built-in example or paste your script. Click **Check syntax**, adjust the inputs above the editor and click **Run on chart**. Ctrl + Space shows suggestions and Tab accepts the first one. Capital, fees and fills use the same properties as the rule builder. **Save strategy** stores the code and inputs under a name. Loading a saved script opens it without execution.

```js
const fast = ta.ema(close, input.int("Fast", 9, 1, 100));
const slow = ta.ema(close, input.int("Slow", 21, 2, 200));
const stop = input.float("Stop %", 2, 0, 20, 0.1);
const allowShort = input.bool("Short", false);

if (ta.crossover(fast, slow)) {
  strategy.long();
  plotshape("BUY", low[0], "arrowUp");
  log("BUY", close[0]);
}
if (ta.crossunder(fast, slow)) {
  if (allowShort) strategy.short();
  else strategy.close();
}
strategy.stopLoss(stop);
strategy.takeProfit(5);
plot(fast, "Fast", "#2962ff");
plot(slow, "Slow", "#ff9800");
bgcolor(fast[0] > slow[0] ? "#22c55e15" : null);
```

The tester calls the script once per available bar in chronological order. Signals at the close fill at the next open. The final chart bar may still be forming. Use ordinary candles and replay to check the results. This is a simulation with no live orders.

| API | Usage |
| --- | --- |
| `open, high, low, close, volume, time` | `close[0]` is current and `close[1]` is previous. Time is UTC seconds. Missing history returns `NaN`. |
| `barIndex`, `state` | Zero-based index and persistent state for this run. Try `state.count = (state.count ?? 0) + 1`. |
| `input.int`, `input.float`, `input.bool` | Use a unique literal label and a literal default. Numeric inputs accept optional min, max and step. |
| `ta.*` | Pass the whole series. Try `ta.sma(close, 20)`, `ta.atr(14)`, `ta.macd(close).signal[0]`, `ta.superSmoother(close, 10)` or `ta.adaptiveStochastic(close)`. Crossovers return booleans. |
| `indicator(id, params)` | Try `indicator("ema", {length: 20})[0]` or `indicator("custom:my-study", {})` for installed my-study.js. Use literal IDs. Select named outputs before indexing. Custom studies recalculate on each prefix of history and can be slow. |
| `strategy.long()`, `strategy.short()`, `strategy.close()` | Enter, reverse or close. Last order on the bar wins. Same-side entries do not add to a position. |
| `strategy.position`, `positionSize`, `entryPrice`, `barsInTrade`, `equity`, `pnl` | Use the `strategy.` prefix for each. Direction 1, −1 or 0, quantity, entry price, bars held, equity and unrealized gross P&L. |
| `strategy.stopLoss(2)`, `strategy.takeProfit(5)`, `strategy.trailingStop(1)` | Percentages override the corresponding property from the next bar onward. Zero disables it. |
| `plot(value, name, color, kind)`, `hline(70, "Level", "#ef4444")` | Price overlays support line, step, area and histogram. Give plots unique names. Use #RRGGBB or #RRGGBBAA. |
| `plotshape(text, price, shape, color)`, `bgcolor(color)` | arrowUp, arrowDown, circle, square and bar background. **Clear chart marks** removes script drawings too. |
| `log(...)` | First 200 entries in the Overview log. Runtime errors include the bar index. |

#### Higher timeframes in scripts

On a 5m chart the 10:00–11:00 bar becomes available when the 10:55 candle closes. Until then the last closed hour is used. `hourly.close[1]` goes back one hourly bar. Choose a higher multiple of the chart interval. Aggregation uses loaded candles with UTC boundaries, or Moscow time for intraday MOEX data. Incomplete initial periods and session gaps can affect values.

```js
const hourly = timeframe("1h");
const trend = ta.ema(hourly.close, 50);
const rsi = ta.rsi(close, 14);
if (close[0] > trend[0] && ta.crossover(rsi, 30)) strategy.long();
if (ta.crossunder(rsi, 70)) strategy.close();
plot(trend, "EMA 50 · 1h", "#26a69a", "step");
```

#### Research and Trading Buddy

After a run, open **Quant checks**. The first two numeric inputs produce up to 25 nearby combinations. Walk-forward needs more than 100 returns and multiple variants. Monte Carlo uses the original trades. Compare out-of-sample and increased-cost results. The draft stays unchanged.

In developer mode, Trading Buddy and WebMCP offer `validate_js_strategy` for static checks, `get_js_strategy` for reading, `create_js_strategy` and `update_js_strategy` for editing, and `run_js_strategy` and `optimize_js_strategy` for research. Use `save_strategy` separately. Try “Write a JavaScript strategy with an hourly EMA filter, validate it and open it in the tester.”

Scripts run synchronously in a separate browser worker without page or network access. The time limit is 12 seconds for a run and 60 seconds for quant checks. Review unfamiliar scripts before running them. Syntax checks cannot verify trading logic.

### Rule builder

Under **Buy (enter long) when**, click **+ Condition**. Choose a fast EMA of length 9 on the left, **crosses above** in the middle and a slow EMA of length 21 on the right. For **Sell (exit long) when**, use the opposite crossing. For short trades, fill in **Enter short when** and **Exit short when**.

All entry conditions for one direction must be met together. For exits, choose all conditions or any one. **Exit after this many bars** limits the time in a position. Set it to 0 to disable this exit. A signal calculated at the close fills at the next bar’s open. Stops and targets are handled separately inside a bar.

### Money, risk and fills

| Setting | Meaning in the simulation |
| --- | --- |
| Starting capital and position size | The initial balance and share of capital to allocate as a percentage |
| Fee % per side | The fee applies separately to entry and exit |
| Slippage % per side | The amount by which the model worsens the fill price in percentage terms |
| Spread % (bid to ask) | The full gap between buying and selling prices. **Read spread** requests current bid and ask prices from supported crypto exchanges or MOEX ISS |
| Stop loss and take profit | Percentage levels for limiting a loss and taking a profit |
| Trailing stop | A protective level that follows favourable price movement |

When a candle reaches both the stop and target, its four prices cannot tell you which came first. Choose a model under **Fills inside a bar**.

- **Stop first when a bar touches both** gives priority to the stop.
- The **open, nearer extreme, far extreme, close** setting assumes that sequence of price movements.
- **Bar magnifier** requests lower-timeframe candles. If coverage is limited, check the available history and compare results with another mode.

### JSON editor example

Under **Strategy → Edit as JSON**, replace the contents with this example. Click **Apply**, check the properties and run the test. Use more than 21 candles with crossings of the two averages.

```json
{
  "indicators": {
    "fast": { "id": "ema", "params": { "length": 9 } },
    "slow": { "id": "ema", "params": { "length": 21 } }
  },
  "entryLong": [
    { "left": "fast", "op": "crossesAbove", "right": "slow" }
  ],
  "exitLong": [
    { "left": "fast", "op": "crossesBelow", "right": "slow" }
  ],
  "initialCapital": 100000,
  "positionPct": 50,
  "stopLossPct": 5,
  "feePct": 0.1,
  "slippagePct": 0.05,
  "spreadPct": 0,
  "intrabar": "worst"
}
```

The names `fast` and `slow` link the rules to the indicators. You can use a price field, a number or a specific output such as `macd.signal`. The keys `entryShort` and `exitShort` define separate groups for short trades. Set `exitMatch` to `"any"` to allow an exit on any one condition. `maxBarsInTrade` limits the number of bars in a position.

## Results and quant checks

- **Overview** compares the strategy with holding the instrument over the same period. Check net profit, maximum drawdown and number of trades.
- **Equity** tracks account value over time. **Drawdown** shows the decline from a previous high.
- **Trades** lists times, sides, entry and exit prices, duration and exit reasons. Check several rows against the chart markers.
- **Statistics** includes win rate, average trade, time in market, profit factor, Sharpe and Sortino. Profit factor compares total gains with the magnitude of total losses. When there are few trades, one trade can have a large effect.

Open **Quant checks** and click **Run quant checks**. These calculations can take longer than a single strategy run.

| Check | How to read the result |
| --- | --- |
| Walk-forward | Compare results on later periods after tuning on earlier ones |
| Nearby settings | See how much the result changes when periods vary slightly |
| Overfitting (PBO) | Estimate how often a setting chosen as the best on one portion of the data performs poorly on another |
| Deflated Sharpe | Review a score adjusted for the number of variations tried and the properties of returns |
| Cost stress | See how higher costs affect performance |
| Monte Carlo | Examine the range of drawdowns with a different order of trades |

Some checks need adjustable settings, several periods of history or enough trades. An imported CSV signal has fewer applicable checks. Record the symbol, actual provider, interval, dates and fill settings with the result so you can reproduce the run.

## Your own data and signals

### A practice chart without an exchange connection

Save the following block as a UTF-8 plain text file named `demo.csv`. These are fictional hourly candles for a single instrument. The `Z` indicates UTC.

```csv
time,open,high,low,close,volume
2025-01-13T07:00:00Z,100,103,99,102,1200
2025-01-13T08:00:00Z,102,104,101,103,950
2025-01-13T09:00:00Z,103,105,102,104,1120
2025-01-13T10:00:00Z,104,107,103,106,1410
2025-01-13T11:00:00Z,106,108,105,107,900
2025-01-13T12:00:00Z,107,108,104,105,1190
2025-01-13T13:00:00Z,105,106,102,103,1350
2025-01-13T14:00:00Z,103,104,100,101,1420
2025-01-13T15:00:00Z,101,102,98,99,1380
2025-01-13T16:00:00Z,99,101,97,100,1250
2025-01-13T17:00:00Z,100,104,99,103,1380
2025-01-13T18:00:00Z,103,105,102,104,1190
```

1. Choose **1h**. Open **Strategy tester → Properties → Your own data → Import bars (CSV)** and select your file.
2. Check that `CSV:DEMO` opened. Select UTC on the clock and choose **Fit data**. The first candle opens at 100 and the last closes at 104.
3. Try **2h**, then return to **1h**. Imported data supports its original interval and longer ones. For one-minute calculations you need a one-minute file.

Use Latin letters and digits for the name. Prepare at least 10 valid candles for a single instrument. Columns contain the time, open, high, low, close and volume. Supported times include ISO, Unix seconds and values like `2025-01-13 07:00:00` in UTC. Find the symbol again under **Imported CSV**. Use different file names for independent data sets.

### Testing signals from another program

Save the following as a separate `demo-signal.csv` file. Each timestamp should match the corresponding candle.

```csv
time,position
2025-01-13T07:00:00Z,0
2025-01-13T08:00:00Z,1
2025-01-13T11:00:00Z,0
2025-01-13T12:00:00Z,-1
2025-01-13T15:00:00Z,0
```

Keep `CSV:DEMO` open at **1h**. Click **Import signal (CSV)** beside the bar import button. The terminal builds an indicator and fills in the tester rules. Click **Run on chart** and open **Trades**.

`1` means long, `-1` means short and `0` means flat. You can supply just the changes. The decision for the 08:00 row is taken at that candle’s close. The first possible fill is at the next bar’s open at 09:00 UTC, with a starting price of 103 before costs. Fees and slippage may change the result. With protective exits disabled and the time limit set to **0**, the table should show two trades. The example uses UTC.

| Position | Entry | Exit | Bars held |
| --- | --- | --- | --- |
| Long | 09:00 | 12:00 | 3 |
| Short | 13:00 | 16:00 | 3 |

When comparing results with an external program, check commission, spread, slippage and protective exit settings.

## Exporting charts and tables

Open **Export** on the toolbar for the active chart.

- **Download chart image** saves a PNG. Set the desired zoom and indicator visibility before exporting.
- **Export chart data (CSV)** lets you choose candle fields and indicator values. Review the time format, separator, precision, decimal mark and header row. Click **Download**.
- For scripts, try Unix seconds or ISO, comma-separated fields, a decimal point and a header row. You can also choose Unix milliseconds or **My own pattern** with a pattern time zone.
- For spreadsheets that use decimal commas, choose **Semicolon** or **Tab** as the separator. Keep enough decimal places for instruments with small price increments.

The tester has its own trade export. To transfer charts, chats, settings and user data, choose [Export full terminal](#saving-and-moving-your-data).

## MOEX opening auction

**Settings → Data sources and proxy → Exclude MOEX opening auction candles** is enabled by default. Saving a change reloads the tab.

The filter skips bars with identical open, high, low and close in the interval containing the last minute before opening. All times are Moscow time.

| Board | Weekdays | Weekends |
|---|---|---|
| CETS currencies from 16 Feb 2026 | 09:59, then 08:59 from 14 Sep 2026 | — |
| FORTS futures (RFUD) from 27 Jan 2025 | 08:59, then 06:59 from 14 Jul 2026 | 09:59 |
| TQBR stocks from 27 Jan 2025 | 06:59 | 09:59 |

For example, a 06:59 SBER print falls in the 06:00 hourly candle. This is a time and price heuristic because ISS candles do not identify the trade type. Bars with a price range are retained. Special holiday schedules may differ.

Daily bars follow ISS trading dates. Weekend trades can belong to Monday for futures and separate days for stocks. The calculation also excludes the volume of each removed bar.

Filtering takes place before indicator calculations and strategy tests. When hourly history is available, the terminal adjusts daily bars and uses them to build weekly and monthly bars. It retains the ISS daily close and subtracts only the excluded volume from the exchange daily total. The first load may take longer. Earlier history and other boards are unaffected. Disable the option to compare against raw ISS candles without clearing the cache.

## MOEX Passport

**Browser edition only.** To receive data without the exchange delay, you need an active MOEX Passport session and access rights for the relevant market. Enabling the checkbox alone does not grant a subscription.

1. Go to **Settings → Data sources and proxy** and click **Sign in on MOEX**. Sign in on the exchange website using the same browser profile.
2. Return to the terminal. Enable **Use MOEX Passport** and click **Check SBER access**. This works before saving and checks SBER specifically.
3. Save your changes. After the page reloads, open the desired instrument and check that chart’s status.

| Status | Meaning |
| --- | --- |
| Real time | ISS confirmed access. The terminal still refreshes data by polling |
| 15 min delay | ISS returned delayed data. Check your subscription for this market, your session and whether the browser can send cookies |
| Access unknown | The browser cannot see confirmation of your access level. Prices may be delayed |
| Access denied | The request was rejected. Check your session and permissions |
| No connection | Check the network and whether your browser trusts the ISS certificate |

Passport connects to ISS **directly over HTTPS**. Both the custom and temporary proxies are disabled for ISS in this mode. Public RSS settings are separate. Enter your password only on the exchange site. The terminal saves the selected mode and the browser manages your session cookies. When the terminal runs on another site, including GitHub Pages, browser restrictions or CORS may prevent cookie transmission or access to the response.

Use a browser that trusts the ISS certificate. Stop signing in if you see an untrusted certificate warning. To return to public prices and your previous proxy configuration, clear the Passport checkbox and save.

## Python proxy

Run these commands from the `quant-terminal-browser` directory. Install uv from `https://docs.astral.sh/uv/`. On first use, uv selects Python 3.10 or later, creates `proxy/.venv` and installs dependencies from `proxy/uv.lock`. Missing packages require internet access. No manual activation is needed. If upgrading from the old layout, use the commands below and leave the existing candle database in place.

### Server controls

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

### Checking the connection

Open `http://127.0.0.1:4175/` or the address for your chosen port. A GitHub Pages tab stays on GitHub Pages when a local server starts. Each port has separate browser storage. Use full terminal export and import to transfer settings and chats.

### GitHub Pages with a local proxy

1. Start one server on the browser computer from the project root. Use `./proxyctl.sh start` (Windows `.\proxyctl.bat start`) for Python or `npm run preview:moex` for Node.js. Restart after updating the server.
2. On GitHub Pages open **Settings → Data sources and proxy → Use local proxy**. Enter `http://127.0.0.1:4175` for Python or `http://127.0.0.1:4173` for Node.js. Adjust the port if needed. You can leave the external HTTPS proxy blank.
3. Select features and click **Check connection**. Allow pop-ups and local network access in the browser. Review the site and permissions in the local window and click **Allow**. Wait for the runtime name and **Connected**, then save. The page reloads.
4. Select **AI / LLM** and use **Auto** or **Proxy** in AI settings. Keep the model address in **Base URL**, for example `http://127.0.0.1:8080/v1`. Select **ChatGPT OAuth** separately for account access. The callback runs on the local server. Requests may consume account allowances.
5. Supported market and news routes take priority over external relays. MOEX Passport connects directly to ISS. For markets, news and SQLite use `--moex-proxy`, included in both commands above. SQLite on Node.js needs `node:sqlite`. Web Search and Web Fetch are independent options.

The default site is `https://alex-shur.github.io`. For another Pages site set `QT_PAGES_ORIGIN=https://your-login.github.io` before launch, using your login without a path or trailing slash. Projects on that domain share an origin. Only approve your own requests from a trusted tab. The grant stays in tab sessionStorage, is excluded from exports and expires on proxy restart. Uncheck and save to disconnect. Starting without a reachable proxy uses the usual browser settings. Check the connection again after restoring the server.

Port 4175 serves the terminal. In AI settings keep the model address, for example `http://127.0.0.1:8080/v1`. For `403 Local requests only`, check the tab address. If the port is occupied, run `./proxyctl.sh status` or `.\proxyctl.bat status`. The background log contains startup details.

## Data sources and proxies

### Identifying the actual feed

Read the provider name and warnings on the chart. The terminal can use a fallback when a primary feed is unavailable. For example, spot crypto data may switch from Binance to USD prices on Coinbase or Kraken. Perpetual futures may switch to Bybit. Before running a test, verify the symbol, currency, trading board and provider.

For MOEX, the terminal uses the primary board from the ISS directory by default. To specify a board, append `@` and its code, as in `MOEX:SBER@TQBR`. Check the lot size and price step in the watchlist. Daily prices, intraday history and turnover can differ between boards.

### Browser connections

CORS determines whether the provider lets the terminal page read a response. Opening a URL in another tab does not establish that the terminal’s site can read it. The following observations come from browser edition tests. Availability can vary by network, region and provider policy.

| Source | What to check if it fails |
| --- | --- |
| MOEX ISS | Browser trust in the certificate and the Passport setting |
| Yahoo Finance | CORS can block history and search. This also affects some Forex, CME and international stocks |
| Fair Economy, Cointelegraph RSS, MOEX RSS, Finam RSS, Finmarket RSS | CORS can block calendar and news feeds |
| Nasdaq | HTTP/2 errors can occur. Check whether the provider itself is reachable |
| Binance and its alternate endpoints, Bybit, BloFin, Coinbase, Kraken, CoinGecko | Direct requests can work. Check regional restrictions, rate limits and the specific endpoint |
| Deriv | Uses a WebSocket. The server edition requires Node.js 22 or later for this feed |

### Your own proxy for selected providers

1. In the browser edition, open **Settings → Data sources and proxy**. Enter the URL of a trusted HTTPS proxy.
2. For `https://proxy.example/market`, the terminal appends `?url=` and the encoded target URL. To use a different parameter name, enter a template such as `https://proxy.example/market?target={url}`. Replace the sample domain with yours.
3. Select only the providers you want to route through it. Save any unfinished edits in the indicator editor, then apply the settings. The page reloads when the connection changes.
4. Open a chart and check the response. Clear the box for a provider to restore its direct connection.

The proxy must accept GET, return the original JSON or RSS and permit CORS for the terminal’s address. It carries public HTTPS requests to selected providers. WebSockets, webhooks and MOEX Passport connect directly. A proxy can see requests and alter data. Keep passwords and keys out of its URL.

**Local MOEX test.** Run `npm run preview:moex` or `uv run --project proxy proxy/proxy.py --moex-proxy`. The initial selection includes ISS, MOEX RSS, Finam and Finmarket. For ISS and six exchange RSS feeds an untrusted or expired certificate can trigger an unverified retry. ⚠ warns that the data might have been altered. Disable this fallback with `npm run preview:moex -- --verify-moex` or `uv run --project proxy proxy/proxy.py --moex-proxy --verify-moex`. GitHub Pages does not run this proxy.

### Server connections

In the server edition, Node.js requests public ISS data. For a certificate error on the official ISS host, the server can retry the public request without certificate verification by default. For strict verification on Linux, run `QT_MOEX_INSECURE_TLS=0 npm start`. The `QT_MOEX_URL` environment variable sets an alternative ISS base URL.

If you have your own data keys, the server edition can use Alpaca for US stocks, Polygon for supported stocks and futures, or OANDA for currencies and metals. Create `data/feeds.json`, keep the sections you use and replace the placeholders with your own values.

```json
{
  "alpaca": { "keyId": "...", "secretKey": "...", "feed": "iex" },
  "polygon": { "apiKey": "..." },
  "oanda": { "token": "...", "account": "practice" }
}
```

Use `practice` for an OANDA demo token and `live` for the corresponding live token. Store keys outside `public/`. These server-key connections are unavailable on a static site.

## Loading and cache

While a chart loads, the terminal shows the current step, elapsed time and, for paginated data, the number of candles received. The first MOEX request can include checks of the trading board and available history.

- **Candles received** counts the original bars as they arrive. The final count may be unknown in advance.
- **From cache** shows the amount of reused data.
- **Candles on chart** is the final count after merging, grouping and applying the requested length. For example, one full two-hour candle takes two hourly bars.

Opening the same symbol again may still require a network request. For MOEX, completed dates on the same board and source interval can be reused for up to 30 days. The terminal requests missing periods and updates the latest session or current weekly or monthly bar. In Passport mode, MOEX history stays in the tab’s memory.

For Binance, Bybit, BloFin, Coinbase and Deriv, requests for at least 200 native bars can combine saved history with fresh data when timestamps align. The short in-memory cache lasts 1.5 to 60 seconds depending on the interval. Other feeds follow their provider-specific loading rules.

**Browser edition.** IndexedDB holds up to 80 history entries, including chart copies for offline use. After a successful visit via HTTPS or a local address, a service worker can save the interface files and both guides. Temporary proxy mode does not register it. If the connection fails, the terminal can open the last saved copy for the same symbol, timeframe and history length. **Saved history** and the date identify this copy. Click the provider name to try again.

**Local proxy with SQLite.** With `--moex-proxy`, the terminal can read closed candles from the shared Python and Node.js database when browser history is unavailable. Entries in `data/ohlcv.sqlite3` last up to 7 days. The proxy can reuse live MOEX and Yahoo candle responses for up to 5 seconds. Use `--fresh-ohlcv` to skip this reuse or `--no-ohlcv-cache` to disable SQLite. Clearing history also clears the shared cache. Without a proxy the browser continues using IndexedDB. MOEX Passport data stays out of SQLite.

**Server edition.** The server stores up to 80 files and 128 MiB under `data/candle-cache/`. This cache survives restarts.

To fetch history again, select **Settings → Clear history cache**, confirm and reopen the chart. Imported CSV files, indicators and settings are preserved. When offline, wait until the connection returns before clearing the cache.

## Saving and moving your data

The terminal automatically saves its working state. After a change, allow time for the write to finish before closing. A named workspace is useful for switching layouts. Make a separate backup to move your data to another computer.

### Browser edition

#### Full terminal backup

1. Wait for any AI reply to finish. In the top toolbar, select **Export → Export full terminal**. Review the summary and click **Download JSON** to save `quant-terminal-full-…json`.
2. To restore, close other tabs running this terminal. Click the **Import full terminal** folder next to Export or use the same command in the **Export** menu. On narrow screens check **…**.
3. Select the JSON file and review the summary, endpoints and indicator source. Only restore trusted backups. Custom scripts require separate approval because their JavaScript runs with access to the page when the terminal loads.
4. Click **Download backup**. Check that the browser saved `quant-terminal-before-import-…json`. You can close the dialog without changes until you confirm replacement.
5. Click **Replace and reload**. This replaces the existing data in this profile. To undo the change, import the `before-import` file the same way.

| Section | Included |
|---|---|
| Charts | Layout, instrument tabs, active chart, timeframes, visible range when data is available, indicators and styles, comparisons and drawings |
| Terminal | Interface settings, panel sizes and selected panels, workspaces, templates, watchlists, saved screens and data source settings |
| AI | Saved model settings, provider profiles, roles, prompt collection, tool choices, saved chats, favorites and temporary chats in this tab, summaries and tool results |
| Tester and editor | Saved strategies, current tester strategy, custom indicator code, editor draft, imported CSV series and signal indicators |
| Alerts and paper trading | Rules and event history, regular and replay practice accounts with positions, orders and history |

**The file is unencrypted.** Messages, tool results, scripts and notes may contain private data. Temporary conversations remain temporary. Bookmark them before the next reload to keep them in the browser.

API keys from settings, passwords, cookies, webhook URLs, code execution grants and JavaScript network access are excluded. Proxy URLs with extra query parameters are omitted. Check connections, MOEX sign-in and webhooks after restoring. Model files, quote caches, replay progress, backtest results and unsent chat drafts are excluded. The terminal fetches quotes again. Imported CSV data travels as parsed bars.

#### Settings backup

1. Open **Settings → Browser storage → Export settings** and save `quant-terminal-settings.json`.
2. Keep separate copies of the original CSV files, signals and custom indicator source code. Record which alerts and connections you will need to recreate.
3. Open the terminal at the new address or in the new profile. If it already contains settings, export those first. **Import replaces the current state and paper account.**
4. Click **Import settings**, select the saved JSON file and confirm replacement. To migrate from the server edition, you may use a trusted copy of `data/state.json`.
5. Check workspaces, tabs, drawings and lists. Reimport your data and scripts as needed. Set up the proxy, MOEX session and alerts again.

The settings backup includes appearance, workspaces, lists, drawings, strategies and the paper account. It excludes alerts, proxy URL, scripts, imported CSV files, AI settings, chats and candle cache.

Settings, lists, drawings, paper account and alerts live in localStorage. Imported files, custom indicators and history live in IndexedDB. A different address, port, site path or browser profile can open a different store. Export your settings before clearing site data or moving from a local address to GitHub Pages.

### Server edition

Stop the server before copying. Back up **`data/`** and **`custom/`**. If you set `QT_DATA_DIR` at startup, copy the data folder that it specifies. To restore, first back up the current files, put the saved files back into their respective folders with the server stopped, then start the server again.

| File or directory | Contents |
| --- | --- |
| `data/state.json` | Working state, lists, drawings, strategies and paper account |
| `data/alerts.json` | Saved alerts |
| `data/imports/` | Imported candles |
| `custom/` | Custom indicators and imported signals |
| `data/feeds.json` | Provider keys if the file exists |
| `data/candle-cache/` | Market history that can be downloaded again |

Protect your backups. They may contain access keys and webhook URLs. Keep these files out of the published site.

## AI and WebMCP

Open **AI** next to **Watchlist**. Meet Bormotunchik, your **Trading Buddy**. The chat connects to a local or cloud model. Click ⚙ to open **Buddy settings**. WebMCP lets external browser agents use the same terminal tools. Enable each independently. The built-in chat works without an extension.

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

### WebGPU models in the browser

Choose **AI → ⚙ → Model and provider → Provider → Browser WebGPU**. Use HTTPS or localhost with hardware WebGPU, `shader-f16` support and enough GPU memory for the weights and context. The terminal includes wllama. No model server or API key is required.

**Browser WebGPU** and **Local LLM** keep separate settings. Trading Buddy checks the adapter automatically when you select Browser WebGPU. You need a hardware adapter with both `WebGPU: true` and `FP16: true`. A dash for FP16 means the adapter is unavailable. Before loading the weights, the page and the model worker repeat the check. If either check fails, Trading Buddy explains why and skips the download.

The **Thinking** setting is saved per model along with the source, context and output limit. It defaults to on for all WebGPU models (Neutrino 2 uses medium). Reasoning counts toward the output limit. If no tokens remain for the answer, turn Thinking off or increase the limit.

For **Neutrino 2** and **Inkling 2 Mini** on WebGPU, choose a level in model settings or type `/reasoning high`. Available levels are `none` (off), `minimal`, `low`, `medium` (Neutrino default), `high` (Inkling default), `xhigh` and `max`. The model template treats `xhigh` and `max` equally. For other WebGPU models use `/reasoning on` and `/reasoning off`.

Use **KV cache quantization** below the context setting to choose a format for both keys and values. **Auto** shows the recommended format in parentheses. You can also choose **FP16** (highest precision), **Q8_0** (save memory) or **Q4_0** (lowest memory use). Lower precision can affect answer quality. Model weights and the image projector format stay the same.

**VRAM required** below the WebGPU check estimates how much GPU memory the model needs at the selected context size. It includes weights on the GPU, working buffers, the KV cache and the image projector if enabled. The KV cache size shown below the selector is already part of this total. The default model is Gemma 4 E4B. Actual usage varies by browser and GPU. Leave some room for the operating system and other applications.

The companion saves your choice per model. If the format changes, click **Load and save**. Choose **Auto** to restore the recommendation.

| Model | Auto | KV cache at 64k |
|---|---|---:|
| Qwen4-35B-A3B (IQ2-S  ple=Q2-MSE), Qwen4-35B-A3B (IQ2-S  ple=Q1), UD-IQ1_S, UD-IQ2_XXS | Q8_0 / Q4_0 | 935 MiB |
| Inkling 2 Mini IQ2_S | Q8_0 | 1,215.5 MiB |
| Neutrino 2 | Q8_0 | 1,194.25 MiB |
| Gemma 4 E2B | FP16 | 396 MiB |
| Gemma 4 E4B | FP16 | 1,064 MiB |

The preliminary WebGPU rating (★, out of 5) uses eight prompts in Terminal at 64K. Tool use accounts for 25%, calculations 20%, follow-up answers 20%, Russian 10%, generation speed 10%, KV cache reuse 5% and reliable completion 10%. The test used simulated market data on an RTX 4090. It did not assess Vision. Check calculations independently.

1. Choose any model. The default **Hugging Face** source automatically downloads the selected model when you click **Load and save**. Later loads use the site cache. If the browser clears the cache, the model downloads again. To keep a separate copy on disk, click **Download model from Hugging Face**. To open it, choose **Model source → Local file → File on this device**.
2. Select an 8K, 16K, 32K, 64K, 128K, 160K, 192K, 224K or 256K context. Qwen4 also offers 512K and 1M on the 24 GiB profile. All WebGPU models default to 128K. At 64K context or above, Qwen4 and all models with Thinking enabled default to 32,768 output tokens. Other models with Thinking off default to 16,384. A 32K window uses 16,384 tokens. A 16k window defaults to 8,192 tokens and an 8k window to 2,048. Manual limits are saved per model. Select a 128k context to allow up to 65,536 output tokens. Clear **Max output** and leave the field to restore automatic limits.
3. Click **Load and save**. Allow time for GPU initialization after download. Use the bottom button to cancel loading. Switching models starts a new chat.
4. In **Analyst** mode, try “Call get_chart_context and tell me the current symbol and timeframe.” Roles, tool permissions and history compression work as usual. **WebGPU streaming** in model settings updates the chat every 3 seconds by default. Choose 1 or 5 seconds or turn streaming off. The last batch appears as soon as generation ends. Each model retains its own interval. Above the context bar, `pp` and `tg` show prompt processing and generation in tokens per second. The `cache` percentage shows how much of the input came from the KV cache. Counters update with each streaming batch of reasoning or reply text and show final values when the call ends. To compare speeds, repeat the same prompt in new chats with identical context size and Thinking settings. Inference runs in this tab. Market feeds and web tools still use the network.

**[Qwen4-35B-A3B GSQ-RCO IQ2_S](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF)** comes in two variants. [Q2-MSE](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/tree/main/Q2-MSE) uses 19.15 GB of disk space and 5.36 GiB of RAM for PLE. [Q1](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/tree/main/Q1_0) uses 16.27 GB of disk space and 2.68 GiB of RAM for PLE.

**Qwen4-35B-A3B UD** comes in [IQ1_S](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/tree/main/IQ1_S) (13.25 GB) and [IQ2_XXS](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/tree/main/IQ2_XXS) (15.28 GB). Both default to High reasoning and Full reasoning history. For Vision use [mmproj-BF16.gguf](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/blob/main/mmproj-BF16.gguf) from the UD repository.

Hugging Face downloads the files automatically. For local loading, select both GGUF shards from the same folder. Choose the file ending in `00001-of-00002.gguf` in the first field and `00002-of-00002.gguf` in the second. For GSQ-RCO Vision also select [mmproj-Qwen4-35B-A3B-BF16.gguf](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/blob/main/mmproj-Qwen4-35B-A3B-BF16.gguf). Tarkh files are incompatible with these profiles.

Under **Memory and context → VRAM profile** choose the memory available to Qwen4. The default is **Standard · 16 GiB** with a 128K context. This profile suits 64–256K. Saved profiles take precedence. Auto uses the wllama profiles for all four variants.

For 160K, 192K and 224K, Qwen4 uses the 256K allocation profile with the selected context length.

| VRAM | Expert placement with MTP on Auto | Auto KV cache |
|---|---|---|
| Economy · 12 GiB | System RAM with a 7 GiB GPU cache at 64K or less and 6 GiB at 128K and 256K. MTP off | Q8_0 through 128K, Q4_0 at 256K |
| Standard · 16 GiB | All experts on GPU, MTP on | Q8_0 through 128K, Q4_0 at 256K |
| Max · 20 GiB | All experts on GPU, MTP on | Q8_0 through 256K |
| Max · 24 GiB | All experts on GPU, MTP on | Q8_0 through 512K, Q4_0 at 1M |

In **Memory and context**, set **Multi-token prediction (MTP)** to **Auto**, **On** or **Off**. Auto enables MTP from 16 GiB. On also works with cached experts. At 12 GiB and 128K, switching MTP on changes the expert cache from 6144 to 5376 MiB and the automatic batch sizes from 512/512 to 256/256. Save and reload the model to apply the profile. MTP may improve generation speed while slowing prompt processing.

PLE stays in system RAM. Built-in MTP proposes up to two tokens per step. The VRAM estimate uses measurements for the selected MTP profile and accounts for optional Vision. With Q8_0 and Q4_0, MTP adds 10% to the KV cache. Leave room for other applications. Select Auto for KV, Batch and UBatch to follow the profile. Manual overrides can increase memory use. For windows below 64K, the 64K profile uses your actual context length.

Choose the Qwen4 level under **Reasoning** or use `/reasoning high`. Use `high` for everyday tasks (default), `xhigh` for complex tasks and `low` for faster replies. Use `/reasoning off` to disable thinking.

Defaults include 128k context (up to 1M on the 24 GiB profile), 32,768 output tokens, an 8,192-token reasoning budget and Q8_0 KV cache. Full mode keeps reasoning and text tool calls with results in memory for the current chat as context permits. Changing system instructions or the tool list may require recomputation. Unloading the model clears the KV cache.

**Reasoning budget** appears when WebGPU Thinking is on. Auto (default) leaves the output limit shared between reasoning and the answer. Choose 4K, 8K, 16K, 32K, 48K or Custom (1–65,535 tokens) per model. With an explicit budget, the app reserves 25% of Max output, up to 1,024 tokens, for closing the reasoning block and answering. The displayed budget reflects this cap. For example, try 8K with 16K Max output. Enforcement depends on the model template. If generation stops at the output limit, reduce the budget or increase Max output.

The **⏏** button beside the context meter unloads an idle WebGPU model from memory. It keeps the chat, file links and disk cache. Reload the model in the assistant settings.

**[Inkling 2 Mini IQ2_S](https://huggingface.co/ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF/tree/main)** (8.98 GB) loads from Hugging Face or the local file `Inkling-2-Mini-GSQ-RCO-IQ2_S.gguf`. For images, enable Vision and use `mmproj-Inkling-2-Mini-BF16.gguf` (0.64 GB). Vision is off by default. The default profile uses High reasoning, a 128K context and Q8_0 KV cache. Both `n_batch` and `n_ubatch` are set to 512. The runtime can reduce the internal microbatch to fit working memory. Saved context settings take precedence.

**[Neutrino 2](https://huggingface.co/shurenberg23/Neutrino-2-GGUF/tree/main)** defaults to text only. For chart screenshots, set **Model source → Hugging Face**, turn on **Images** and choose a **Vision projector**. Click **Load and save** to download the model (5.23 GB) and one projector, Q8_0 (346 MB, default) or BF16 (642 MB). Switching projectors reuses the cached model if it is still available.

If you previously selected local files, that choice is preserved. For **Local file**, select `neutrino-2-packed.gguf` and, for images, either `mmproj-Q8_0.gguf` or `mmproj-BF16.gguf`.

**Reuse reasoning** is saved per WebGPU model. It requires Thinking and a compatible model template.

- **Off**. The model receives the conversation and tool calls without previous reasoning.
- **Tool calls** (default except for Qwen4 and Inkling 2 Mini) includes reasoning from the current request when returning tool results to the model. A new question starts a new cycle.
- **Full** (default for Qwen4 and Inkling 2 Mini) also reuses reasoning from completed replies by the same model in the open chat. Enable it before the conversation. Older blocks are skipped when context is limited. Reloading the app clears this memory. Showing Thinking in the chat is a separate setting.

**Gemma 4 E2B** (3.11 GB) and **E4B** (4.98 GB) have **Images** enabled by default. Each uses its own `mmproj-F16.gguf` (0.99 GB). Choose the projector from the same repository as the model. For local loading, download both files using the links below the model selector and select them in the two file fields. For text only, turn **Images** off before loading. To test it in **Analyst** mode, ask Trading Buddy to call `capture_chart` and describe the last few candles in the chart screenshot.

**Unload** releases memory. After unloading, use **Delete cached model** to remove the downloaded copy. Your original file is untouched. After a page reload, click **Load and save** again. The browser reuses the cached download for the same site and profile until it is evicted. Where supported, **Local file** remembers read-only links to the model, PLE and Vision files by default. After restart the browser may ask for permission again. Use **Forget file links** to remove the links for this model. If the file moved or the browser lacks this feature, select the files again or use the optional cache. **Save model in browser cache** is off by default. Enable it for a local file to reuse it after restart. A copy of the model and selected Vision and PLE files takes additional disk space. Turning the option off keeps the copy. To remove it, select **Local file** and click **Delete cached model**. Saved links can also restore files after cache eviction.

### Connecting to a model server

Under **AI → ⚙**, select a heading to expand or collapse a section. Opening another section keeps your edits. **Save and return** at the bottom applies changes across sections. WebMCP settings take effect immediately.

1. **Model and provider** defaults to Local LLM with OpenAI Chat Completions, `http://127.0.0.1:8080/v1` and `deepseek-v4.1-flash`. You can also select Anthropic Messages for this service. The terminal appends `/chat/completions` or `/messages` to the base URL.
2. Enter an API key if required. Click **Load models** to request `GET /v1/models`. In **Model ID**, click the arrow to see the full list or type part of a name to filter it. Click a result or use **↑ / ↓** and **Enter**. The field takes the full model ID and remains editable. **Esc** closes the list. You can also enter an ID manually without loading the list.
3. Open **Context and output** and set **Context (k)** from 8 to 512, where 1k equals 1,024 tokens. The local profile uses 256k by default to select recent history and reserve space for a reply. This leaves the server's context window unchanged. **Max output** limits each response to a number of tokens (default 32,768) and must be smaller than the context. **Calls** sets the tool call limit per message (1–512, default 64). Set **Reasoning** to Low, Medium, High (default), XHigh, Max or Server default to leave the choice to the server. Temperature always comes from the server. Hover, tap or tab to a **?** button to see a field description. Select **Save and return**. The counter above the input shows usage reported for the last request.
4. Start with a short message in **Chat** mode. If the model lacks tool support, turn off the three help tools in **Chat** mode.
5. By default, press **Ctrl + Enter** to send or **Enter** for a newline. **Stop** interrupts the request. Completed actions remain in place. **New** starts an empty chat. The previous conversation stays in **Chats**.

The terminal sends your messages, recent conversation and tool results to the configured endpoint. Use a trusted service. The browser stores the URL, model ID and generation settings locally. The key and WebMCP permissions last only for this page. Settings backups exclude conversations, credentials and permissions. Switching models or endpoints starts a new chat.

### ChatGPT (OAuth)

This option uses [Sign in with ChatGPT for local apps](https://developers.openai.com/siwc/token-sharing-open-source) and the allowances available on your ChatGPT plan. Grant permission to use your plan in addition to signing in. The separate **OpenAI** provider accepts an API key.

1. Start the [Python proxy](#python-proxy) or run `npm run serve`. `uv` installs `cryptography` for signature verification automatically. If you run the proxy directly with `python3`, install the package in that environment yourself.
2. Open `http://127.0.0.1:4175/` for the Python scripts or `http://127.0.0.1:4173/` for Node.js. Adjust the port if necessary. On GitHub Pages select ChatGPT OAuth when connecting the local proxy.
3. In **AI → ⚙ → Model and provider**, select **ChatGPT (OAuth)** and click **Continue with ChatGPT**. Allow the new tab to open. On the OpenAI page select your account and workspace and approve plan usage. To stop signing in, click **Cancel** in the terminal.
4. After successful sign-in return to the terminal. Check the connected account and choose a model. Click **Load models** to refresh the list. Click **Save and return**. Signing in and loading the model list alone do not switch the chat provider. If you closed settings with the gear button, click **Review settings** and save your selection. OpenAI will receive your messages, chart context and tool results.
5. To switch accounts, click **Sign out** and choose a saved account or **Different account**. You can review usage and disconnect the app in ChatGPT settings. If sign-out could not confirm remote revocation, disconnect the app there.

**ChatGPT context and output.** Click **Load models**, then select a model. **Context and output** shows exact token counts.

| Mode | History budget |
|---|---|
| Default | 272,000 tokens, capped at the model’s standard window if smaller. |
| Auto | The selected model’s `context_window`, falling back to 272,000 if unavailable. |
| Maximum | The advertised `max_context_window`. Disabled if absent. The server may reject an extended context. |
| Custom | Enter a token count from 8,192 up to the displayed model limit. |

This setting controls the history included in requests. Account limits still apply. At the default 80% threshold, a 272,000-token window puts the compression threshold at 217,600 tokens. The app reserves 4,096 tokens for a reply. The previous 32k default upgrades to 272,000. Other saved sizes carry over as Custom.

**Reasoning** and `/reasoning` list the selected model’s supported levels, including `ultra` and `persistent` when available. **Auto** leaves the choice to the server and shows its default level in parentheses. Use `/reasoning server` to restore Auto. Under **Model and provider**, **Auto** for images follows the model’s capabilities. You can turn images off manually. Click **Save and return** to apply your changes.

Both proxies use `~/.config/quant-terminal/openai-oauth.json` with permissions `0600` on Linux and macOS. Tokens renew automatically on demand and stay out of terminal exports. Keep this file private. Signing out removes tokens and retains the registration and account email for later sign-in. On a shared computer, use separate operating system accounts.

Streaming is always on. This [Responses API mode](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) does not accept a maximum output limit or temperature. Image support and reasoning levels vary by model. If the selected level is rejected, choose **Auto**.

### Cloud providers

1. Open **AI → ⚙ → Model and provider** and choose a **Provider**. Anthropic uses Messages, ChatGPT (OAuth) uses Responses and other cloud presets use Chat Completions. Select **Local LLM** to return to your local model.
2. Select a **Connection**. **Auto** uses the local proxy, including on GitHub Pages with AI / LLM enabled. Without a proxy **Auto** uses **Direct**, which requires CORS. **Proxy** requires a connected proxy. Errors do not change the route.
3. For **Proxy**, set the environment variable below before starting the server and leave the browser key field blank. For **Direct**, enter a personal API key in the form. Page scripts can access this key. An entered key takes precedence and stays in tab memory until reload. Never publish keys in the site files.
4. Click **Load models** and choose a chat model from the list or enter its ID manually. A public model list does not confirm access to paid generation. Analyst and Agent modes need tool calling. Check pricing and model limits. The service receives messages, chart context and tool results.
5. Click **Save and return**. Switching providers starts a new chat. Each profile saves the model, connection, image support, context, output limit, reasoning and streaming preferences. Cloud profiles using API keys start with 32k context, 4096 output tokens, server-default reasoning and text only. Adjust these to match your model.

| Provider | API base URL | Proxy environment variable |
| --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1` | `QT_OPENROUTER_API_KEY` |
| OpenAI | `https://api.openai.com/v1` | `QT_OPENAI_API_KEY` |
| DeepSeek | `https://api.deepseek.com` | `QT_DEEPSEEK_API_KEY` |
| Anthropic | `https://api.anthropic.com/v1` | `QT_ANTHROPIC_API_KEY` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `QT_GEMINI_API_KEY` |
| Groq | `https://api.groq.com/openai/v1` | `QT_GROQ_API_KEY` |
| Mistral | `https://api.mistral.ai/v1` | `QT_MISTRAL_API_KEY` |
| Custom | `QT_CUSTOM_BASE_URL` | `QT_CUSTOM_API_KEY` |

**Custom** supports compatible Chat Completions and Messages endpoints. Enter an HTTPS base such as `https://example.org/api/v1`. For proxy access set the same address in `QT_CUSTOM_BASE_URL` before startup. The proxy rejects a mismatch. For private IPs or localhost use **Local LLM**.

In Bash, enter the key without displaying it or saving the value in command history. Unset the variable after stopping the server.

```bash
read -rs -p "OpenRouter API key: " QT_OPENROUTER_API_KEY
export QT_OPENROUTER_API_KEY
uv run --project proxy proxy/proxy.py --moex-proxy
unset QT_OPENROUTER_API_KEY
```

### Connecting to a model on this computer or the LAN

Choose **Local LLM**. When running locally with `uv run --project proxy proxy/proxy.py` or `npm start` and the `/v1` path, leave **Auto** selected. For GitHub Pages without a paired proxy, configure browser access on the model server. See [Local LLMs and CORS](#local-llms-and-cors) for API addresses, six server configurations and connection checks.

**Image support.** Under **AI → ⚙ → Model and provider → Image support**, the default is **On · Text and images**. If your model supports vision, Trading Buddy can request a screenshot of the active chart or a background chart for another symbol or timeframe with `capture_chart`. Each screenshot requires your approval. For a text-only model, choose **Off · Text only** and select **Save and return**. Screenshots become unavailable to the model. Candle data and indicator values remain available in modes with tools. The setting persists in this browser and leaves external WebMCP permissions unchanged.

### Markdown in chat

The message field shows your original text. Markdown formatting appears in the chat after you send the message. In Buddy settings, find **Send message** above **Model and provider**. By default, **Ctrl + Enter** sends and **Enter** inserts a new line. If you select **Enter** to send, use **Shift + Enter** for a new line. This also applies to commands and message edits.

Chat formats your messages and displays model replies as they arrive. It supports headings, lists, quotes, tables, **bold**, *italics*, HTTP and HTTPS links, inline code and code blocks. HTML appears as text. External Markdown images do not load. Commands including `/js` use the original text without formatting.

### Chat sessions

Click **Chats** on the left below the Trading Buddy header. Each row shows the chat name, the symbol and timeframe active when the last request was sent, the date, time and model. The current chat is highlighted. Press **Esc**, click the close button or click the area to the right of the list to hide it.

- **Pencil** lets you rename the chat. The initial name comes from the first request. Enter up to 100 characters and press **Enter** or click the checkmark. Press **Esc** to cancel. New messages keep your chosen name.

- **New** starts a separate conversation. Empty chats stay off the list. Select a row to restore the conversation, role, summary and tool results. In long chats, click **Show older messages** at the top to read earlier entries.
- After an error, reopen the chat and send **continue**. The assistant recovers the unfinished request and can use short excerpts from recent AI tool results. It treats those results as historical data. Reopening the chat never runs saved actions or restores session approvals.
- **Autosave** is on by default. After each reply the browser saves the chat in IndexedDB for this terminal address. After a reload, open **Chats** and select a conversation. Unsent drafts stay in memory.
- Turn off **AI → ⚙ → Chat history and context compression → Automatically save history** and click **Save and return** to make new chats temporary by default. Existing chats keep their storage mode.
- **Temporary chat** starts a conversation that disappears when you reload or close the tab. Full terminal exports include temporary conversations.
- **Bookmark** pins a favorite to the top of the list. Bookmarking a temporary chat saves it in this browser. Removing a bookmark keeps the conversation in history.
- **Clear history** asks for confirmation before deleting ordinary chats and temporary chats in this tab. Favorites remain available.
- **Trash** deletes the conversation and its saved copy after confirmation. Download the Markdown file first to keep a separate copy.

Wait for the reply to finish or click **Stop** before switching. The current chart stays open. Reopening a chat does not rerun tools. Switching conversations resets Trading Buddy’s approvals for code execution and timeframe changes. If the model or endpoint has changed, you will be asked to confirm before opening the chat. The next request will share its context with the current model.

**Edit and resend**

Click **Resend** on your message to repeat the original request, or click the **pencil** to edit it. Submit with the button or your selected send shortcut. Esc cancels editing. The draft in the main input is preserved.

After confirmation, the assistant replaces the selected request and discards everything after it, including replies, tool results and later summaries. The new request uses the current chart and assistant settings. Download the chat as Markdown first to keep the previous version.

For manual `/js`, `/python`, `/search`, `/fetch` and `/tables` commands, you can edit the arguments. Review the command before running it again. Earlier changes to the chart and terminal remain in effect.

### Saving a chat

Click the download icon to the right of the settings gear at the top of the chat. **Download chat as Markdown (.md)** becomes available after the first entry. The file includes original message formatting, collapsed tool calls and their results, chart snapshots, errors and summaries. During a streaming reply, the file includes the text received so far. Unsent drafts stay out of the file.

The file includes the entire selected chat, including messages from before context compression. Check the messages and tool results for sensitive data before sharing the file.

### Loop protection

Open **AI → ⚙ → Loop protection**. Protection and **Streaming** are on by default. Text appears as the server generates it. The terminal checks answer text and separately supplied reasoning for repetitions. Tools run only after the response is assembled. If your server does not support SSE, turn off streaming. The terminal then checks the completed response.

**pp** (prompt processing) and **tg** (generation) are in tokens per second. Server measurements take priority. **≈** marks estimates. Streaming **tg** uses the interval between the first and last output fragments, falling back to the full request duration when necessary. Estimated **pp** includes network latency, queue time and any hidden reasoning before the first output. Known cache hits are deducted from the input. **cache** uses only API or engine data. A dash means unavailable data, while 0% means no cache hits. During streaming, incoming data refreshes the display about every three seconds. Until API token counts arrive, estimates use the size of streamed text, reasoning and tool arguments.

On the first detection the terminal shows the reason, interrupts the repetition and asks the model to change approach. A second detection stops the turn. **Stop** interrupts streaming and cancels pending retries. Completed actions remain in effect. Counters apply to one user message in the built-in chat.

| Setting | Default | Behavior |
| --- | --- | --- |
| Identical calls | 3 | Blocks the third consecutive call with the same name and arguments before execution. JSON key order does not matter. |
| Identical errors | 3 | Detects three consecutive identical tool errors. Success resets the count. |
| Text copies | 4 | Counts consecutive copies of a fragment, including the first occurrence. |
| Min. characters | 50 | Minimum fragment length. Also checks for a full match with the previous answer of at least this length. |
| A/B cycles | 3 | Blocks the final B in A B A B A B. |
| Model retries | 2 | Up to two additional generation attempts per turn for temporary failures, empty responses or broken streams. Zero disables retries. |
| Timeout (s) | 600 | The timeout defaults to 600 seconds. During streaming each batch of data, including reasoning and tool calls, restarts the countdown. Without streaming it covers the entire attempt. Set it between 1 and 21,600 seconds (6 hours) in Loop protection. |

Retries reuse completed tool results. Denied permission and output token limits do not trigger automatic retries. **Calls** under **Context and output** still limits the whole turn. Timeout and retries remain active with protection off.

**Calls** above the input shows the number of calls used for this message, for example 7/64. Each call in a batch counts separately, including failed attempts. If the model requests more calls than remain, choose **Increase to …** to double the limit for this message only (up to 512) or **Stop tool calls** to ask for a final answer from the available results. You can approve more than one increase. A batch runs only if it fits in full. At 512 the model is asked to finish automatically. The next message uses the limit from settings.

The detector looks for literal repetitions. Templates and repetitive tables can trigger false positives. Increase thresholds if needed. Verify meaning and factual accuracy separately.

### Chat commands

Type `/` at the start of a message. Click a command or use **↑** and **↓** to select one. With the list open, **Enter** or **Ctrl + Enter** selects the highlighted item, **Tab** completes it and **Esc** cancels the command. For `/reasoning`, choose a level from the second list. Outside the menu, the **Send message** setting applies. The terminal handles commands locally and keeps them out of the conversation history.

| Command | Action |
| --- | --- |
| `/compress` | Summarize older messages now, even when automatic compression is off. If all messages are in the part of the conversation you chose to keep, the terminal shows a hint. |
| `/reasoning` | Open the list of reasoning levels. A check mark identifies the current level. |
| `/reasoning xhigh` | Set and save the level for future requests. ChatGPT levels depend on the model. For other server profiles choose from `low`, `medium`, `high`, `xhigh`, `max` and `server` (server default). |
| `/search MOEX ISS` | Find links via DuckDuckGo without calling the model. The default is five per page. |
| `/fetch https://example.com/` | Read a page in the panel without sending it to the model. |
| `/tables https://www.w3schools.com/html/html_tables.asp` | View HTML tables from a page. |
| `/js return 6 * 7;` | Run JavaScript locally without sending code or output to the model. |
| `/python --bars=100 print(df.tail())` | Show the last rows of the local candle DataFrame. Enable Python first. |

### Web search with DuckDuckGo

Type `/search` followed by a query of up to 300 characters. Send the command to search DuckDuckGo. The terminal shows titles, domains and snippets. Click a title to open the page in a new tab. Direct search results stay in the panel and are excluded from model requests.

To have Trading Buddy use search results, choose **Analyst**, **Agent** or **Developer** and ask a question such as “Search the web for MOEX ISS documentation and cite the sources.” The `web_search` tool is also available through WebMCP. Review the query before approving each call. DuckDuckGo and the configured proxy can read the query, so keep personal details and keys out of it. The agent receives up to 10 results (5 by default) with snippets only. The tool is unavailable during replay.

The search route is available with **npm start** in either edition and with `uv run --project proxy proxy/proxy.py` in the browser edition. Restart the server after updating. Enable **Web Search** on the paired proxy. On **GitHub Pages** without a local proxy, open **Settings → Data sources and proxy**, enter a trusted HTTPS proxy, select **DuckDuckGo** and save. The proxy must allow GET requests to `https://html.duckduckgo.com/html/` with the `q` parameter, return the original HTML and allow CORS for the terminal origin.

Search depends on DuckDuckGo's HTML layout. If a proxy is missing, the service limits requests or asks for a verification step, select **Open in DuckDuckGo** on the search card.

### Web settings and cache

Open **AI → ⚙ → Web Search · Web Fetch** and choose **Save and return** after editing. Commands, Trading Buddy and WebMCP share these settings.

| Setting | Default | Effect |
| --- | --- | --- |
| Results | 5 | From 1 to 10 per page. **Show more** displays the next batch of unique links, up to five pages. |
| SafeSearch | Moderate | Choose strict filtering or turn the filter off. |
| Region, language | Auto | For example, `us-en` and `en`. The language is a preference sent via an HTTP header. |
| Period | Any time | Past day, week, month or year. The search provider handles region, date and safety filters. Check publication dates at the source. |
| Search domains | All sites | Up to five comma-separated domains without a protocol or path, e.g. `moex.com, cbr.ru`. The terminal checks every result against these domains and their subdomains. |
| Interval | 2 s | Minimum time between web request starts in this tab, from 0 to 10 seconds. |
| Retries | 2 | From 0 to 3 retries on network failures, timeouts and HTTP 502, 503 or 504. No automatic retries for HTTP 429 or DuckDuckGo challenges. |
| Cache | On | Search results last 5 minutes, page text and tables 15 minutes. Set each lifetime from 1 to 60 minutes. |

Cards show the retrieval time. **Refresh** requests fresh data. **New**, reloading the tab and changing web settings clear the in-memory cache. Errors stay out of the cache. Error cards include the error code, HTTP status, attempt count and suggested wait when available. The proxy must forward search parameters `q`, `kl`, `kp`, `df`, `s`, `dc` and `vqd`. Forward `Accept-Language` for language preferences.

### Reading pages with Web Fetch

Type `/fetch` followed by a public HTTPS URL or click **Read** under a DuckDuckGo result. The terminal shows the title, link and first 12,000 characters. **Read more** uses the cached page while it is available. Positions may shift if the page changes after a reload. The command and buttons work without a model.

For analysis, choose **Analyst**, **Agent** or **Developer** and ask “Read https://example.com/ and summarize it.” Trading Buddy can also find a source with `web_search` and request its text with `web_fetch`. Each fetch by Trading Buddy or a WebMCP agent requires approval. Review the URL and query parameters. Keep keys and tokens out of URLs. The agent tool is disabled during replay.

Restart the local server after updating. It reads up to 2 MiB from public HTTPS domains over IPv4 on port 443. It checks the site's certificate, omits cookies and model credentials, and blocks redirects. Use the final URL if a page redirects. Supported formats include HTML, plain text, Markdown, CSV, JSON and XML. Page scripts do not run, so dynamic content may be missing. PDFs and pages requiring sign-in are unsupported.

Enable **Web Fetch** on the paired proxy. On **GitHub Pages** without a local proxy, open **Settings → Data sources and proxy**, set a trusted HTTPS proxy and select **Web Fetch** separately from DuckDuckGo. The proxy sees the URL and response. It must validate destinations at connection time, block local networks and redirects, return UTF-8 text with the original content type and allow CORS for the terminal origin.

All three web tools accept `refresh: true` to bypass the cache. A successful response includes `cached` and a retrieval `timestamp` in Unix milliseconds. Network failures report `error`, `message`, `provider`, `attempts`, `retryable` and, when available, `status` and `retryAfter` in seconds.

### Extracting tables

Type `/tables` and a public HTTPS URL or select **Tables** on a page card. Choose a table by caption and size. Scroll sideways to see more columns or click **More rows**. Values remain strings with their original decimal separators and units. Merged cells expand across rows and columns.

The terminal reads up to 20 HTML tables with up to 500 rows including headers, 40 columns and 400 characters per cell. The combined budget is approximately 250,000 characters. Extraction uses the HTML before scripts run. Trading Buddy and WebMCP calls require approval even for cached data.

### Python sandbox

**Python is off by default.** Open **AI → ⚙ → Python sandbox**, choose **On** and click **Save and return**. The `run_python` switch under **Tools** controls the same setting. Open **Python · Data analysis** in a new chat. All ten prompts are visible even when Python is off. The **Settings** button in the group opens the Python switch directly and keeps your selected prompt in the input field.

Examples cover return distributions, volatility, drawdowns, an hourly heatmap, volume spikes, FFT, autocorrelation, scenario simulation, EMA strategy testing and a reusable Bollinger Bands script. All examples use the default NumPy, Pandas and Matplotlib packages.

The initial download requires internet access and HTTPS or localhost. The first run or **Download** button fetches Pyodide, NumPy, Pandas and Matplotlib from jsDelivr (about 23 MB of traffic). The browser verifies the files and saves them in a separate cache if space permits. **Clear cache** removes these files. You can also select SciPy, scikit-learn and statsmodels. Import these optional packages explicitly in your code.

**Manual use.** Type a command in the chat. The code and output stay local. Use **Shift + Enter** for new lines and send the command to run it.

```python
/python --bars=200
print(symbol, tf, len(df))
print(df.close.describe())
r = df.close.pct_change().dropna() * 100
plt.hist(r, bins=20)
plt.xlabel("Return (%)")
plt.show()
```

- The sandbox imports `numpy as np`, `pandas as pd` and `matplotlib.pyplot as plt`. Chat shows printed text, the last expression and the current Matplotlib figure (one PNG up to 1 MiB). Use `plt.subplots()` for multiple plots.
- `df` holds up to the requested number of recent candles, oldest first. Columns are `time` (UTC seconds), `open`, `high`, `low`, `close` and `volume`. Without `--bars` the DataFrame is empty. Buddy settings control the candle limit.
- Each run uses a fresh isolated Web Worker. Variables and files are discarded. Python has no access to the terminal page or network, even when JavaScript networking is enabled. Installing packages from the internet is unavailable. The execution limit defaults to 60 seconds, adjustable from 5 to 180 seconds, excluding download and startup. Click **Stop** to interrupt execution.

In Hybrid mode, `run_javascript` is available from the first request in **Analyst**, **Agent**, **Developer** and **Bonds**. You can disable it in the tool list. Running code requires permission.

**With Trading Buddy.** In **Analyst**, **Agent** or **Developer**, ask “Use run_python to compare volatility on 5m and 1h with 300 candles each and plot the results.” The tool accepts `code`, `barCount`, `symbol`, `tf` and `timeframes`. Multiple intervals are available as `frames["5m"]` and `frames["1h"]`. The `df` variable holds the `tf` interval or the first requested one. Replay restricts data to the active chart through the current candle.

Review the code and candle count before approving. The model receives text output and, when image support is enabled, the generated plot. External WebMCP agents receive both text and any PNG. Approve once or allow subsequent calls in the chat. WebMCP has a separate grant covering all connected agents. Click **Revoke** beside **Python auto-run** to restore individual prompts. Turning Python off clears both grants.

### JavaScript sandbox

**With Trading Buddy.** In **Analyst**, **Agent** or **Developer** mode, ask “Use run_javascript to calculate the average close of the last 20 candles.” Review the code, chart, candle count and time limit in the approval dialog. The requesting agent receives the result, including console output.

- **Deny** cancels the run.
- **Allow once** runs only the displayed code. The next call requires approval again.
- **Allow all in this chat** runs this and subsequent JavaScript calls without further prompts. Trading Buddy can run different code and read candles for other symbols and timeframes. Starting a **New** chat or changing the model or API address resets this permission.

Select **Revoke** next to **JS auto-run** above the chat to restore individual prompts. Use **Stop** to interrupt Trading Buddy's current calculation. **Allow all for WebMCP** grants separate permission to all connected WebMCP agents. Changing the WebMCP access level or disabling WebMCP resets that permission. Reloading the page or changing sandbox network settings resets both permissions.

**Manually.** Type `/js` followed by your code in the message field. Sending the message runs the code immediately. For example, `/js --bars=20 return bars.reduce((sum, b) => sum + b.close, 0) / bars.length;` averages up to 20 of the latest available closes. Without `--bars`, `bars` is empty. Use `console.log()` for intermediate values and `return` for the result. Top-level `await` works. Use the stop button to cancel a calculation. Stopping or encountering an error restores your code in the input field.

`bars` contains copies of active chart candles, oldest first. Each candle has `time` (UTC seconds), `open`, `high`, `low`, `close` and `volume`. Replay includes data only through the current candle.

Each run gets a fresh Web Worker inside an isolated frame. It has no access to the terminal page, site storage or indicator APIs. State is discarded after each run. The default timeout is 10 seconds. Output is capped at 8,192 characters. There is no separate memory limit.

**Network access is off by default.** Under **AI → ⚙ → JavaScript sandbox → Network access**, select **On**, read the warning, choose **Enable network**, then **Save and return**. The setting persists in this browser for `/js`, Trading Buddy and WebMCP. The **JS online** badge shows when access is active. Replay always disables network access.

**Risk of data exposure.** Code can include candles, strategy parameters or secrets in a request URL. The site and proxy can see that URL. A malicious page may trick the model into sending private information. Review the code and the complete URL, including query parameters.

Leave **Trusted domains** blank to approve every request. You can list up to five exact hostnames separated by commas, such as `iss.moex.com, www.cbr.ru`. Requests to those hosts skip the URL prompt. Subdomains require their own entries. JS auto-run leaves network permissions unchanged.

Try `/js return (await fetch("https://example.com/")).text();` or use `await response.json()` for JSON. Each run allows up to three public HTTPS GET requests through Web Fetch, with a 2 MiB limit per response. Requests omit cookies and terminal keys, skip caching and never retry automatically. HTTP errors reject the request. On GitHub Pages configure a trusted **Web Fetch** proxy that blocks private addresses and redirects. With networking enabled, manual `/js` commands get 30 seconds. Time spent approving URLs counts toward the limit.

### Artifacts in chat

Choose **Artifacts** in a new chat or ask “Build an interactive HTML chart of visible candles with a volume toggle.” Use Analyst to read the chart. Chat also works when you provide the data.

Assistant replies with fenced `html`, `artifact` or `svg` blocks display cards. Select **Code** to review the source before clicking **Preview**. Inline JavaScript, CSS, SVG and Canvas run in an isolated frame without terminal APIs or external libraries. Never enter secrets.

The preview takes 52% of the window height. Use **Expand** for a larger card or **Full screen** to fill the display. Press Esc to exit. Switching between code and preview preserves state. Use **Restart at current size** for charts that only measure the available space on startup. This resets inputs. The copy icon in the header copies the source even during preview. **Stop** resets it. Reopening a saved reply never runs code automatically. Download saves the original HTML or SVG. Files opened separately run outside the preview sandbox.

### Model reasoning

Open **Chat history and context compression → Show model reasoning** in settings. This option is on by default. When the model returns separate reasoning or a summary, click **Thinking** above the answer or tool call. For streams, the timer measures the interval from the first reasoning fragment to the first reply fragment or the end of generation. Hiding these blocks does not change model reasoning settings. Saved chats retain these blocks. Markdown exports omit them. Turning the option off hides existing blocks and stops saving new ones.

### Context compression

Auto compact is enabled by default under **AI → ⚙ → Chat history and context compression**. At **80%** usage, the terminal asks the selected model to summarize older messages in a separate request. It can start earlier to reserve room for the reply.

Context is checked before sending a message, after each batch of tool calls and after the final answer. When space runs low, the model summarizes earlier steps for the current request. The original prompt stays intact. Calls and their results are handled together. Compaction never interrupts generation, including Thinking.

| Setting | Default | Effect |
| --- | --- | --- |
| Auto compact | On | Turning this off restores the previous behavior of dropping older turns as history fills up. Manual compression remains available. |
| Threshold (%) | 80 | Context usage that triggers compression. |
| Summary tokens | 8,192 | Output limit per summary request, capped at one quarter of the context window. |
| Keep messages | 10 | Recent messages kept verbatim. Each question and reply counts as two. Enter an even number or 0 to summarize everything. If the recent messages alone exceed the budget, the terminal summarizes additional pairs. |

The meter above the input shows context usage from the last request. **≈** indicates an estimate, for example immediately after compression. Type `/compress` to start early.

Expand **Messages summarized** to review the notes. They can include symbols, timeframes, indicator settings, findings and open tasks. The model may miss details. Earlier messages remain visible in the chat. Future requests include the summary and recent turns. Subsequent compression updates the previous notes. The summarizer has no tools. Cancellation or an error preserves the previous history. Each chat has its own conversation history and notes.

### Modes and examples

The chat initially shows 49 examples in nine groups. Each new chat opens the first enabled group with visible prompts. Click another group heading to see its buttons.

Click a short title to insert the full prompt. You can edit it before sending. Each built-in button shows the minimum mode. If the current mode lacks the required tools, Trading Buddy switches to that mode. Otherwise your current mode stays active. Disabled tools remain off and their names appear above the input. Enable Python in settings before using the Python examples. You still send the message and approve actions yourself. To see the examples again, click **New**. This clears your current conversation.

Under **Chart actions**, click **Draw support and resistance levels**, review the message and send it. Check the symbol, timeframe and price. **Allow once** approves one drawing. **Allow drawing in this chat** lets Trading Buddy add levels, trendlines and zones on any active chart until you change chats or reload the page. Click **Revoke** next to **Drawing · AI** above the conversation to stop automatic drawing. WebMCP has a separate grant for all connected agents until WebMCP disconnects or the page reloads. New lines preserve existing drawings. For manually typed requests, select **Agent** or **Developer**. In **Tools**, check that `draw_horizontal_line` for levels, `draw_trendline` for trendlines and `draw_zone` for zones are enabled.

**Drawing styles for Trading Buddy and WebMCP**

Pass `price` to `draw_horizontal_line`. For `draw_trendline` (alias `draw_line`) and `draw_zone`, supply two anchors with `from`, `price1`, `to`, `price2`. Use UTC Unix seconds within the chart history, earlier point first. All style fields are optional.

| Field | Value |
| --- | --- |
| `kind` | `support` green, `resistance` red, `neutral` orange. Without a preset, trendlines are blue, levels and zones orange. |
| `color` | A `#RRGGBB` color overrides `kind`. |
| `width` | Line or border width in pixels. Supply an integer from 1 to 5. Default 1.5 px. |
| `style` | `solid` (default), `dashed` or `dotted`. |
| `opacity` | Integer from 0 to 100 percent. Default 100. Zone fill uses 12% of the specified opacity. |
| `label` | Single-line caption of up to 80 characters. Horizontal levels retain the price on the right. |

Try asking “Draw solid green support and dashed red resistance. Label both levels. Mark the consolidation zone with a dotted orange border.”

Sample arguments for `draw_horizontal_line` at a specified price

```json
{"price":285.5,"kind":"support","color":"#22c55e","width":2,"style":"dashed","opacity":90,"label":"Support"}
```

| Mode | Capabilities | Sample prompt |
| --- | --- | --- |
| Chat | Conversation and HowTo without chart access | Explain how EMA and Super Smoother differ |
| Analyst | Read data and perform calculations | Estimate the dominant cycle and phase. Include the time of the last candle |
| Agent | Also edit charts and strategies | Add EMA 20 at 1h with a one-bar shift |
| Developer | Also read source and draft code | Draft an EMA crossover indicator, validate it and open the draft |
| Bonds | MOEX screening, payments, issuers and portfolio proposals | Compare five OFZ bonds with duration up to 730 days |

### Bonds in AI

Select **Bonds** in the AI mode selector or open the **Bonds** examples in a new chat. This role includes the guide, bond tools and a JS sandbox for calculations on retrieved numbers. The sandbox in this role has no access to charts, strategies or the network. WebMCP can use this mode independently.

- `search_bonds` accepts `query`, `issuer` (name or INN), `type`, `currency`, `rating`, `risk`, ranges `minYield/maxYield`, `minPrice/maxPrice`, `minDays/maxDays` (duration), `minCoupon/maxCoupon` and `from/to` (maturity as YYYY-MM-DD). Use `minTrades: 30` and `tradeDays: 5` to check each of five sessions. `includeCouponMonths` loads months for the returned page. Use `sortBy`, `ascending`, `offset` and `limit` to order and page results. Load the local issuer directory and approve access for local filters. `includeIssuer` includes issuer fields in results.
- `search_bonds_by_coupon` searches published MOEX ISS coupon dates. For example, `{"query":"ОФЗ","months":[3,9],"matchAll":true}` finds OFZ issues paying in both March and September. The default matches any listed month. Use months, dates or both. Months are checked across the entire range without requiring a match every year. Optional filters include `currency` and `type` (BONDTYPE). Each call checks 30 issues by default, up to 50. Results include coupon months within the range, the first matching date and the match count.
- `get_bonds_cashflow` returns the payment calendar per bond for 1–20 SECIDs. Try `{"secids":["SU26238RMFS4","SU26240RMFS0"],"from":"2027-01-01","to":"2027-12-31","type":"coupons"}`. Omit `type` to include both coupons and principal or use `"type":"amortizations"` for principal repayments including redemption. The default page contains up to 200 payments, maximum 500.
- Both tools use inclusive payment dates `from` and `to`, defaulting to today in Moscow through the end of the published schedule. Pass a non-null `nextOffset` as `offset` with the same filters. Search pages cover candidates before matching, so an empty page can have a continuation. Check `errors` for failed requests, `noSchedule` for empty ISS schedules and `amount: null` for unknown amounts. Check settlement dates when estimating payments on a new purchase.
- `get_portfolio_cashflow` totals future payments using the quantities held. Use `{}` for all accounts or `{"account":"Broker 1","groupBy":"quarter"}` for one account. For a saved proposal, supply its `proposalId` from `list_bond_proposals` instead of `account`. Portfolio access requires permission. Set `groupBy` to `day`, `month` (default), `quarter` or `year`. Totals cover the entire `from`–`to` interval by currency. Proposals count only payments strictly after settlement. Issues without a settlement date appear in `missingSettlement` and are excluded from totals.
- `build_bond_income_portfolio` drafts a portfolio using published coupons. For example, `{"budget":1000000}` searches RUB-denominated OFZ bonds for 60 calendar months including the current month. If monthly coverage is incomplete, it tries quarterly coverage. Use `"frequency":"quarterly"` to start with quarters. Optional filters include `secids`, yield bounds, `maxIssues` (default 12), and either `years` or an end date `to`.
- The search considers up to 100 eligible issues ranked by today's trade count. Each step picks the issue covering the most remaining periods with confirmed positive coupons. This is a heuristic. Costs include whole lots and accrued interest, excluding fees and taxes. Principal repayments are separate. Check `missingMonths` for gaps in confirmed positive income, `unknownMonths` for coupons with unknown amounts and `monthsWithoutPublishedCoupons` for months without published coupon dates among selected issues. No trades are placed. To save the draft, pass `positions` to `save_bond_proposal` and confirm.
- `get_bond_info` returns the issue, issuer and tax ID (INN). Check the quote time and price source. The previous close may be used when the last trade is missing.
- `get_bond_cashflow` lists coupons and principal payments after settlement. `calculate_bond_yield` estimates effective annual yield to maturity on ACT/365 without taxes, fees or early redemption. Unknown future amounts prevent calculation. Update and restart the proxy if you use it for payment data.
- `get_bond_issuers`, `get_bond_issuer` and `update_bond_issuer` handle manual assessments by INN. Optional fields include rating, risk, agency, date, source and notes.
- `get_bond_favorites`, `add_bond_favorite` and `remove_bond_favorite` manage favorites.
- `list_bond_proposals` lists alternatives. `get_bond_proposal` reads a proposal and its valuation by `id`. To create one, call `save_bond_proposal` with a unique `name`, optional `note` and `positions` containing `secid`, `quantity` and optional `comment`. For edits, read the current proposal first and include its `id`, current `revision`, complete replacement positions and notes. Only the user can delete proposals.
- `get_bond_accounts` lists accounts in directory order, including empty accounts, position counts, values including accrued interest by currency and unpriced tickers. A blank name means Unassigned.
- `search_funds` searches RUB exchange-traded funds on TQBR by `query` (ticker such as `MOEX:LQDT`, name or ISIN). Results include unit price, source, snapshot time and trade count. PREVPRICE denotes a previous price. The default page contains 25 funds.
- `get_portfolio_performance` calculates unrealized price gains and losses on open holdings. Filter by `account` and/or `secid`. Use `account: ""` for unassigned holdings. The default page contains 50 positions. Account and currency totals cover all matches. Both this tool and `search_funds` accept a zero-based `offset` and a `limit` of 1–100.
- For fund units, `pnl` equals the current price minus average cost, multiplied by quantity. For bonds, multiply the clean price difference in percentage points by current face value and quantity, then divide by 100. Aggregate `pnlPct` uses aggregate cost on the same nominal basis. Accrued interest, coupons, principal repayments, fees, taxes and exchange rate movements are excluded. Rows with missing inputs state a reason and are excluded from totals.
- `get_bond_portfolio` and `get_bond_allocation` show values including accrued interest and issuer weights by currency. Unpriced holdings are listed separately and excluded from weights. Set `account` to an exact account name or an empty string for unassigned holdings. Omit it for all accounts.

Personal reads and changes require approval. The caller receives the result. Holdings, favorites and issuer assessments are stored in this browser for this terminal address and included in full backups.

### Developing strategies with Trading Buddy

Expand **Strategy development** in a new chat. Use **Analyst** to read rules, validate a strategy and request a report. Choose **Agent** or **Developer** to edit and save drafts. You can edit each sample prompt before sending.

1. Ask “Open an EMA 9/21 crossover in the tester. Use a 2% stop and a 0.1% fee per side.” Trading Buddy can check the JSON with `validate_strategy`. It checks rules, inputs and indicator outputs. Request a historical test separately.
2. Before approving `create_strategy`, compare the proposed settings with the current draft. Approval replaces that draft and clears the previous test results. Save earlier edits first if you need them.
3. Ask “Add a time exit after 20 bars. Keep all other settings.” The `update_strategy` tool applies `changes` to the current draft or a copy of the selected strategy. Each supplied field replaces the entire previous field, including rule arrays and the `indicators` object. The saved original stays unchanged.
4. Ask “Report on the current draft over the last 1000 bars and review the first 10 trades.” The `get_strategy_report` tool recalculates on the active chart’s displayed bars up to the replay cursor. Set `bars` from 50 to 3000. Results include the actual range, settings, statistics and chronological trades with prices, timestamps and exit reasons. Set `limit` from 1 to 100 trades per page, default 20. For the next page, pass `nextOffset` as `offset` and keep the other inputs unchanged. A value of `null` marks the end.
5. Ask “Save the current draft as EMA 9–21.” The `save_strategy` tool shows the name and rules for separate confirmation. To replace a saved strategy, explicitly request an overwrite (`overwrite: true`) and approve it. If the underlying data changes during approval, request the action again.

`list_strategies` returns separate lists of saved names and built-in presets. Without arguments, `get_strategy`, `validate_strategy` and `get_strategy_report` use the current draft, including manual edits. Supply `name` for a saved strategy or `preset` for a built-in template. Validation and reports also accept inline rules in `strategy`. Calling `run_backtest` without arguments still selects the EMA 9/21 preset.

Tools support up to six built-in indicators and eight conditions per entry or exit group. Custom JavaScript and drawn lines are unsupported in these rules. For lower-timeframe fills (`intrabar: "magnifier"`), run the test in the tester itself. Differences in replay position, chart type, history range or execution settings can change results. These tools do not place orders.

### Copying from chat

Click the two-sheet icon in the upper-right corner of your message or a completed reply to copy the original Markdown, including links. Code blocks and tables have their own copy icons in the upper-right corner. Code copies without Markdown fences. Table columns are separated by tabs so you can paste them into a spreadsheet.

Expand a tool call to copy its arguments, output, JavaScript code, page text or a search result with its link. The button copies the displayed excerpt, including rows outside the scroll area. Browsers that support writing images to the clipboard can also copy chart snapshots as PNG. A brief **✓** confirms success.

### Prompt collection

Open **AI → Buddy settings → Prompt collection** to customize the buttons at the start of a chat. **Role prompts** controls system instructions separately.

1. Choose a group. The number beside its name counts available buttons. Click **Rename** to edit the name.
2. Click a prompt row with a pencil. The first line labels the button, and clicking it inserts the full text. Select a suggested mode for the hint. Edited prompts and user-created prompts keep the current mode.
3. Uncheck a prompt or **Show group** to hide buttons. Re-enabling a group preserves individual prompt selections.
4. Click **+ Group** to create a section. **+ Prompt** adds an entry to the selected group, including a built-in group. Empty groups appear only in settings. Deleting your own prompt or a group with its contents requires confirmation in the editor.
5. **Reset prompt** restores the original text and suggested mode and enables the button. **Reset group** restores one built-in group. **Reset built-ins** restores all nine default groups and 49 prompts. Resets keep your groups and added prompts.
6. Click **Save and return**. Changes are stored in this browser for the current terminal address. Custom text stays as written when you switch languages. Unchanged defaults follow the interface language. Editing the collection preserves your conversation. To see the buttons again after sending a message, start a new chat.

### Role prompts

Open **AI → Buddy settings → Role prompts**. The four original roles share a default prompt. Bonds adds specialized instructions. It gives Bormotunchik a friendly tone with occasional gentle humor and asks him to distinguish facts from hypotheses, explain disagreements and flag risks. A custom prompt replaces this default for the selected role.

1. Choose a role. This leaves the current chat mode unchanged.
2. Edit **System prompt**. You can keep the original and append your own instructions. For Analyst, try “Start with a short conclusion. Then compare indicator signals in a table by timeframe and flag conflicts.”
3. Edit other roles if needed. A dot next to a role marks a custom prompt.
4. Click **Save and return**. Trading Buddy uses the current role’s prompt from your next message onward. Your chat history stays intact.

**Reset role** restores the selected role’s default. **Reset all roles** restores all five defaults. Click **Save and return** to apply the reset. Saving an empty field also restores the default for that role.

Prompts stay in this browser and can contain up to 16,000 characters per role. The model receives the text, so keep passwords and keys out of it. Expand **Instructions added automatically** to see how the terminal describes available tools and data handling. These instructions update with each request. Editing a prompt leaves tool permissions and approval requirements unchanged.

### Choosing AI tools

Choose a mode under **AI → ⚙ → Context and output → Tool router**. Click the button to the left of the role to jump to this setting.

- **Hybrid** is the default. For each message the terminal selects core tools and relevant groups locally. For example, “Draw support levels” in Agent mode loads drawing tools immediately. The model can request additional groups with `load_tools` and use them on the next step. This costs one tool call. Browser WebGPU keeps up to 12 additional recently selected tools in the open chat to help reuse the KV cache. Switching chats or roles, changing tool settings, or compressing the chat resets this selection. Server models start fresh with each message. The cache percentage refers to the last model call and can fall when the prompt, tool list or history changes.
- **Hybrid Cache** keeps the native tool list stable across topics. Additional schemas appear in conversation when selected locally or in a `load_tools` result. The model calls these tools through `call_tool`. Up to 12 extra tools carry over from the previous request in the open chat, including on server models. This can improve KV cache reuse. Switch back to Hybrid if the model confuses direct calls and `call_tool`.
- **All tools** sends every enabled tool for the role from the first step. Use this mode if your model struggles with `load_tools`.

In both hybrid modes the counter shows selected tools out of the total available for the role. Hover to see their names. The count excludes `load_tools` and `call_tool`. Each call consumes one unit of the tool call limit. All modes respect permissions and confirmations. Routing does not affect WebMCP.

Open **AI → Tools**. Select a name to inspect its description and parameters. Use the switch on the right to turn a tool off or back on. Changes take effect immediately and persist in this browser.

Ask Trading Buddy, for example, “How do I shift an hourly indicator by one hour? Link to the HowTo section.” Models with tool support can consult the guide in every mode. Click the link in a reply to open the corresponding section inside the terminal.

| Tool | Purpose |
|---|---|
| `get_help_contents` | List chapters or the subsections of a chapter. |
| `search_help` | Find excerpts by keywords, synonyms and function names such as `ta.ema`. |
| `read_help_section` | Read a section in pages, including tables and code examples. |

Search runs locally in the browser. The first lookup builds an index for the requested language in tab memory. You can ask for Russian or English. The model receives the results of its tool calls. No external search service is required.

- The button counts the tool names available to the model in the current mode. **Chat** offers only the three help tools. You can disable each individually across all modes.
- Settings apply to Trading Buddy and WebMCP. Additional tools available to external agents appear under **WebMCP only**. Manual commands `/js`, `/search`, `/fetch` and `/tables` remain available.
- Disabled tools are omitted from model requests. Enabling a tool respects existing mode and approval requirements. Disabling any drawing tool clears the shared drawing permission. Disabling `run_javascript`, `run_python` or `set_timeframe` clears that tool’s session permissions.
- Each tool shares a switch with its alias. The two pairs are `update_indicator` and `set_indicator_settings`, and `draw_trendline` and `draw_line`.

Tool calls in the chat are collapsed by default. Select a call’s heading to see its details and result. Chart changes, screenshots, alerts, watchlists and source access require approval by default. Check the requester, symbol and arguments. Linked charts follow terminal synchronization settings.

### Timeframe permissions

In **Agent** and **Developer** modes, the `set_timeframe` prompt shows the current symbol, current timeframe and requested timeframe.

- **Deny** leaves the chart unchanged.
- **Allow once** approves only the current switch.
- **Allow all in this chat** lets Trading Buddy change the timeframe of any active chart until you start a new chat or reload the page. Changing the model or API address also clears this permission.

**Allow all for WebMCP** grants separate permission to all connected WebMCP agents. Disconnecting WebMCP, changing its access level or reloading the page clears that permission.

Select **Revoke** next to **Timeframe changes · AI** or **Timeframe changes · WebMCP** above the chat to restore individual prompts. The chart keeps its current timeframe. JavaScript, symbol changes and other actions keep their own permissions.

### WebMCP for an external agent

Choose an access level under **AI → ⚙ → WebMCP**. Once enabled, a browser agent with WebMCP access can retrieve market data, calculations, the tester draft and saved strategies without individual prompts. No local model configuration is needed. Select **Off** to revoke access. Reloading the page also disables WebMCP. If the menu is disabled, check browser support for WebMCP. Experimental Chrome builds may require `chrome://flags/#enable-webmcp-testing`.

### Indicators in AI context

In **Analyst**, **Agent** and **Developer**, the terminal attaches only the visible indicator names, instance IDs (`uid`), parameters, timeframes and shifts. The list excludes readings, candles and the current price. It is refreshed per request, marked incomplete if truncated and kept out of chat history. **Chat** receives no list.

- **One indicator.** Hybrid exposes `get_indicator_values` immediately. To request the latest reading, use `{"uid":"ema9","limit":1}` with the actual instance ID from the list. For all visible indicators the assistant can fetch readings in one `get_chart_context` call.

- **Displayed values.** `get_chart_context` returns chart details and an `indicators` array. Use `limit` for 1–50 recent rows per indicator, default 5. If a 5m chart displays a 1h indicator, each row corresponds to a five-minute bar and includes the hour-based shift.
- **Independent calculations.** `get_multi_timeframe` returns `series[].indicators` for each requested interval. With `{"timeframes":["5m","1h","1D"],"limit":300,"indicatorLimit":5}` it recalculates each visible indicator using up to 300 recent candles per interval and returns five rows per indicator. The `indicatorLimit` range is 1–50. The calculation keeps the inputs, data source and shift measured in bars of the requested interval. The original indicator timeframe is `chartTf` and the calculation interval is `tf`. Results may differ from the chart if the interval or history length differs.
- **Errors.** Missing history, unavailable sources and calculation failures produce an `error` and a notice in the chat. Other results remain available. Running custom indicators again requires approval of the listed scripts. If you decline, independent built-in calculations still run.
- **Controls.** Disable `get_chart_context` under **AI → Tools** to stop automatic indicator lists. Disabling `get_active_indicators` also excludes automatic indicator lists from multi-timeframe analysis. `get_indicator_values` controls access to displayed values and `calculate_indicator` controls recalculation.

### Multi-timeframe analysis

In **Analyst** mode, compare several intervals while keeping your current chart open. For example, on a five-minute chart ask

> Compare the current symbol on 5m, 1h and 1D using 300 bars each. Analyze every visible indicator on each interval with its current settings. Compare the readings with price and volume and highlight conflicting signals or unavailable values. Keep the open chart unchanged.

The current symbol is the default. Set `symbol` to a qualified name such as `MOEX:SBER` to use another instrument. Use intervals such as `5m`, `1h` and `1D`. For the active symbol and interval the tools use displayed bars, including chart transformations. Other combinations use provider candles. In replay only the active combination through the replay cursor is available.

- **Candles.** Call `get_multi_timeframe` with `{"timeframes":["5m","1h","1D"],"limit":200}`. Request up to six distinct intervals. The configured candle limit applies per interval. Omitting `limit` requests up to 200 bars per interval within that limit. The `series` array contains `tf` and either `candles` or `error` for each interval. Successful results remain available if another interval fails.
- **Indicators.** Call `calculate_indicator` with `{"id":"ema","params":{"length":50},"tf":"1h","bars":500,"limit":10}`. The `bars` argument sets input history including warm-up and defaults to the configured candle limit. The `limit` argument selects the latest 1–500 output rows and defaults to 10. Volume profiles report POC and value area boundaries. VPVR uses the requested history as its range. Discover IDs and inputs with `list_indicators` and `get_indicator_info`. Running an installed custom indicator requires separate approval. Its code runs in the terminal outside the sandbox. Approve only trusted scripts.
- **Images.** With no arguments `capture_chart` captures the active chart including indicators. A different `symbol`, a different `tf` or an explicit `limit` renders a temporary UTC candlestick and volume chart without drawings or indicators. Try `{"tf":"1D","limit":120}`. You can select 1–500 bars, with a default of 150. Each capture requires approval.
- **JavaScript.** For `run_javascript` set a positive `barCount` and request up to six intervals. Each interval can use up to 5,000 candles within the AI candle limit. Access hourly candles through `barsByTf["1h"]`. The `bars` array uses `tf` or the first requested interval. The terminal preloads the data even when sandbox networking is off. A failed data request stops the script from running. These example arguments return the last close for each interval

```json
{
  "symbol": "MOEX:SBER",
  "timeframes": ["5m", "1h", "1D"],
  "barCount": 200,
  "code": "return Object.entries(barsByTf).map(([tf, xs]) => [tf, xs.at(-1).time, xs.at(-1).close])"
}
```

### Tool reference

| Group | Names |
| --- | --- |
| Chart and bars | `get_active_chart`, `get_chart_context`, `get_candles`, `get_visible_candles`, `get_multi_timeframe`, `capture_chart` |
| Market | `search_symbols`, `get_quotes`, `scan_market`, `get_watchlist`, `get_alerts`, `get_news`, `get_financials` |
| Web search | `web_search` requires `query`. Optional fields include `limit` (1–10), `page` (1–5), `domains` (array), `region`, `language`, `timeRange` (all/day/week/month/year), `safeSearch` (moderate/strict/off). Pass `nextPage` as `page` with the same filters and limit to continue. |
| Tables | `extract_tables` accepts `url`, `table` (starts at 1), `offset` (starts at 0) and `limit` (1–50, default 20). Returns a list of tables, `columns`, `rows` and `nextOffset`. |
| JavaScript | `run_javascript` takes `code` (up to 16,000 characters), optional `symbol`, `tf`, `timeframes`, `barCount` (default 0) and `timeout_ms` (100–30,000, default 10,000). Returns output text in `content`, an `isError` flag and the actual `barCount`. |
| Read a page | `web_fetch` accepts `url`, optional `maxChars` (1,000–30,000) and `offset` (starts at 0). Pass the returned `nextOffset` as `offset` to continue. A value of `null` marks the end. |
| Indicators | `list_indicators`, `get_indicator_info`, `get_active_indicators`, `get_indicator_values`, `calculate_indicator` |
| Ehlers DSP | `get_dominant_cycle`, `get_cycle_spectrum`, `get_cycle_phase`, `get_hurst_coefficient`, `analyze_market_regime` |
| Research | `run_backtest`, `compare_strategies`, `optimize_parameters`, `run_walk_forward`, `run_monte_carlo` |
| Strategy development | `list_strategies`, `get_strategy`, `validate_strategy`, `create_strategy`, `update_strategy`, `save_strategy`, `get_strategy_report` |
| JavaScript | `validate_js_strategy`, `get_js_strategy`, `create_js_strategy`, `update_js_strategy`, `run_js_strategy`, `optimize_js_strategy` |
| Chart edits | `open_symbol`, `open_tab`, `set_timeframe`, `set_visible_range`, `add_indicator`, `update_indicator` (alias `set_indicator_settings`), `remove_indicator` |
| Drawings | `draw_horizontal_line`, `draw_trendline` (alias `draw_line`), `draw_zone` |
| Code | `get_indicator_source`, `validate_indicator`, `create_indicator`, `update_indicator_source` |

Times are UTC Unix seconds. Active bars reflect the chart type and replay position. Live quotes and candles for other charts are blocked in replay.

Set **Candle limit** under **AI → Buddy settings → Context and output**. The default is 3,000 candles per call. Enter a value from 1 to 10,000. The browser saves this setting for Trading Buddy and WebMCP. `get_candles` and `get_visible_candles` request the configured maximum when `limit` is omitted. For a smaller sample, ask for a specific count, such as 200 candles per timeframe.

- `get_candles` reads the most recent candles from the active chart’s loaded history. For a different symbol or timeframe it requests history from the provider. Fewer candles may be available.
- `get_visible_candles` returns only candles in the chart viewport.

Trading Buddy sends column names once, followed by rows of time, open, high, low, close and volume. The 128,000-character cap for text results does not apply to these rows. Large samples can exceed the model’s context window, especially across multiple timeframes.

The scanner compares percentage changes for up to 12 symbols. Strategy tests use up to 3,000 displayed bars. Choose candlesticks for untransformed prices. Comparison runs preset strategies. Other checks also accept JSON rules with built-in indicators, entries and exits. Optimization ranks nearby settings by in-sample Sharpe. The Hurst regime label is a heuristic.

Call `validate_indicator` without arguments for a template and the available `ta` helpers. With code, it checks syntax and literal metadata in the default export. Review the calculations and code safety manually. Create and update open an unsaved draft without running it. Save or discard earlier edits first. Review all code before saving, particularly on the server edition where custom JavaScript can access local files.

## WebGPU settings

Select Browser WebGPU under **Model and provider**. The model, source, main file picker and VRAM estimate remain visible. For supported models, enable **Vision** below the model source to select or download the image projector (mmproj). Expand a heading to change its settings.

- **Memory and context** includes context size, maximum output, KV format and estimated cache size. The heading shows the effective KV format even in Auto mode.
- **Reasoning** includes Thinking or effort level, token budget and reasoning reuse. The heading reflects the budget after applying the output limit.
- **Sampling parameters** selects Auto or manual overrides for the current Thinking mode.
- **Advanced settings** includes streaming interval, local file links and model cache management.

### Advanced WebGPU settings

Each model has its own settings, included in exports. Start with Auto. Changing batch sizes, Flash Attention or CPU threads requires reloading the model into memory.

| Parameter | Usage |
|---|---|
| Batch size | Prompt batch size in tokens. For Gemma 4, Auto sets both batch sizes to 1024. Reduce them to 512 or 256 if memory runs low. |
| UBatch size | Physical compute batch size. It cannot exceed Batch size. |
| Flash Attention | Enabled by default. Choose FP16 KV cache to disable it. Q8_0 and Q4_0 require it. |
| CPU threads | WASM worker threads. Multiple threads require shared memory. More threads may not improve speed. |
| Seed | Integer from 0 to 2147483647. Keep the seed, input, tools and settings identical to improve repeatability. Results may still differ. Leave blank for runtime defaults. |
| Auto unload | Off by default. Select 1–120 idle minutes. Requests and tool waits suspend the timer. Chat and model files are preserved. |

After automatic unloading, reload the model in settings.

## Sampling parameters

Choose a Local LLM or Browser WebGPU model, then open **Settings → Model and provider → Sampling parameters**. **Auto** uses the local server defaults or the WebGPU model profile. An Auto field leaves that value to the runtime.

Select **Custom** and move a slider or enter a number. This checks the parameter automatically. Uncheck it to restore just that default. **Reset to Auto** clears the current profile. Save your changes.

- **Temperature** adjusts randomness. **Top P** limits cumulative probability, **Top K** limits the candidate count, and **Min P** sets a threshold relative to the most likely token.
- Positive **Presence penalty** discourages previously used tokens. **Repetition penalty** above 1 discourages repetition.

Settings exports include these profiles. Each WebGPU model has separate Thinking ON and OFF profiles. Local servers using the same model ID share a profile. If a server rejects a parameter, uncheck it or return to Auto.

The local Anthropic API offers Temperature, Top P and Top K.

## Local LLMs and CORS

**If the terminal and model run on the same computer**, start `uv run --project proxy proxy/proxy.py` or `npm start` in the terminal folder, open the printed local URL and leave the connection on **Auto**. For the standard `/v1` path, requests use the built-in proxy. You can leave the model server's CORS settings unchanged.

**On GitHub Pages** you can connect the local proxy with AI / LLM enabled. For direct access configure CORS on the model server as described below.

### Terminal settings

1. Start the model server. Under **AI → ⚙ → Model and provider**, choose **Local LLM** for any of the six servers and select **OpenAI · Chat Completions**. Servers supporting `/v1/messages` can also use **Anthropic · Messages**.
2. Enter the **Base URL** with the actual server port. The terminal appends `/models`, `/chat/completions` or `/messages`. Assign different ports to servers listening on the same IP at the same time.

| Server | Example Base URL | Where to allow browser requests |
| --- | --- | --- |
| llama.cpp | `http://127.0.0.1:8080/v1` | `--cors-origins` in `llama-server` |
| LM Studio | `http://127.0.0.1:1234/v1` | **Enable CORS** or `--cors` |
| Ollama | `http://127.0.0.1:11434/v1` | `OLLAMA_ORIGINS` |
| Strata | `http://127.0.0.1:8080/v1` | `cors_origins` in the engine server profile |
| Basalt | `http://127.0.0.1:8080/v1` | `cors-origin` in the `server` block |
| Maya | `http://127.0.0.1:8080/v1` | `cors_origins` in the model profile |

3. Choose a **Connection** mode. The text below the selector shows the route for the current address.

| Mode | Request route |
| --- | --- |
| **Auto** | Uses the built-in or paired proxy for `/v1` when available. Otherwise sends direct requests. Errors do not change the route. |
| **Direct** | Sends requests from the browser to the model server. The browser checks CORS when the scheme, host or port differs between the page and the API. |
| **Proxy** | Requires the built-in or paired proxy. It handles `/v1/models`, `/v1/chat/completions` and `/v1/messages` independently of the market data proxy. |

4. Enter the API key if required. Changing the address clears the key field. Click **Load models**, select an ID or enter it manually if the server does not list models. Click **Save and return**. Send a short message in **Chat** mode to verify that the server accepts generation requests as well.

**Model on another computer.** Use its private IP, for example `http://192.168.1.50:11434/v1`. The address `127.0.0.1` always refers to the machine sending the request. Supported hosts include `localhost`, loopback addresses, private IPv4 addresses (10.x.x.x, 172.16.x.x–172.31.x.x and 192.168.x.x) and IPv6 ULA such as `https://[fd00::50]:8443/v1`. Other hostnames are unsupported in Local LLM. Configure the model service to listen on its LAN address and restrict incoming connections to the required computers. Use authentication and HTTPS with a trusted certificate. Plain HTTP exposes messages and the API key in transit.

For Bearer authentication, choose **Local LLM** and **OpenAI · Chat Completions**. Enter the Base URL, for example `http://192.168.1.130:8080/v1`, then enter the token without the `Bearer` prefix. On a trusted network, allow sending the key over HTTP and click **Load models**. Approval applies to this URL and key for both direct and proxy connections. Changing the address, key or provider requires fresh approval. Re-enter the key after reloading the page.

### Which origin to allow

Open the developer console in the terminal tab and run `location.origin`. Copy the result without a path or trailing slash. The allowed origin identifies the terminal page. The API address belongs in **Base URL**.

| Terminal page | Allowed origin |
| --- | --- |
| `https://alex-shur.github.io/quant-terminal-browser/` | `https://alex-shur.github.io` |
| `http://127.0.0.1:4175/` in Direct mode | `http://127.0.0.1:4175` |
| `http://127.0.0.1:4173/` in Direct mode | `http://127.0.0.1:4173` |
| `http://localhost:4173/` in Direct mode | `http://localhost:4173` |

Access covers every page on that origin, including other projects on the same GitHub Pages domain. Keep only the addresses you use. For the Python scripts in Direct mode, replace 4173 with 4175 in the examples below. Avoid `*`. CORS controls browser access. Use API authentication and network rules to restrict access to the service itself.

### llama.cpp

For builds supporting `--cors-origins`, add the following options to your usual `llama-server` command. Separate multiple origins with commas. Replace the path to the GGUF file.

```bash
llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 8080 \
  --cors-origins "https://alex-shur.github.io,http://127.0.0.1:4173" \
  --cors-headers "Content-Type,Authorization,anthropic-version,x-api-key"
```

The special setting `--cors-origins localhost` restricts requests to the same origin, such as the built-in llama.cpp UI. For a terminal on another port, supply the full origin. If `llama-server --help` does not list these flags, use the local **Proxy** or update the build.

### LM Studio

Open **Developer → Server Settings**, turn on **Enable CORS** and check **Server Port**. Enable **Require Authentication** and enter the token in the terminal. **Serve on Local Network** is needed only for other devices. To start the server from the CLI when it is stopped, run the command below.

```bash
lms server start --bind 127.0.0.1 --port 1234 --cors
```

The `--cors` switch enables browser access without selecting a specific site. For local terminal use alone, leave CORS off and use **Proxy**.

### Ollama

For a manual start, set the environment variable in the process launching the server. If Ollama already runs as a service, configure that service to avoid starting a second instance.

```bash
OLLAMA_ORIGINS="https://alex-shur.github.io,http://127.0.0.1:4173" ollama serve
```

On Linux with systemd, run `sudo systemctl edit ollama.service`. Add the lines below, save the file and run the two commands that follow.

```ini
[Service]
Environment="OLLAMA_ORIGINS=https://alex-shur.github.io,http://127.0.0.1:4173"
```

```bash
sudo systemctl daemon-reload
sudo systemctl restart ollama.service
```

On Windows, set `OLLAMA_ORIGINS` in your user environment variables, quit Ollama from the system tray and reopen it. The `OLLAMA_HOST` variable sets the listening address. Leave it unchanged for same-computer use.

### Strata

For **Strata Inference Engine** running from source, open the active `strata-<model>.json`. Add `cors_origins` at the top level alongside `host` and `port`, outside the `args` array. Preserve the rest of the profile and restart the engine server.

```json
{
  "cors_origins": ["https://alex-shur.github.io", "http://127.0.0.1:4173"]
}
```

This field allows browser requests to `/v1/*`. The Strata desktop app has its own API address and CORS policy. Copy its API URL from the app, check the port and configure a key. The `trusted_origins` setting concerns reverse proxy access.

### Basalt

In a v2 `basalt_config.json`, add the `cors-origin` list inside the existing `server` block. Keep `version`, `models`, `engine` and your other settings. This example shows only the relevant fragment.

```json
{
  "server": {
    "cors-origin": ["https://alex-shur.github.io", "http://127.0.0.1:4173"]
  }
}
```

Restart the server with `bin/basalt serve --config basalt_config.json`. When configuring it from the command line, repeat `--cors-origin` once per origin.

### Maya

Open the active `maya-<model>.json` profile used to launch your model. Add or edit the top-level `cors_origins` field. The example shows just that field. Keep your other model settings.

```json
{
  "cors_origins": ["https://alex-shur.github.io", "http://127.0.0.1:4173"]
}
```

Restart Maya with that profile. This rule allows access to `/v1/*`. Use the same **Base URL** `http://127.0.0.1:8080/v1` for OpenAI and Anthropic and choose the protocol in the terminal. If the profile sets `api_key`, enter it in the key field.

### Checking CORS and troubleshooting

To test **Direct**, send a preflight `OPTIONS` request from Bash. Replace both addresses with your own. This check requires no key and does not start generation.

```bash
BASE="http://127.0.0.1:8080/v1"
ORIGIN="https://alex-shur.github.io"
curl -i -X OPTIONS "$BASE/chat/completions" \
  -H "Origin: $ORIGIN" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type"
```

Expect HTTP 200 or 204. Check `Access-Control-Allow-Origin` for your origin, `Access-Control-Allow-Methods` for `POST` and `Access-Control-Allow-Headers` for the requested headers. For OpenAI with a key, request `content-type,authorization`. For Anthropic, use `$BASE/messages` and request `content-type,anthropic-version` plus `x-api-key` when using a key. Actual `GET` and `POST` responses must also include `Access-Control-Allow-Origin`.

| Symptom | What to check |
| --- | --- |
| The model list loads but the message fails | Open **Network** in developer tools. Check `OPTIONS` and `POST` separately. The model list uses `GET` and may succeed without a preflight. |
| `403 Local requests only` on `__llm` | Open the local terminal URL printed by `proxy/proxy.py` or Node.js. On GitHub Pages, reconnect the proxy or choose **Direct** and configure CORS on the model server. |
| `401` or `403` from the model | Check the key, allowed origin and active profile. Restart the correct server after changing settings. |
| `404` | Check the port, `/v1` path and selected API. |
| `Failed to fetch` or blocked before `OPTIONS` | Check reachability, certificate trust and the browser's local network permission for the trusted site. Browsers can block HTTP from HTTPS pages. Use trusted HTTPS or open the terminal locally with **Proxy**. |

## Local API

In the server edition, scripts can request data from the local address printed at startup. Open `http://127.0.0.1:3777/api/health` to check it. Replace the port if needed. The static GitHub Pages edition does not serve these routes.

| Request | Result |
| --- | --- |
| `GET /api/health` | Server and connection status |
| `GET /api/search?q=SBER` | Matching instruments |
| `GET /api/symbols?group=moex` | MOEX stock directory |
| `GET /api/candles?symbol=MOEX:SBER&tf=1h&limit=500` | Hourly candles, provider and notes |
| `GET /api/quotes?symbols=MOEX:SBER,MOEX:GAZP` | Available current quotes |
| `GET /api/indicators` | Indicator IDs, inputs and outputs |
| `POST /api/backtest` | Strategy calculation using the submitted parameters |

Candle times are Unix seconds. POST, PUT, PATCH and DELETE requests require the `x-qt: 1` header. With the server running, try requesting candles from a command prompt.

```sh
curl "http://127.0.0.1:3777/api/candles?symbol=MOEX:SBER&tf=1h&limit=500"
```

## Keyboard and mouse

| Action | Where it works |
| --- | --- |
| Letter or digit | Opens symbol search with the chart active and focus outside a text field |
| ↑, ↓ and Enter | Select a search result |
| ←, →, Home, End | When an instrument tab has focus, move to the previous, next, first or last tab |
| Delete on a tab | Close the focused tab when more than one exists |
| Delete or Backspace on a chart | Remove the selected drawing |
| Shift while drawing | Constrain the direction to 45° steps |
| Ctrl or Cmd while drawing | Snap to candle values |
| Right-click | Chart menu or watchlist row colour label |
| Double-click an axis | Reset the scale |
| Esc | Close a dialog, cancel symbol selection or drawing mode, or restore an expanded bottom panel |
| Enter and Shift + Enter in HowTo | Next and previous search match |

## Troubleshooting

| Symptom | What to check first |
| --- | --- |
| SBER loads slowly | Check the current step and candle count. Reduce history to 500, select `1h` and try `MOEX:SBER@TQBR`. Check your connection and the ISS certificate |
| MOEX data is delayed | Check the chart’s access status, Passport session, market permissions and cookie access. The SBER test checks that symbol only |
| A feed opens on its own but the chart is empty | Check CORS, the browser’s network panel and provider restrictions. For public requests, configure a trusted proxy |
| Stale watchlist prices | Open the chart and check the candle time. Select one list instead of all lists and bring the tab to the foreground |
| Chart shifted or candles disappeared | Exit replay, double-click the price scale, remove comparisons or turn off logarithmic scaling, then select **Fit data** |
| An indicator is blank | Compare the calculation length with the number of candles. Check the source, volume, timeframe and visibility in the legend |
| No trades in the tester | Check for crossings after the indicator warm-up and a following bar for the fill. For CSV files, verify timestamps and interval |
| An alert did not arrive | Check alert status, trigger frequency, condition, notification permissions, data availability and whether the tab or server is running |
| Lists missing after changing the address | Return to your previous address, port and browser profile. Export settings and import them at the new site |
| Only saved history is visible | Restore connectivity and click the feed below the chart. Until the refresh succeeds, check the date of the saved copy |
| A new button is missing after an update or HowTo fails to open | Reload with **Ctrl + F5**. Check that the deployment includes `HowTo.md`, `HowTo.en.md` and every subdirectory of `public/` with the original file name case |
