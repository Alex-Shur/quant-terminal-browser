import { runtimeEditor, runtimeOptions } from "./runtime-settings.js";
import { samplingOverrides } from "./sampling.js";
import { enableFileLinks, forgetLinks, resolveLinks, showLinks, rememberLinks } from "./file-links.js";
import { cacheLocalFiles, localFiles, removeLocalFiles } from "./local-cache.js";
import { renderStats } from "./api-stats.js";
import { askConfirmation } from "../components/confirmation.js";
import { generationStats } from "./generation.js";
import { probeGPU, savedGGUF, wModule } from "../../gemma/models.js";
import {
  budgetPresets, reasoningBudget, maxBrowserOutput, browserKVCache, browserModels, browserOutputLimit, browserProfile, browserProfiles,
  browserWeights, estimatedVramMiB, kvCacheMiB, miniGPUProblem,
} from "./minicpm-model.js";
import { tr } from "./web-client.js";

function gpuHint(problem) {
  switch (problem) {
    case "insecure":
      return tr("Open the terminal over HTTPS or on localhost.", "Откройте терминал через HTTPS или на localhost.");
    case "unavailable":
      return tr("WebGPU is unavailable. In Firefox, check dom.webgpu.enabled in about:config.",
        "WebGPU недоступен. В Firefox проверьте dom.webgpu.enabled в about:config.");
    case "request":
      return tr("The WebGPU adapter request failed. Check hardware acceleration and restart the browser.",
        "Ошибка запроса адаптера WebGPU. Проверьте аппаратное ускорение и перезапустите браузер.");
    case "adapter":
      return tr("No WebGPU adapter found. Check hardware acceleration and the GPU driver.",
        "Адаптер WebGPU не найден. Проверьте аппаратное ускорение и драйвер видеокарты.");
    case "software":
      return tr("The browser selected a software adapter. WebGPU needs a hardware adapter.",
        "Браузер выбрал программный адаптер. Для работы нужна аппаратная видеокарта.");
    case "fp16":
      return tr("The adapter does not expose shader-f16. These models require FP16.",
        "Адаптер не предоставляет shader-f16. Для этих моделей требуется FP16.");
  }
}

export const miniHints = (tr) => ({
  miniModel: tr("★ is a preliminary rating out of 5 for terminal use. The same eight prompts tested tools, calculations, follow-ups, Russian, speed, KV cache and reliability.",
    "★ — предварительная оценка для терминала по шкале до 5. Восемь одинаковых запросов проверяют инструменты, расчёты, продолжения диалога, русский язык, скорость, KV-кеш и устойчивость."),
  miniSource: tr("Download once per site or select a local model.", "Скачайте модель в кеш сайта или выберите локальный файл."),
  aiMiniFile: tr("The browser can remember a read-only link without copying the file.", "Браузер может запомнить ссылку для чтения без копирования файла."),
  miniCacheLocal: tr("Store a separate copy of the selected files on disk for reuse after reload. Turning this off keeps the copy.",
    "Сохранить отдельную копию выбранных файлов на диске для повторной загрузки. Отключение не удаляет копию."),
  miniStreamSeconds: tr("Update reasoning and text in batches. Off waits for the full response.",
    "Обновлять рассуждения и текст порциями. При отключении дождитесь полного ответа."),
  miniEffort: tr("Qwen4 uses High by default. Choose Low for speed, XHigh for complex tasks or Off to disable thinking. Inkling defaults to High and Neutrino 2 to Medium.",
    "Qwen4 по умолчанию использует High. Low ускоряет ответы, XHigh подходит для сложных задач, Off отключает рассуждения. Для Inkling по умолчанию High, для Neutrino 2 — Medium."),
  aiMiniBudgetChoice: tr("Auto leaves reasoning unrestricted within Max output. A fixed budget reserves room for the answer when supported by the model.",
    "Auto не ограничивает рассуждения отдельно от общего лимита. Заданный бюджет оставляет место для ответа, если модель поддерживает ограничение."),
  aiMiniBudgetCustom: tr("Enter a token count from 1 to 65535.", "Введите число токенов от 1 до 65535."),
  miniPreserve: tr("Requires Thinking and model template support. Full also reuses reasoning from earlier replies in this open chat, using more context.",
    "Нужны включённые рассуждения и поддержка шаблоном модели. Полный режим также передаёт рассуждения прошлых ответов открытого чата и расходует больше контекста."),
  miniThinking: tr("Reasoning uses part of the output limit. Turn it off for faster answers. Saved per model.",
    "Рассуждения расходуют часть лимита вывода. Отключите для более быстрых ответов. Выбор сохраняется для каждой модели."),
  miniVision: tr("Loads mmproj for chart screenshots and Python plots. Turn off to load only the text model.",
    "Для снимков графиков и рисунков Python нужен mmproj. Отключите изображения, чтобы загрузить только текстовую модель."),
  miniProjector: tr("Only the selected vision projector is downloaded. Q8 uses less space. Switching reuses the cached text model.",
    "Скачивается только выбранный модуль изображений. Q8 занимает меньше места. При смене модуля модель берётся из кеша."),
  aiMiniProjector: tr("Qwen4 UD uses mmproj-BF16.gguf. Qwen4 GSQ-RCO uses mmproj-Qwen4-35B-A3B-BF16.gguf. Inkling uses mmproj-Inkling-2-Mini-BF16.gguf. Gemma uses mmproj-F16.gguf. Neutrino accepts mmproj-Q8_0.gguf or mmproj-BF16.gguf.", "Для Qwen4 UD — mmproj-BF16.gguf, для Qwen4 GSQ-RCO — mmproj-Qwen4-35B-A3B-BF16.gguf, для Inkling — mmproj-Inkling-2-Mini-BF16.gguf, для Gemma — mmproj-F16.gguf, для Neutrino — mmproj-Q8_0.gguf или mmproj-BF16.gguf."),
  miniContextK: tr("A smaller context uses less GPU memory.", "Меньший контекст экономит видеопамять."),
  miniKVCache: tr(
    "Auto uses the recommended format for this model. Lower precision saves memory but can affect accuracy. The VRAM estimate already includes the KV cache. Changing the format reloads the model on save.",
    "Auto выбирает рекомендуемый формат для этой модели. Снижение точности экономит память и может влиять на ответы. KV-кеш уже включён в оценку VRAM. При смене формата модель перезагрузится после сохранения.",
  ),
  miniMaxTokens: tr("Includes reasoning. Auto uses 32,768 tokens for Qwen4 or with Thinking and 16,384 otherwise, less for small contexts. Clear the field to restore auto.",
    "Включает рассуждения. Автоматически — 32 768 для Qwen4 или с Thinking, в остальных случаях 16 384, меньше для короткого контекста. Очистите поле для возврата к автоматическому лимиту."),
});

