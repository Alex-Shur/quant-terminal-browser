// Shared by the browser and the Node.js bridge. URL parsing canonicalizes IP literals.
// Only localhost is allowed as a name. LAN targets never require a DNS lookup.
export const localBase = "http://127.0.0.1:8080/v1";

// These are also the only built-in HTTPS destinations accepted by the Node relay.
export const providers = Object.freeze({
  local: { name: "Local LLM", base: localBase },
  openrouter: { name: "OpenRouter", base: "https://openrouter.ai/api/v1" },
  openai: { name: "OpenAI", base: "https://api.openai.com/v1" },
  deepseek: { name: "DeepSeek", base: "https://api.deepseek.com" },
  anthropic: { name: "Anthropic", base: "https://api.anthropic.com/v1" },
  gemini: { name: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai" },
  groq: { name: "Groq", base: "https://api.groq.com/openai/v1" },
  mistral: { name: "Mistral", base: "https://api.mistral.ai/v1" },
  custom: { name: "Custom", base: "" },
});

// OAuth is never an API-key destination in the generic cloud relay.
export const modelProviders = Object.freeze({
  ...providers, chatgpt: { name: "ChatGPT (OAuth)", base: providers.openai.base },
});

export function providerProtocol(provider, protocol) {
  if (provider === "local" || provider === "custom") return protocol || "openai";
  return provider === "anthropic" ? "anthropic" : "openai";
}

export function loopbackHost(host) {
  return host === "localhost" || host === "[::1]" || /^127(?:\.\d+){3}$/.test(host);
}

export function modelBase(raw, provider = "local") {
  if (!Object.hasOwn(modelProviders, provider)) throw new Error("Unknown model provider");
  if (provider !== "local" && provider !== "custom") {
    const base = modelProviders[provider].base;
    if (raw && raw.replace(/\/+$/, "") !== base) throw new Error("Unexpected provider URL");
    return base;
  }
  const url = new URL(raw);
  if (provider === "custom") {
    if (url.protocol !== "https:" || !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(url.hostname) ||
        url.username || url.password || url.port === "0" || /[?#]/.test(url.href) ||
        !/^\/[A-Za-z0-9._~\/-]*$/.test(url.pathname))
      throw new Error("Use an HTTPS API base URL without credentials, query or fragment");
    return url.origin + url.pathname.replace(/\/+$/, "").replace(/\/(messages|chat\/completions|models)$/, "");
  }
  const lan =
    /^(?:10(?:\.\d+){3}|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[f[cd][0-9a-f]{2}:[0-9a-f:]+\])$/;
  if (
    (!loopbackHost(url.hostname) && !lan.test(url.hostname)) ||
    !["http:", "https:"].includes(url.protocol) ||
    url.port === "0" ||
    url.username ||
    url.password ||
    url.href.includes("?") ||
    url.href.includes("#")
  )
    throw new Error(
      "Use HTTP(S) with localhost or a private LAN IP, without credentials, query or fragment",
    );
  const path = url.pathname.replace(/\/+$/, "").replace(/\/(messages|chat\/completions|models)$/, "");
  return url.origin + (path || "/v1");
}
