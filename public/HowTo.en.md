# Quant Terminal

**User guide for the browser and server editions.** Start with an hourly chart of Sberbank shares, or load the [sample CSV](#your-own-data-and-signals) to try the terminal without a market data connection.

[Quick start](#quick-start) · [MOEX Passport](#moex-passport) · [Indicators](#indicators) · [Ehlers DSP](#ehlers-dsp) · [Custom indicators](#indicator-editor) · [Strategy tester](#strategy-tester) · [Backups](#saving-and-moving-your-data) · [Troubleshooting](#troubleshooting)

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

- `npm start` starts the preview and opens a browser. Use `npm run serve` to start just the static file server. The usual address is `http://127.0.0.1:4173/`.
- If Python is installed, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory public` and open `http://127.0.0.1:8080/`.
- `npm run preview:moex` starts a local test preview with a temporary proxy for public MOEX data. See [Data sources and proxies](#data-sources-and-proxies).

Use an HTTP or HTTPS address. Double-clicking `index.html` can cause the browser to block module loading. Press **Ctrl + C** in the command prompt to stop the local process.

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

Select a drawing with the cursor. Drag the object to move it or drag its control points to resize it. **Delete** or the trash button removes the selected object. The separate **×** button on the left removes all drawings for the current symbol after confirmation. Drawings are shared across workspaces.

For an alert on a crossing, select a trend line, ray or horizontal level and click the **bell** on the left toolbar. Review the condition in the form. After moving a drawing, recheck the saved alert condition.

## Indicators

1. Open **Indicators** and search by name or abbreviation. Click the star to add an indicator to **Favorites**.
2. Choose a row. **On price** puts the plot on the price chart. **Own pane** gives it a separate area and scale.
3. Click the gear in the legend. Choose the inputs and timeframe. Try length 14 for **RSI** or 21 for **EMA**. Under **Appearance**, expand a line to choose from 80 colours in the inline palette or enter a HEX code such as `#2962ff` or `#09c`. An outline marks the selected shade. Use the arrow keys to move between swatches and **Enter** or **Space** to select one. Choose **Thickness** from 1 to 4 pixels and a **Line style**. The sample updates immediately. Click **Apply** to save.
4. Move the crosshair between candles and compare the values in the legend. The eye hides a plot temporarily. **×** removes the indicator. Save a useful combination under **Chart templates**.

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

- **One symbol.** Type `MOEX:SBER` into **Add symbol** and press **Enter**. You can also use **Add to watchlist** from the chart.
- **Several symbols.** Click **Browse**, expand an exchange, choose the instruments and add them to the active list.
- **Order.** Click a column header to cycle through ascending, descending and manual order. Drag rows in manual mode. In **All lists**, you can collapse groups and move symbols between them.
- **Labels.** Right-click a row to assign a colour or select **Clear label**.
- **Columns.** Open **Columns** and enable price, change, percentage, volume or trend. For MOEX, consider adding board, lot, price step and currency when the exchange supplies them. The small trend chart uses recent samples from this session.
- **Opening a chart.** Click a row to open the symbol in the active tab. Use the row’s remove button to take it off the watchlist.

### Why the watchlist price can differ from the chart

The watchlist has its own refresh cycle. The browser edition requests updates roughly every five seconds. It skips a cycle if the previous request is still running. A MOEX quote can be reused for about ten seconds. If a request fails, a row may retain the last price, show a dash or use the latest daily candle.

Check the feed, last candle time and delay on the chart itself. **Updated** refers only to the active chart. If the list is large, try opening a single exchange group. **All lists** requests data even for collapsed groups.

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

The tester has its own trade export. To move a workspace, use a [settings backup](#saving-and-moving-your-data).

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

Passport connects to ISS **directly over HTTPS**. Both the custom and temporary proxies are disabled for MOEX in this mode. Enter your password only on the exchange site. The terminal saves the selected mode and the browser manages your session cookies. When the terminal runs on another site, including GitHub Pages, browser restrictions or CORS may prevent cookie transmission or access to the response.

Use a browser that trusts the ISS certificate. Stop signing in if you see an untrusted certificate warning. To return to public prices and your previous proxy configuration, clear the Passport checkbox and save.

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
| Fair Economy, Cointelegraph RSS | CORS can block calendar and news feeds |
| Nasdaq | HTTP/2 errors can occur. Check whether the provider itself is reachable |
| Binance and its alternate endpoints, Bybit, BloFin, Coinbase, Kraken, CoinGecko | Direct requests can work. Check regional restrictions, rate limits and the specific endpoint |
| Deriv | Uses a WebSocket. The server edition requires Node.js 22 or later for this feed |

### Your own proxy for selected providers

1. In the browser edition, open **Settings → Data sources and proxy**. Enter the URL of a trusted HTTPS proxy.
2. For `https://proxy.example/market`, the terminal appends `?url=` and the encoded target URL. To use a different parameter name, enter a template such as `https://proxy.example/market?target={url}`. Replace the sample domain with yours.
3. Select only the providers you want to route through it. Save any unfinished edits in the indicator editor, then apply the settings. The page reloads when the connection changes.
4. Open a chart and check the response. Clear the box for a provider to restore its direct connection.

The proxy must accept GET, return the original JSON or RSS and permit CORS for the terminal’s address. It carries public HTTPS requests to selected providers. WebSockets, webhooks and MOEX Passport connect directly. A proxy can see requests and alter data. Keep passwords and keys out of its URL.

**Local MOEX test.** Run `npm run preview:moex` in the browser edition folder to start a temporary proxy on `127.0.0.1`. It routes public MOEX data by default. If ISS certificate trust fails, it can retry without verification and display a ⚠ warning. Data could be tampered with in this mode. Use it only for tests. The local process is absent from GitHub Pages deployments.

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

**Server edition.** The server stores up to 80 files and 128 MiB under `data/candle-cache/`. This cache survives restarts.

To fetch history again, select **Settings → Clear history cache**, confirm and reopen the chart. Imported CSV files, indicators and settings are preserved. When offline, wait until the connection returns before clearing the cache.

## Saving and moving your data

The terminal automatically saves its working state. After a change, allow time for the write to finish before closing. A named workspace is useful for switching layouts. Make a separate backup to move your data to another computer.

### Browser edition

1. Open **Settings → Browser storage → Export settings** and save `quant-terminal-settings.json`.
2. Keep separate copies of the original CSV files, signals and custom indicator source code. Record which alerts and connections you will need to recreate.
3. Open the terminal at the new address or in the new profile. If it already contains settings, export those first. **Import replaces the current state and paper account.**
4. Click **Import settings**, select the saved JSON file and confirm replacement. To migrate from the server edition, you may use a trusted copy of `data/state.json`.
5. Check workspaces, tabs, drawings and lists. Reimport your data and scripts as needed. Set up the proxy, MOEX session and alerts again.

The export includes appearance, workspaces, lists, drawings, strategies and the paper account. Alerts, proxy URL, scripts, imported CSV files and candle cache are stored separately and excluded from the JSON backup.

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