export function miniFields(tr) {
  return `<div id="aiMini" hidden>
    <label>${tr("Model", "Модель")}<select class="in" name="miniModel">
      ${Object.entries(browserModels).sort(([, a], [, b]) => b.rating - a.rating).map(([id, model]) =>
        `<option value="${id}">★ ${model.rating.toFixed(1)} ${model.label} - ${fileSize(model.size + (model.ple?.size ?? 0), tr)}</option>`).join("")}
    </select></label>
    <p id="aiMiniReview" aria-live="polite">
      <strong id="aiMiniRating"></strong>
      <span id="aiMiniDescription"></span>
    </p>
    <p class="ai-label"><span><a id="aiMiniDownload" target="_blank" rel="noopener noreferrer">${tr("Download model from Hugging Face", "Скачать модель с Hugging Face")}</a> · <span id="aiMiniSize"></span></span></p>
    <p id="aiMiniPleInfo" hidden><a id="aiMiniPleDownload" target="_blank" rel="noopener noreferrer"></a></p>
    <label>${tr("Model source", "Источник модели")}<select class="in" name="miniSource">
      <option value="hf">Hugging Face</option>
      <option value="file">${tr("Local file", "Локальный файл")}</option>
    </select></label>
    <label>${tr("File on this device", "Файл на устройстве")}<input type="file" id="aiMiniFile" accept=".gguf"></label>
    <label>GGUF 2/2 (PLE)<input type="file" id="aiMiniPle" accept=".gguf"></label>
    <label>Vision<input type="checkbox" name="miniVision" value="true"></label>
    <label>${tr("Vision projector", "Модуль изображений")}<select class="in" name="miniProjector">
      <option value="Q8_0">Q8_0</option>
      <option value="BF16">BF16</option>
    </select></label>
    <p id="aiMiniProjectorInfo" hidden><a id="aiMiniProjectorDownload" target="_blank" rel="noopener noreferrer">${tr("Download mmproj-F16.gguf", "Скачать mmproj-F16.gguf")}</a> · <span id="aiMiniProjectorSize"></span>
      <a id="aiMiniAlternate" target="_blank" rel="noopener noreferrer" hidden></a></p>
    <label>${tr("Image projector (mmproj)", "Файл для изображений (mmproj)")}<input type="file" id="aiMiniProjector" accept=".gguf"></label>
    <p id="aiMiniMode"></p>
    <div id="aiMiniGPU" role="status"></div>
    <p id="aiMiniInfo" aria-live="polite" title="${tr(
      "Estimated GPU memory for weights, KV cache, working buffers and the selected image projector. Actual usage varies by device and browser.",
      "Оценка видеопамяти для весов, KV-кеша, рабочих буферов и выбранного модуля изображений. Расход зависит от устройства и браузера.",
    )}"></p>
    <button type="button" class="btn small" id="aiMiniUnload" hidden>${tr("Unload", "Выгрузить")}</button>
    <details class="gpu-section" id="aiMiniMemory">
      <summary>${tr("Memory and context", "Память и контекст")} <small id="aiMiniMemorySummary"></small></summary>
      <input type="hidden" name="miniOutputOverride" value="0">
      <div class="ai-limits">
        <label>${tr("Context (k)", "Контекст (k)")}<select class="in" name="miniContextK">
          <option>8</option><option>16</option><option>32</option><option>64</option><option>128</option>
        </select></label>
        <label>${tr("Max output", "Макс. вывод")}<input class="in" type="number" name="miniMaxTokens" min="64" max="${maxBrowserOutput}" required></label>
      </div>
      <label>${tr("KV cache quantization", "Квантизация KV-кеша")}<select class="in" name="miniKVCache">
        <option value="auto">Auto</option>
        <option value="f16">FP16 — ${tr("Highest precision", "Максимальная точность")}</option>
        <option value="q8_0">Q8_0 — ${tr("Save memory", "Экономия памяти")}</option>
        <option value="q4_0">Q4_0 — ${tr("Lowest memory use", "Минимум памяти")}</option>
      </select></label>
      <p id="aiMiniKVSize" aria-live="polite"></p>
    </details>
    <details class="gpu-section" id="aiMiniReasoning">
      <summary>${tr("Reasoning", "Рассуждения")} <small id="aiMiniReasoningSummary"></small></summary>
      <label>${tr("Reasoning level", "Уровень рассуждений")}<select class="in" name="miniEffort"></select></label>
      <label>${tr("Thinking", "Рассуждения (Thinking)")}<select class="in" name="miniThinking">
        <option value="true">${tr("On", "Вкл.")}</option>
        <option value="false">${tr("Off", "Выкл.")}</option>
      </select></label>
      <label>${tr("Reuse reasoning", "Повторное использование рассуждений")}<select class="in" name="miniPreserve">
        <option value="off">${tr("Off", "Выкл.")}</option>
        <option value="tools">${tr("Tool calls · current request", "Вызовы инструментов · текущий запрос")}</option>
        <option value="full">${tr("Full · current chat in memory", "Полностью · открытый чат в памяти")}</option>
      </select></label>
      <input type="hidden" name="miniBudget" value="0">
      <label>${tr("Reasoning budget", "Бюджет рассуждений")}<select class="in" id="aiMiniBudgetChoice">
        <option value="0">Auto</option>
        ${budgetPresets.map(n => `<option value="${n}">${n / 1024}K</option>`).join("")}
        <option value="custom">${tr("Custom", "Своё значение")}</option>
      </select></label>
      <label>${tr("Reasoning tokens", "Токены рассуждений")}<input class="in" type="number" id="aiMiniBudgetCustom" min="1" max="65535" required></label>
      <p id="aiMiniBudgetInfo"></p>
    </details>
  </div>
    <details id="aiSampling" class="sampling" hidden></details>
    <details class="gpu-section" id="aiMiniAdvanced" hidden>
      <summary>${tr("Advanced settings", "Дополнительные настройки")} <small id="aiMiniAdvancedSummary"></small></summary>
      <div id="aiMiniRuntime" class="gpu-runtime"></div>
      <label>${tr("WebGPU streaming", "Потоковый ответ WebGPU")}<select class="in" name="miniStreamSeconds">
        <option value="1">${tr("Every second", "Каждую секунду")}</option>
        <option value="3">${tr("Every 3 seconds", "Каждые 3 секунды")}</option>
        <option value="5">${tr("Every 5 seconds", "Каждые 5 секунд")}</option>
        <option value="0">${tr("Off", "Выкл.")}</option>
      </select></label>
      <label>${tr("Save model in browser cache", "Сохранить модель в кеше браузера")}<select class="in" name="miniCacheLocal">
        <option value="false">${tr("Off", "Выкл.")}</option>
        <option value="true">${tr("On", "Вкл.")}</option>
      </select></label>
      <p id="aiMiniLinks" hidden></p>
      <button type="button" class="btn small" id="aiMiniForget" hidden>${tr("Forget file links", "Забыть ссылки на файлы")}</button>
      <p id="aiMiniCacheStatus" hidden></p>
      <button type="button" class="btn small" id="aiMiniDelete" hidden>${tr("Delete cached model", "Удалить модель из кеша")}</button>
    </details>
`;
}

