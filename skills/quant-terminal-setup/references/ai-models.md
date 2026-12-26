# AI connection setup

Use **AI → Settings → Model and provider**. Check the selected provider and connection mode before editing. The terminal web origin, model base URL and market proxy URL are three different settings.

## Local LLM

1. Confirm which machine runs the model and which server owns the intended port. The terminal does not start the model itself. A typical base is `http://127.0.0.1:8080/v1`. For another computer use its private LAN IP. The local relay accepts loopback and private IP addresses on the supported /v1 route.
2. Select Local LLM and the appropriate API. The base ends in /v1 for OpenAI-compatible servers. The terminal appends /models, /chat/completions or /messages for the selected protocol. Avoid duplicating /v1 or entering the final endpoint as the base.
3. Auto uses the built-in relay when available on a local terminal and the model path is /v1. Proxy requires that relay. Direct contacts the model from the browser. With GitHub Pages use Direct or Auto and configure the model server for the page's actual origin. Auto does not retry through a second route after failure.
4. Use Load models if supported. Select an advertised model ID, save settings and confirm the selection persisted. A model list alone does not establish that inference, images or tools work. If testing was requested, use a small non-sensitive prompt in a new temporary chat with tools off and no attached chart. Consider costs before making a paid request.

For direct cross-origin requests obtain `location.origin` from the actual terminal tab. Use exactly that value, without a path. Common values include `http://127.0.0.1:4175` and `https://alex-shur.github.io`. Avoid wildcard access. A successful command-line GET cannot confirm browser CORS. Check browser preflight and the real request. See the Local LLMs and CORS section of public/HowTo.en.md or public/HowTo.md for model-server-specific settings.

## Cloud provider or ChatGPT

- Select the exact provider profile. The API key flow and ChatGPT OAuth are separate. Check the provider table in HowTo for the server variable name. For Custom, QT_CUSTOM_BASE_URL must match the configured HTTPS base. Set variables in the launching environment and restart with the intended flags. Avoid echoing secrets or putting them into the web root.
- For ChatGPT OAuth open the local terminal on 127.0.0.1 and select ChatGPT (OAuth). Leave account selection and login to the user. Verify the signed-in state and model selection without reading the token store. Static hosting lacks the callback service. Never put tokens, callback codes or full request bodies into diagnostics.

## Browser WebGPU

Select Browser WebGPU for on-device inference. Use the same browser profile and origin as the terminal. Open gemma.html next to index.html and check the adapter and FP16 indicator before downloading any model. In a secure context the developer console can also check

```js
const adapter = await navigator.gpu?.requestAdapter();
console.log(Boolean(adapter), adapter?.features.has("shader-f16"));
```

Both should be true for the current browser assistant. Check available VRAM, context length, KV cache and disk cache separately. Chromium hardware acceleration alone does not prove adapter access. Consult the project's README for Linux Chrome flags and Firefox preferences if the user requests changes. Do not silently change browser flags, stop other model servers or download multi-gigabyte weights.
