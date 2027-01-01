/**
 * Adapted from llama.cpp b13494, ui/apps/chat/src/lib/services/sandbox.service.ts.
 * Copyright (c) 2023-2026 The ggml authors. MIT, ../../vendor/llama-cpp.LICENSE.
 */
import { check, integer, str } from "./registry.js";
import { barsOf } from "./analysis.js";
import { domainList } from "./search.js";
import { pageURL, sandboxPage } from "./web-fetch.js";

const maxCode = 16000;
const maxBars = 5000;
const maxTimeout = 30000;
const maxOutput = 8192;

export function ohlcv({ time, open, high, low, close, volume }) {
  return { time, open, high, low, close, volume };
}

export function sandboxInput({ code, timeout_ms = 10000, barCount = 0 }, pane, series) {
  check(
    typeof code === "string" && code.trim() && code.length <= maxCode,
    "Expected 1–16000 characters of JavaScript",
  );
  check(
    Number.isInteger(timeout_ms) && timeout_ms >= 100 && timeout_ms <= maxTimeout,
    "Expected timeout_ms between 100 and 30000",
  );
  check(
    Number.isInteger(barCount) && barCount >= 0 && barCount <= maxBars,
    "Expected barCount between 0 and 5000",
  );
  // Only pass OHLCV copies. Never forward provider metadata, pane state or API handles.
  if (series) {
    const barsByTf = Object.fromEntries(
      series.map(({ tf, candles }) => [tf, candles.slice(-barCount).map(ohlcv)]),
    );
    return { code, timeout_ms, bars: barsByTf[series[0].tf], barsByTf };
  }
  const bars = barCount ? barsOf(pane).slice(-barCount).map(ohlcv) : [];
  return { code, timeout_ms, bars };
}

export function trustedHosts(value) {
  const hosts = domainList(value);
  for (const host of hosts) check(pageURL("https://" + host + "/"), "Expected a public HTTPS domain");
  return hosts;
}

// The worker has no native network permissions. Only this port accepts URL
// strings. The parent owns the request budget, destination checks and consent.
function networkPort(network, signal) {
  const { port1, port2 } = new MessageChannel();
  let requests = 0;
  let queue = Promise.resolve();
  signal.addEventListener("abort", () => port1.close(), { once: true });
  port1.onmessage = ({ data }) => {
    if (++requests > 3) {
      port1.postMessage({ id: data?.id, error: "Limit of 3 requests per run" });
      return;
    }
    queue = queue.then(async () => {
      if (signal.aborted) return;
      const id = data?.id;
      try {
        const url = pageURL(data?.url);
        check(url, "Expected a public HTTPS URL without credentials");
        check(network.active(), "Sandbox network disabled");
        if (!network.hosts.includes(new URL(url).hostname))
          check(await network.ask(url, signal), "Network request denied");
        signal.throwIfAborted();
        check(network.active(), "Sandbox network disabled");
        const text = await sandboxPage(network.api, url, signal, network.client);
        if (!signal.aborted) port1.postMessage({ id, text });
      } catch (error) {
        if (!signal.aborted) port1.postMessage({ id, error: error.message });
      }
    });
  };
  return port2;
}

export function runJavascript(args, pane, signal, network, series) {
  signal?.throwIfAborted();
  const input = sandboxInput(args, pane, series);
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.hidden = true;
    frame.referrerPolicy = "no-referrer";
    frame.src = new URL("./sandbox-frame.html", import.meta.url).href;
    const channel = new MessageChannel();
    const lifetime = new AbortController();
    let timer,
      settled = false,
      started = false;
    function cleanup() {
      settled = true;
      lifetime.abort();
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      network?.revoked?.removeEventListener("abort", revoke);
      channel.port1.close();
      frame.remove();
    }
    function finish(content, isError = true) {
      if (settled) return;
      cleanup();
      resolve({ content, isError, barCount: input.bars.length });
    }
    function cancel() {
      if (settled) return;
      cleanup();
      reject(signal.reason);
    }
    const revoke = () => finish("Sandbox network settings changed");
    network?.revoked?.addEventListener("abort", revoke, { once: true });
    const timeout = () => finish("Execution timed out after " + input.timeout_ms + " ms");
    const unavailable = () =>
      finish("Sandbox unavailable. Check the local files and content security policy.");
    timer = setTimeout(unavailable, 10000);
    signal?.addEventListener("abort", cancel, { once: true });
    channel.port1.onmessage = ({ data }) => {
      if (!started && data === "ready") {
        started = true;
        clearTimeout(timer);
        timer = setTimeout(timeout, input.timeout_ms);
        const enabled = network && !pane?.replay && network.active();
        channel.port1.postMessage(input, enabled ? [networkPort(network, lifetime.signal)] : []);
      } else if (data?.timeout) timeout();
      else if (started && typeof data?.content === "string" && typeof data.isError === "boolean")
        finish(data.content.slice(0, maxOutput), data.isError);
      else unavailable();
    };
    frame.onerror = unavailable;
    frame.onload = () => {
      frame.onload = null;
      // An opaque origin requires '*'. Transfer a private port first.
      // No source or chart data goes into a window message.
      if (!settled) frame.contentWindow.postMessage("qt-js", "*", [channel.port2]);
    };
    document.body.append(frame);
  });
}

export function sandboxTool(add, sandboxNetwork, read, fields, candleLimit) {
  add(
    "run_javascript",
    "Execute JavaScript once in an isolated browser worker after user approval. No DOM, files, storage or terminal APIs. Network off by default. Only if enabled by the user, fetch(url) supports up to three public HTTPS GETs with .json() and .text(), subject to approval. No private data in URLs. Top-level await and return work. Use console.log for intermediate values. Output is text (8192 characters). With barCount > 0, bars contains recent candles for symbol and tf (defaults to active chart). Pass timeframes for multiple intervals. barsByTf['1h'] etc. contain OHLCV objects, oldest first, with time (UTC seconds), open, high, low, close, volume. bars uses tf or the first requested interval. Data is preloaded even when sandbox networking is off. Do not send secrets.",
    {
      ...fields,
      code: { ...str(maxCode), description: "Plain JavaScript statements. Use return for the result." },
      timeout_ms: {
        ...integer(100, maxTimeout),
        description: "Execution time limit in milliseconds, default 10000.",
      },
      barCount: {
        ...integer(0, maxBars),
        get maximum() {
          return Math.min(maxBars, candleLimit.maximum);
        },
        description: "Candles per interval. Default 0. Required with symbol, tf or timeframes. Replay only allows the active series.",
      },
    },
    ["code"],
    async (args, pane, signal) => {
      const { barCount, symbol, tf, timeframes } = args;
      check(barCount || !(symbol || tf || timeframes), "Set barCount for candle data");
      const data = barCount ? await read(pane, args, barCount, signal) : null;
      return runJavascript(args, pane, signal, sandboxNetwork?.(pane), data?.series);
    },
    {
      privateData: true,
      bondVariant: {
        fields: ["code", "timeout_ms"],
        description: "Calculate with JavaScript using numbers from bond tools. Include inputs in code and return the result. Requires permission. No chart, network, storage or terminal APIs.",
      },
    },
  );
}