function fileSize(bytes, translate = tr) {
  const size = (bytes / 1e9).toFixed(2);
  return translate(size + " GB", size.replace(".", ",") + " ГБ");
}

const fileName = entry => entry.url.split("/").pop();
const kvLabel = format => format === "f16" ? "FP16" : format.toUpperCase();
function projectorNames(entry) {
  return fileName(entry.projector) + (entry.alternateProjector
    ? tr(" or ", " или ") + fileName(entry.alternateProjector) : "");
}

async function validFile(file, entry) {
  if (!file || file.size !== entry?.size) return false;
  const magic = entry.extension === ".tarkh" ? "TARKH001" : "GGUF";
  return await file.slice(0, magic.length).text() === magic;
}

export function attachMini(q, controls, saved, toast) {
  const drafts = browserProfiles(saved);
  const picker = controls.miniModel;
  let model = picker.value;
  const weights = () => browserModels[model];
  const kvFormat = (choice = controls.miniKVCache.value) => browserKVCache(model, choice, +controls.miniContextK.value, runtime.read());
  const runtime = runtimeEditor(q("MiniRuntime"), tr, refresh, controls.miniContextK);
  const loadKey = () => JSON.stringify(runtimeOptions(runtime.read(), weights(), kvFormat(), +controls.miniContextK.value));
  const file = q("MiniFile"), status = q("MiniStatus"), save = q("Save");
  const selected = () => controls.provider.value === "browser";
  const local = () => controls.miniSource.value === "file";
  const keepLocal = () => local() && controls.miniCacheLocal.value === "true";
  const source = () => local() ? file.files[0] : null;
  const ple = q("MiniPle");
  const pleFile = () => local() && weights().ple ? ple.files[0] : null;
  const projector = q("MiniProjector");
  const vision = () => !!weights().projector && controls.miniVision.checked;
  const variant = () => !local() && vision() && weights().alternateProjector ? controls.miniProjector.value : null;
  const entriesForSelection = () => browserWeights(model, vision(), variant());
  const imageFile = () => local() && vision() ? projector.files[0] : null;
  enableFileLinks(file, ple, projector);
  q("MiniForget").onclick = async () => {
    try {
      await forgetLinks(model);
      cacheInfo();
    } catch (e) { statusText(e.message); }
  };
  const serverFields = ["contextK", "maxTokens", "reasoning", "streaming"];
  const serialRetries = new Set();
  let worker, pending, loaded, loading, cache, sequence = 0, lookup = 0;
  const matches = () => loaded && loaded.loadKey === loadKey() && loaded.model === model && loaded.file === source() && loaded.ple === pleFile() &&
    loaded.keepLocal === keepLocal() && loaded.kvCache === kvFormat() &&
    loaded.vision === vision() && loaded.variant === variant() && loaded.projector === imageFile() && loaded.context === +controls.miniContextK.value;
  const needLoad = () => tr("Load the WebGPU model in settings.", "Загрузите модель WebGPU в настройках.");

  let gpu, probing;
  function gpuMessage() {
    const hint = gpuHint(miniGPUProblem(gpu));
    return gpu.worker ? tr("Model worker · ", "Поток модели · ") + hint : hint;
  }
  function showGPU() {
    const node = q("MiniGPU");
    const problem = gpu && miniGPUProblem(gpu);
    node.classList.toggle("ai-risk", !!problem);
    node.classList.toggle("up", !!gpu && !problem);
    node.textContent = !gpu ? tr("Checking WebGPU and FP16…", "Проверка WebGPU и FP16…") :
      "WebGPU: " + !gpu.issue + " · FP16: " + (gpu.f16 ?? "—") +
      " · JSPI: " + !!globalThis.WebAssembly?.Suspending +
      " · " + tr("Isolation", "Изоляция") + ": " + !!globalThis.crossOriginIsolated;
    if (problem) node.append(document.createElement("br"), gpuMessage());
  }

  async function checkGPU() {
    gpu = null;
    showGPU();
    const task = probing = probeGPU();
    const result = await task;
    if (probing === task) {
      probing = null;
      gpu = result;
      showGPU();
    }
    return result;
  }

  const progressBar = document.createElement("progress");
  progressBar.id = "aiMiniProgress";
  progressBar.max = 100;
  const percentLabel = document.createElement("span");
  let loadingLabel;
  function statusText(en, ru = en, percent = null) {
    loadingLabel = loading ? [en, ru, percent] : null;
    const label = tr(en, ru);
    status.hidden = !label;
    if (percent === null) {
      status.textContent = label;
      return;
    }
    progressBar.setAttribute("aria-label", label);
    progressBar.value = percent;
    if (percentLabel.textContent !== percent + "%") percentLabel.textContent = percent + "%";
    if (!status.contains(progressBar)) status.replaceChildren(progressBar, percentLabel);
  }

  async function cacheInfo() {
    const id = ++lookup, entries = entriesForSelection();
    const info = q("MiniCacheStatus");
    q("MiniDelete").hidden = true;
    info.hidden = true;
    q("MiniLinks").hidden = q("MiniForget").hidden = true;
    if (!selected()) return;
    try {
      if (local()) {
        await showLinks(model, q("MiniLinks"), q("MiniForget"), tr, () => lookup === id);
        if (lookup !== id) return;
        const files = await localFiles(model, weights(), true);
        if (lookup !== id || !Object.keys(files).length) return;
        const complete = files.file && (!weights().ple || files.ple) && (!vision() || files.projector);
        info.textContent = !keepLocal() ? tr("Cached copy disabled", "Копия в кеше отключена")
          : complete ? tr("Cached · no need to reselect files", "В кеше · выбирать файлы заново не нужно")
          : tr("Select missing files", "Выберите недостающие файлы");
        info.hidden = false;
        q("MiniDelete").hidden = loaded?.model === model && loaded.keepLocal;
        return;
      }
      cache ??= new (await wModule()).CacheManager();
      let cached = 0, partial = false;
      for (const entry of entries) {
        if (await savedGGUF(cache, entry)) cached++;
        else partial ||= (await cache.getSize(await cache.getNameFromURL(entry.url))) > 0;
      }
      if (lookup !== id) return;
      info.textContent = partial ? tr("Incomplete model in site storage. Load again or delete it.",
        "Модель в кеше загружена не полностью. Повторите загрузку или удалите её.") :
        cached === entries.length ? tr("Model cached on this site", "Модель в кеше сайта") : "";
      info.hidden = !info.textContent;
      q("MiniDelete").hidden = (!cached && !partial) || (loaded?.model === model && !loaded.file);
    } catch (error) {
      if (lookup !== id) return;
      info.textContent = error.message;
      info.hidden = false;
    }
  }

  function refresh() {
    const on = selected();
    q("Temperature").hidden = q("Remote").hidden = on;
    q("Mini").hidden = q("MiniAdvanced").hidden = !on;
    const entry = weights();
    q("MiniRating").textContent = "★ " + entry.rating.toFixed(1) + " / 5 · " + tr(...entry.category);
    q("MiniDescription").textContent = tr(...entry.description);
    const link = q("MiniDownload");
    link.href = entry.url + "?download=true";
    const downloadHint = tr(
      "With Hugging Face selected, click “Load and save”. The browser caches the model and reuses it. If disk space runs low, it may clear the cache and download the model again next time.\n\nTo open a manual download, choose Model source → Local file → File on this device.",
      "Скачивать файл вручную необязательно. Выберите «Hugging Face» и нажмите «Загрузить и сохранить». Браузер сохранит модель в кеше и будет брать её оттуда. Если на диске мало места, браузер может очистить кеш. Тогда модель скачается заново.\n\nДля скачанного файла выберите «Источник модели» → «Локальный файл» → «Файл на устройстве».",
    );
    link.title = q("MiniSize").title = downloadHint + "\n\n" + fileName(entry);
    q("MiniDownload-description").textContent = link.title;
    file.accept = entry.extension ?? ".gguf";
    q("MiniSize").textContent = fileSize(entry.size);
    runtime.contexts(entry);
    controls.miniKVCache.options[0].textContent = "Auto (" + kvLabel(kvFormat("auto")) + ") — " +
      tr("Recommended", "Рекомендуется");
    const contextK = +controls.miniContextK.value;
    const selectedProjector = vision() ? entriesForSelection().at(-1) : null;
    q("MiniPleInfo").hidden = !entry.ple;
    if (entry.ple) {
      const link = q("MiniPleDownload");
      link.href = entry.ple.url + "?download=true";
      link.textContent = tr("Required", "Обязательно") + " · GGUF 2/2 (PLE) · " + fileSize(entry.ple.size);
    }
    const localBF16 = entry.alternateProjector && imageFile()?.size === entry.alternateProjector.size;
    const vram = estimatedVramMiB(model, contextK, kvFormat(), localBF16 ? entry.alternateProjector : selectedProjector, runtime.read());
    const gib = (vram / 1024).toLocaleString(tr("en-US", "ru-RU"), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    q("MiniInfo").textContent = tr("VRAM required ≈ ", "Требуется VRAM ≈ ") + gib + tr(" GiB", " ГиБ") +
      (entry.ple && vram > runtime.read().vram * 1024 ? tr(" · exceeds profile", " · превышает профиль") : "");
    const mib = kvCacheMiB(model, contextK, kvFormat(), runtime.read())
      .toLocaleString(tr("en-US", "ru-RU"), { maximumFractionDigits: 2 });
    q("MiniKVSize").textContent = tr("KV cache at ", "KV-кеш при ") + contextK + "k ≈ " + mib + tr(" MiB", " МиБ");
    controls.miniProjector.closest(".ai-field").hidden = !variant();
    q("MiniProjectorInfo").hidden = !vision();
    if (vision()) {
      if (variant()) {
        for (const option of controls.miniProjector.options) {
          const item = option.value === "BF16" ? entry.alternateProjector : entry.projector;
          option.textContent = option.value + " · " + fileSize(item.size);
        }
      }
      q("MiniProjectorDownload").textContent = tr("Download ", "Скачать ") + fileName(selectedProjector);
      const alt = q("MiniAlternate");
      alt.hidden = !local() || !entry.alternateProjector;
      if (entry.alternateProjector) {
        alt.href = entry.alternateProjector.url + "?download=true";
        alt.textContent = fileName(entry.alternateProjector) + " · " + fileSize(entry.alternateProjector.size);
      }
      q("MiniProjectorDownload").href = selectedProjector.url + "?download=true";
      q("MiniProjectorSize").textContent = fileSize(selectedProjector.size);
    }
    q("MiniMode").textContent = (vision()
      ? tr("Text, images and tools", "Текст, изображения и инструменты")
      : tr("Text and tools", "Текст и инструменты")) + " · " +
      (controls.miniThinking.value === "true"
        ? (entry.efforts ? controls.miniEffort.value + " · " : "") + tr("Thinking counts toward the output limit", "Рассуждения входят в лимит вывода")
        : tr("Thinking off", "Thinking выключен"));
    if (!on) gpu = probing = null;
    else if (!q("Config").hidden) {
      if (!gpu && !probing) checkGPU();
      else showGPU();
    }
    for (const name of serverFields) {
      if (!controls.namedItem(name)) continue;
      controls[name].closest(".ai-field").hidden = on;
      controls[name].disabled = on;
    }
    for (const input of q("Remote").querySelectorAll("input,select")) input.disabled = on;
    for (const group of [q("Mini"), q("MiniAdvanced")])
      for (const input of group.querySelectorAll("input,select")) input.disabled = !on;
    runtime.refresh(entry, kvFormat(), on);
    controls.miniCacheLocal.closest(".ai-field").hidden = !local();
    updateBudget();
    file.closest(".ai-field").hidden = !local();
    file.disabled = !on || !local();
    ple.closest(".ai-field").hidden = !local() || !entry.ple;
    ple.disabled = !on || !local() || !entry.ple;
    controls.miniVision.closest(".ai-field").hidden = !entry.projector;
    controls.miniVision.disabled = !on || !entry.projector;
    projector.closest(".ai-field").hidden = !local() || !vision();
    projector.disabled = !on || !local() || !vision();
    q("MiniUnload").hidden = !loaded;
    save.textContent = loading ? tr("Cancel loading", "Отменить загрузку") :
      on && !matches() ? tr("Load and save", "Загрузить и сохранить") : tr("Save and return", "Сохранить и вернуться");
    if (loadingLabel && loading) statusText(...loadingLabel);
    else statusText(on && loaded ? tr("Loaded · ", "Загружена · ") + browserModels[loaded.model].label + " · " + loaded.backend +
      " · " + loaded.context + "k · KV " + kvLabel(loaded.kvCache) : "");
    cacheInfo();
  }

  let lastStats;
  function showStats(stats) {
    lastStats = stats;
    renderStats(q("GpuStats"), stats);
  }
  function unload(error = new Error(needLoad())) {
    lastStats = null;
    q("GpuStats").hidden = true;
    if (worker) {
      worker.onmessage = worker.onerror = null;
      worker.terminate();
    }
    worker = loaded = null;
    pending?.reject(error);
    pending = null;
  }

  function call(message, signal, onDelta) {
    signal.throwIfAborted();
    if (!worker || pending) throw Error(needLoad());
    const id = ++sequence;
    const abort = () => {
      worker?.postMessage({ id, type: "abort" });
      pending?.reject(signal.reason);
    };
    return new Promise((resolve, reject) => {
      pending = { id, resolve, reject, onDelta };
      signal.addEventListener("abort", abort, { once: true });
      worker.postMessage({ ...message, id });
    }).finally(() => {
      signal.removeEventListener("abort", abort);
      if (pending?.id === id) pending = null;
    });
  }

  function receive({ data }) {
    if (!pending || pending.id !== data.id) return;
    if (data.event === "delta") {
      try {
        pending.onDelta(data.data);
      } catch (error) {
        worker.postMessage({ type: "abort", id: data.id });
        pending.reject(error);
      }
    } else if (data.event === "progress") {
      const { loaded, total } = data.data;
      if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(loaded)) return;
      if (loaded >= total) statusText("Loading weights into GPU memory…", "Подготовка модели в видеопамяти…");
      else statusText("Model download", "Загрузка модели", Math.max(0, Math.floor(100 * loaded / total)));
    } else if (data.event === "stage") {
      if (data.data.projector) statusText("Downloading vision projector…", data.data.text);
      else statusText(data.data.text.includes("Hugging") ? "Connecting to Hugging Face…" : "Starting wllama…", data.data.text);
    } else if (data.gpuFailure) {
      gpu = { ...data.gpuFailure, worker: true };
      showGPU();
      pending.reject(new Error(gpuMessage()));
    } else if (data.error) pending.reject(Object.assign(new Error(data.error), { name: data.errorName || "Error" }));
    else pending.resolve(data.result);
  }

  async function load() {
    if (matches()) return;
    const context = +controls.miniContextK.value;
    const kvCache = kvFormat();
    const controller = loading = new AbortController();
    const { signal } = controller;
    const buttons = ["Setup", "Tools", "New"].map(q);
    const disabled = buttons.map(button => button.disabled);
    buttons.forEach(button => button.disabled = true);
    q("Sections").inert = true;
    save.textContent = tr("Cancel loading", "Отменить загрузку");
    statusText("Checking WebGPU and FP16…", "Проверка WebGPU и FP16…");
    try {
      const cached = keepLocal() ? await localFiles(model, weights(), vision()) : {};
      const files = { file: source() || cached.file, projector: imageFile() || cached.projector, ple: pleFile() || cached.ple };
      if (local()) await resolveLinks(model, weights(), vision(), files, true);
      signal.throwIfAborted();
      const { file: input, projector: extra, ple: table } = files;
      if (local() && !(await validFile(input, weights())))
        throw Error(tr("Choose ", "Выберите ") + fileName(weights()) + " (" + fileSize(weights().size) + ")");
      if (local() && weights().ple && !(await validFile(table, weights().ple)))
        throw Error(tr("Choose ", "Выберите ") + fileName(weights().ple));
      if (local() && vision() && !(await validFile(extra, weights().projector)) && !(await validFile(extra, weights().alternateProjector))) {
        projector.focus();
        throw Error(tr("Choose ", "Выберите ") + projectorNames(weights()));
      }
      const problem = miniGPUProblem(await checkGPU());
      signal.throwIfAborted();
      if (problem) throw Error(gpuHint(problem));
      if (local()) await rememberLinks(model, files);
      signal.throwIfAborted();
      if (keepLocal()) {
        try {
          await cacheLocalFiles(model, { file: input, projector: extra, ple: table },
            percent => statusText("Saving to cache", "Сохранение в кеш", percent), signal);
        } catch (e) {
          if (signal.aborted) throw e;
          throw Error(tr("Could not save local copy. Check free space or disable caching.",
            "Не удалось сохранить копию. Проверьте свободное место или отключите кеширование.") + " " + e.message);
        }
        signal.throwIfAborted();
      }
      unload();
      worker = new Worker(new URL("./minicpm-worker.js", import.meta.url), { type: "module" });
      worker.onmessage = receive;
      worker.onerror = (event) => {
        if (event.target === worker) unload(Error(event.message || "WebGPU worker failed"));
      };
      try {
        const backend = await call({ type: "load", model, kvCache, miniRuntime: runtime.read(), file: input, ple: table, vision: vision(), connections: serialRetries.has(model) ? 1 : 2,
          projector: extra, variant: variant(), context: context * 1024 }, signal);
        signal.throwIfAborted();
        if (!input) serialRetries.delete(model);
        loaded = { model, loadKey: loadKey(), kvCache, keepLocal: keepLocal(), file: source(), ple: pleFile(), vision: vision(), projector: imageFile(), variant: variant(), context, backend };
      } catch (error) {
        unload();
        throw error;
      }
    } catch (error) {
      signal.throwIfAborted();
      toast(tr("Could not load model", "Не удалось загрузить модель") + " · " + weights().label, "gpu-error", 3000);
      // A worker can abort independently of the user's Cancel button.
      if (/^abort(ed)?[.!]?$/i.test(error.message?.trim()) || error.name === "AbortError")
        throw Error(tr("WebGPU interrupted model loading. Try a smaller context or reload the page.",
          "Загрузка модели WebGPU прервалась. Попробуйте уменьшить контекст или перезагрузить страницу."));
      throw error;
    } finally {
      loading = null;
      q("Sections").inert = false;
      buttons.forEach((button, i) => button.disabled = disabled[i]);
      refresh();
    }
    toast(tr("Model loaded", "Модель загружена") + " · " + weights().label, "gpu-success", 2000);
  }

  q("MiniUnload").onclick = () => { unload(); refresh(); };
  q("MiniDelete").onclick = async () => {
    const entries = entriesForSelection(), id = model, fromDisk = local();
    const name = weights().label + (fromDisk ? tr(" · all local copies", " · все локальные копии") : "") + (!fromDisk && vision() ? " + mmproj" : "");
    if (!await askConfirmation(tr("Delete cached model", "Удалить модель из кеша") + " · " + name + "?")) return;
    q("MiniDelete").disabled = save.disabled = true;
    try {
      if (fromDisk) await removeLocalFiles(id);
      else for (const entry of entries) {
        if (await cache.getSize(await cache.getNameFromURL(entry.url))) await cache.delete(entry.url);
      }
      await cacheInfo();
    } catch (error) {
      statusText(error.message);
    } finally {
      q("MiniDelete").disabled = save.disabled = false;
    }
  };
  const output = controls.miniMaxTokens;
  const override = controls.miniOutputOverride;
  const budget = q("MiniBudgetChoice"), custom = q("MiniBudgetCustom");
  function updateBudget() {
    const on = selected() && controls.miniThinking.value === "true";
    const editing = on && budget.value === "custom";
    budget.closest(".ai-field").hidden = !on;
    custom.closest(".ai-field").hidden = custom.disabled = !editing;
    controls.miniBudget.value = budget.value === "custom" ? custom.value : budget.value;
    const info = q("MiniBudgetInfo");
    const limit = reasoningBudget(controls.miniBudget.value, +output.value);
    const stream = +controls.miniStreamSeconds.value;
    const off = tr("Off", "Выкл.");
    q("MiniMemorySummary").textContent = controls.miniContextK.value + "K · " + kvLabel(kvFormat());
    const level = weights().efforts ? controls.miniEffort.value : tr("On", "Вкл.");
    const tokens = limit && limit % 1024 === 0 ? limit / 1024 + "K" : limit || "Auto";
    q("MiniReasoningSummary").textContent = on ? level + " · " + tokens : off;
    q("MiniAdvancedSummary").textContent = stream ? stream + tr(" s", " с") : off;
    info.hidden = !on;
    info.textContent = limit ? tr("Thinking up to ", "Рассуждения до ") + limit + tr(" of ", " из ") + output.value
      : tr("Auto · shared output limit", "Auto · общий лимит вывода");
  }
  controls.miniStreamSeconds.onchange = budget.onchange = custom.oninput = updateBudget;
  function updateOutput() {
    const contextK = +controls.miniContextK.value;
    output.max = Math.min(maxBrowserOutput, contextK * 1024 - 1);
    output.value = browserOutputLimit(contextK, controls.miniThinking.value === "true", +override.value, model);
    updateBudget();
  }
  output.oninput = () => { override.value = output.value || "0"; updateBudget(); };
  output.onblur = () => {
    if (!output.value && !output.validity.badInput) {
      updateOutput();
      output.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };
  controls.miniEffort.oninput = () => {
    controls.miniThinking.value = String(controls.miniEffort.value !== (weights().effortOff ?? "none"));
    updateOutput();
  };
  controls.miniContextK.oninput = controls.miniThinking.oninput = updateOutput;
  function remember() {
    drafts[model] = browserProfile(model, {
      miniRuntime: runtime.read(), miniBudget: controls.miniBudget.value, miniStreamSeconds: controls.miniStreamSeconds.value,
      miniKVCache: controls.miniKVCache.value,
      miniVision: vision(), miniProjector: controls.miniProjector.value, miniThinking: controls.miniThinking.value, miniPreserve: controls.miniPreserve.value, miniEffort: controls.miniEffort.value,
      miniCacheLocal: controls.miniCacheLocal.value, miniSource: controls.miniSource.value, miniContextK: controls.miniContextK.value, miniOutputOverride: override.value,
    });
  }
  function applyProfile(profile) {
    runtime.apply(profile.miniRuntime);
    runtime.contexts(weights(), profile.miniContextK);
    controls.miniStreamSeconds.value = profile.miniStreamSeconds;
    controls.miniKVCache.value = profile.miniKVCache;
    controls.miniSource.value = profile.miniSource;
    controls.miniCacheLocal.value = profile.miniCacheLocal;
    controls.miniVision.checked = profile.miniVision;
    controls.miniProjector.value = profile.miniProjector;
    const levels = weights().efforts;
    controls.miniThinking.closest(".ai-field").hidden = !!levels;
    controls.miniEffort.closest(".ai-field").hidden = !levels;
    controls.miniEffort.replaceChildren(...(levels || []).map(level => new Option(level, level)));
    controls.miniEffort.value = profile.miniEffort;
    controls.miniThinking.value = profile.miniThinking;
    controls.miniPreserve.value = profile.miniPreserve;
    budget.value = !profile.miniBudget || budgetPresets.includes(profile.miniBudget) ? String(profile.miniBudget || 0) : "custom";
    custom.value = budget.value === "custom" ? profile.miniBudget : "";
    override.value = profile.miniOutputOverride;
    updateOutput();
  }
  picker.onchange = () => {
    remember();
    model = picker.value;
    file.value = "";
    projector.value = ple.value = "";
    applyProfile(drafts[model] ?? browserProfile(model));
    refresh();
  };
  for (const input of [controls.miniSource, controls.miniCacheLocal, controls.miniContextK, controls.miniKVCache, controls.miniVision, controls.miniProjector, controls.miniThinking, controls.miniEffort, file, ple, projector])
    input.addEventListener("change", refresh);
  window.addEventListener("pagehide", () => { loading?.abort(); unload(); });
  applyProfile(saved[model] ?? browserProfile(model));
  return {
    setReasoning(profile) {
      drafts[profile.miniModel] = profile;
      if (model !== profile.miniModel) return;
      controls.miniEffort.value = profile.miniEffort;
      controls.miniThinking.value = profile.miniThinking;
      updateOutput();
      refresh();
    },
    profiles() { remember(); return { ...drafts }; },
    runtime: runtime.read, loading: () => !!loading, refresh, load, unload, selected, vision,
    ready: () => !!loaded,
    cancel: () => {
      if (!loading) return false;
      loading.abort();
      return true;
    },
    error(error) {
      if (error.name === "AbortError") return statusText("Loading cancelled", "Загрузка отменена");
      if (/does not fit in one wasm|needs? multi-thread/i.test(error.message)) {
        if (!globalThis.WebAssembly?.Suspending)
          return statusText("Large models require WebAssembly JSPI. Update your browser or try Chrome.",
            "Для больших моделей нужна поддержка WebAssembly JSPI. Обновите браузер или попробуйте Chrome.");
        if (globalThis.crossOriginIsolated)
          return statusText("wllama could not allocate shared memory. Try a smaller context or model.",
            "wllama не удалось выделить общую память. Уменьшите контекст или выберите модель поменьше.");
        statusText("The CPU part exceeds the 4 GiB WASM limit. Save your changes before reloading. ",
          "Для части модели в оперативной памяти недостаточно 4 ГиБ WASM. Сохраните изменения перед перезагрузкой. ");
        const url = new URL(location.href);
        if (url.searchParams.get("webgpu") === "1") {
          status.append(tr("Isolation unavailable. Check the service worker or restart the updated local proxy.",
            "Изоляция недоступна. Проверьте Service Worker или перезапустите обновлённый локальный прокси."));
        } else {
          url.searchParams.set("webgpu", "1");
          const link = document.createElement("a");
          link.href = url.href;
          link.textContent = tr("Reload with multithreading", "Перезагрузить с многопоточностью");
          status.append(link);
        }
        return;
      }
      if (!local() && (error.name === "QuotaExceededError" ||
          /QuotaExceeded|No space available|quota.*exceeded|storage is full|Cannot write past/i.test(error.message))) {
        serialRetries.add(model);
        return statusText(
          "The browser could not write the model to the site cache. Check the site storage quota. Retry to download with one connection, or choose Local file.",
          "Браузер не смог записать модель в кеш сайта. Проверьте квоту хранилища сайта. Повторите загрузку в один поток или выберите «Локальный файл»."
        );
      }
      statusText(error.message);
    },
    async send(config, body, signal, preview, activity, onSample) {
      showStats(lastStats ?? {});
      const result = await call({
        type: "complete", body: { ...body, seed: config.miniRuntime?.seed, overrides: samplingOverrides(config, config.miniThinking), miniBudget: config.miniBudget }, thinking: config.miniThinking, preserve: config.miniPreserve, effort: config.miniEffort,
        interval: config.miniStreamSeconds, timeout: config.modelTimeout,
      }, signal, part => {
        activity?.();
        if (part.stats) {
          showStats(part.stats);
          onSample?.(part.stats);
        }
        if (part.thinking) preview?.(part.thinking, true, part.thinkingMs);
        if (part.content) preview?.(part.content, false, part.thinkingMs);
      });
      if (result.timings) showStats(generationStats(result.timings));
      return result;
    },
  };
}
