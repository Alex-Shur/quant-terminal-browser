import {
  inspectGPU,
  models,
  modelCache,
  source,
  gguf,
  ggufQuantization,
  ggufFiles,
  wVersion,
  wModule,
  savedGGUF,
  gb,
  number,
  version,
} from "./models.js";
import { renderMarkdown } from "../js/ai/markdown.js";

const $ = (id) => document.getElementById(id);
const id = () => document.querySelector("input[name=model]:checked").value;
const isW = () => $("engine").value === "wllama";
const modelName = () => (isW() ? gguf[id()].name : "Gemma 4 " + id());
const quantization = () => (file ? ggufQuantization(file[0].name) : "Q4_K_M");
const hasVision = () => !isW() || !!gguf[id()].projector;
const ctx = () => +$("context").value;
const seconds = (ms) => (ms > 0 ? number(ms / 1000, 2) + " с" : "—");
const tokens = (r) => (r.input ?? "—") + " / " + (r.output ?? "—");
const buttons = [...document.querySelectorAll("[data-test]")];
const rows = [];
let answer = "",
  renderTimer;
function flushAnswer() {
  clearTimeout(renderTimer);
  renderTimer = null;
  const area = $("answer");
  area.textContent = answer;
  area.scrollTop = area.scrollHeight;
}
let phase = "idle",
  gpu,
  checkingGPU = true,
  worker,
  watchdog,
  clock,
  ready,
  run,
  file,
  picture,
  test,
  cache,
  ggCache,
  cancelRequested;
const busy = () => ["loading", "closing", "running", "deleting"].includes(phase);
function error(msg = "") {
  $("error").hidden = !msg;
  $("error").textContent = msg;
}
function setPhase(value, text) {
  phase = value;
  if (text) $("status").textContent = text;
  const idle = phase === "idle",
    loaded = phase === "ready",
    working = phase === "running";
  for (const input of $("setup").querySelectorAll("input[name=model], #context, #engine, #vision"))
    input.disabled = !idle;
  $("local").disabled = $("forget").disabled = $("retry").disabled = !idle;
  const largeCPU =
    isW() && !gpu?.f16 && !globalThis.crossOriginIsolated && (file?.[0]?.size ?? gguf[id()].size) > 4e9;
  $("wNote").hidden = !isW() || !!gpu?.f16 || checkingGPU || !idle;
  $("wNote").textContent = largeCPU
    ? "Нет WebGPU FP16. На CPU для большой модели нужна изоляция страницы. Используйте локальный запуск через npm run serve или выберите E2B."
    : "Нет WebGPU FP16. wllama будет работать на CPU.";
  $("load").disabled =
    (idle && (checkingGPU || largeCPU || (!isW() && !gpu))) ||
    !["idle", "ready", "loading"].includes(phase) ||
    !!cancelRequested;
  $("load").textContent = idle
    ? "Загрузить " + id()
    : phase === "loading"
      ? "Отменить загрузку"
      : phase === "closing"
        ? "Выгрузка…"
        : "Выгрузить " + id();
  $("load").classList.toggle("stop", phase === "loading");
  $("progress").hidden = phase !== "loading";
  $("removeCache").disabled = !idle;
  $("run").textContent = working ? "■ Стоп" : "▶ Запустить";
  $("run").classList.toggle("stop", working);
  $("run").disabled =
    !!cancelRequested ||
    (!working && (!loaded || !$("prompt").value.trim() || (!!picture && !$("vision").checked)));
  for (const el of [
    ...buttons,
    $("prompt"),
    $("clear"),
    $("drop"),
    $("stream"),
    $("tools"),
    $("thinking"),
    $("output"),
  ])
    el.disabled = working || phase === "closing";
  $("vision").disabled = !idle || !hasVision() || (isW() && !!file);
  $("thinking").disabled = working || phase === "closing" || gguf[id()].fixedThinking != null;
  buttons.find((b) => b.dataset.test === "image").disabled =
    working || !hasVision() || (!$("vision").checked && (!!file || !idle));
  $("attach").disabled = !$("vision").checked || working;
  $("useCache").disabled =
    !idle || !!file || !(isW() ? navigator.storage?.getDirectory : globalThis.caches);
  $("copy").disabled = !$("answer").textContent;
  $("length").textContent = $("prompt").value.length.toLocaleString("ru") + " зн.";
}
function timer(target) {
  const started = performance.now();
  clearInterval(clock);
  $(target).textContent = "0,0 с";
  clock = setInterval(
    () => ($(target).textContent = number((performance.now() - started) / 1000) + " с"),
    150,
  );
}
function details(open) {
  $("diagnostics").hidden = !open;
  $("gpu").setAttribute("aria-expanded", String(open));
}
$("gpu").onclick = () => details($("diagnostics").hidden);
function feature(text) {
  const el = document.createElement("span");
  el.textContent = text;
  $("features").append(el);
  return el;
}
let device;
async function diagnose() {
  checkingGPU = true;
  gpu = undefined;
  $("retry").disabled = $("load").disabled = true;
  $("gpu").querySelector("span").textContent = "Проверка WebGPU…";
  $("features").replaceChildren();
  try {
    const found = await inspectGPU();
    device = feature("Адаптер · " + found.name);
    feature("FP16 · " + (found.f16 ? "да" : "нет"));
    feature("Подгруппы · " + (found.subgroups ? "да" : "нет"));
    feature("Макс. буфер · " + gb(found.maxBuffer));
    if (found.fallback)
      throw Error("Браузер выбрал программный адаптер. Для LiteRT нужен аппаратный WebGPU.");
    gpu = found;
    $("gpuNote").textContent =
      "Запрошен производительный адаптер. Перед запуском проверьте свободную видеопамять.";
  } catch (e) {
    $("gpuNote").textContent = e.message;
  }
  $("gpuNote").classList.toggle("ready", !!gpu);
  $("gpu").querySelector("span").textContent = gpu ? "WebGPU · " + gpu.name : "WebGPU недоступен";
  $("gpu").classList.toggle("ok", !!gpu);
  checkingGPU = false;
  details(!gpu);
  setPhase(phase);
}
$("retry").onclick = diagnose;

let lookup = 0;
async function cacheInfo() {
  const request = ++lookup;
  const selected = id();
  $("build").textContent = isW()
    ? "v" + wVersion + " · " + (quantization() ?? "GGUF") + (file ? " · файл" : " · отдельный кеш")
    : "v" + version + " · Gemma 4";
  if (isW()) $("size" + selected).textContent = gb(file ? file[0].size : gguf[selected].size);
  $("removeCache").hidden = true;
  const status = $("cacheStatus");
  if (file) {
    const files = isW() ? file : [file];
    status.textContent =
      "Локально · " + gb(files.reduce((sum, f) => sum + f.size, 0)) + " · " + files[0].name;
    return;
  }
  status.textContent = "Проверка кеша…";
  try {
    let size = 0,
      partial = false;
    if (isW()) {
      const { CacheManager } = await wModule();
      ggCache ??= new CacheManager();
      const files = ggufFiles(selected, $("vision").checked);
      for (const f of files) {
        if (await savedGGUF(ggCache, f)) size += f.size;
        else partial = true;
      }
    } else {
      cache ??= await modelCache();
      size = (await cache.list()).find((row) => row.key === source(selected).cacheKey)?.size || 0;
    }
    if (request !== lookup) return;
    status.textContent = size ? (partial ? "Частично · " : "В кеше · ") + gb(size) : "Нет в кеше";
    $("removeCache").hidden = !size;
  } catch {
    if (request === lookup) status.textContent = "Кеш не удалось проверить";
  }
}
$("removeCache").onclick = async () => {
  if (
    phase !== "idle" ||
    !confirm(
      "Удалить из кеша " + modelName() + (isW() ? " (GGUF и модуль изображений)" : " (LiteRT)") + "?",
    )
  )
    return;
  setPhase("deleting", "Очистка кеша…");
  try {
    if (isW()) for (const entry of ggufFiles(id(), true)) await ggCache.delete(entry.url);
    else await cache.delete(source(id()).cacheKey);
    await cacheInfo();
  } catch (e) {
    error(e.message);
  } finally {
    setPhase("idle", "Модель не загружена");
  }
};
function resetFile() {
  file = null;
  $("local").value = "";
  $("forget").hidden = true;
  $("local").accept = isW() ? ".gguf" : ".litertlm";
  $("local").multiple = isW() && hasVision();
  $("weights").href = isW() ? ggufFiles(id())[0].url : source(id()).url;
  $("fileHint").hidden = !isW();
  $("fileHint").textContent =
    "Выберите GGUF для " +
    modelName() +
    ". Можно использовать другую квантизацию." +
    (hasVision() ? " Для изображений выберите вместе с ним файл mmproj." : "");
  setPhase(phase);
  cacheInfo();
}
$("forget").onclick = resetFile;
$("local").onchange = () => {
  const files = Array.from($("local").files);
  const item = files[0];
  if (!item) return;
  if (isW()) {
    const main = files.filter((f) => !/^mmproj/i.test(f.name));
    const extra = files.filter((f) => /^mmproj/i.test(f.name));
    if (
      files.some((f) => !f.size || !f.name.toLowerCase().endsWith(".gguf")) ||
      main.length !== 1 ||
      extra.length > Number(hasVision())
    ) {
      resetFile();
      return error("Выберите один GGUF модели и при необходимости один mmproj.");
    }
    const detected = Object.keys(gguf).find((key) =>
      main[0].name.toLowerCase().includes(gguf[key].name.toLowerCase()),
    );
    if (detected && detected !== id()) {
      resetFile();
      return error("Сначала выберите модель " + detected + " и затем этот файл.");
    }
    file = [...main, ...extra];
    $("vision").checked = !!extra.length;
    if (!extra.length && picture) {
      attach(null);
      selectTest(null);
    }
  } else {
    if (item.size !== models[id()].size) {
      resetFile();
      return error(
        "Проверьте файл. Нужна сборка " + id() + "-it-gpu.litertlm, " + gb(models[id()].size) + ".",
      );
    }
    file = item;
  }
  error();
  $("forget").hidden = false;
  setPhase(phase);
  cacheInfo();
};
function release(text) {
  if (renderTimer) flushAnswer();
  worker?.terminate();
  clearTimeout(watchdog);
  clearInterval(clock);
  worker = ready = run = cancelRequested = null;
  $("clock").textContent = "";
  $("runtime").textContent = "";
  setPhase("idle", text);
  cacheInfo();
}
function cancel() {
  if (cancelRequested) return;
  cancelRequested = true;
  setPhase(phase, "Остановка…");
  worker.postMessage({ type: "cancel" });
  watchdog = setTimeout(() => release("Остановлено · модель выгружена"), 5000);
}
function fail(message) {
  const cancelled = cancelRequested;
  if (/QuotaExceeded|No space available|quota.*exceeded/i.test(message))
    message =
      "В хранилище браузера не хватает места. Удалите ненужные модели из кеша или выберите локальный файл GGUF.";
  if (phase === "loading" && /failed to fetch|networkerror|load failed/i.test(message)) {
    message = file
      ? "Не удалось загрузить движок. Проверьте доступ к файлам движка."
      : "Ошибка сети. Проверьте доступ к источнику модели и движку. Повторите загрузку или выберите скачанные веса в разделе «Файл модели».";
  }
  if (/does not fit in one wasm|needs multi-thread/i.test(message))
    message =
      "Модели не хватает памяти WebAssembly. Для этой сборки нужен WebGPU FP16 или локальный сервер с изоляцией страницы для многопоточности.";
  release(cancelled ? "Остановлено" : "Модель выгружена");
  if (!cancelled) error(message);
}
function receive(d) {
  if (cancelRequested && !["done", "failed", "ready", "lost"].includes(d.type)) return;
  switch (d.type) {
    case "device":
      gpu.name = d.name;
      device.textContent = "Устройство LiteRT · " + d.name;
      $("gpu").querySelector("span").textContent = "WebGPU · " + d.name;
      break;
    case "stage":
      $("status").textContent = d.text;
      break;
    case "progress": {
      const ratio = Math.min(1, d.loaded / d.total);
      $("progress").value = ratio;
      $("status").textContent =
        d.via +
        " · " +
        (ratio === 1
          ? "подготовка модели…"
          : Math.floor(ratio * 100) + "% · " + gb(d.loaded) + " / " + gb(d.total));
      break;
    }
    case "ready":
      if (cancelRequested) return release("Загрузка отменена");
      ready = {
        engine: isW() ? "wllama" : "LiteRT",
        version: isW() ? wVersion : version,
        backend: d.backend || "WebGPU",
        weights: isW() ? (file ? "Локальный GGUF" : "Q4_K_M") : "LiteRT-LM",
        quantization: isW() ? quantization() : null,
        weightBytes: file ? (isW() ? file[0].size : file.size) : (isW() ? gguf : models)[id()].size,
        fp16: !!gpu?.f16,
        model: id(),
        context: ctx(),
        vision: $("vision").checked,
        via: d.via,
        loadMs: d.loadMs,
      };
      clearInterval(clock);
      $("clock").textContent = seconds(d.loadMs);
      setPhase("ready", id() + " · " + ready.backend + " · " + d.via);
      cacheInfo();
      break;
    case "lost":
      fail(d.error);
      break;
    case "closed":
      release("Модель выгружена");
      break;
    case "failed":
      if (phase !== "running") return fail(d.error);
      endRun();
      if (!d.cancelled) error(d.error);
      $("runtime").textContent = d.cancelled ? "Остановлено" : "Ошибка";
      break;
    case "thinking":
      $("runtime").textContent = "Обдумывание…";
      break;
    case "tool":
      $("toolLog").hidden = false;
      $("toolLog").textContent += "get_test_quote → " + JSON.stringify(d.result) + "\n";
      run.calls++;
      break;
    case "delta":
      if (!answer) $("runtime").textContent = "Генерация…";
      answer += d.part;
      // Avoid forcing layout for every token on the same GPU that runs inference.
      renderTimer ??= setTimeout(flushAnswer, 120);
      break;
    case "done":
      if (cancelRequested) return endRun();
      complete(d.stats);
      break;
  }
}
$("load").onclick = () => {
  if (phase === "loading") return cancel();
  if (phase === "ready") {
    setPhase("closing", "Выгрузка…");
    worker.postMessage({ type: "close" });
    watchdog = setTimeout(() => release("Модель выгружена"), 5000);
    return;
  }
  if (busy() || $("load").disabled) return;
  const cacheEnabled = $("useCache").checked && !$("useCache").disabled;
  error();
  if (cacheEnabled && !file && !$("cacheStatus").textContent.startsWith("В кеше")) {
    ++lookup;
    $("cacheStatus").textContent = "Проверка и сохранение весов…";
  }
  $("progress").removeAttribute("value");
  setPhase("loading", "Проверка устройства…");
  timer("clock");
  try {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => receive(data);
    worker.onerror = (e) => fail(e.message || "Не удалось запустить Web Worker");
    worker.postMessage({
      type: "load",
      engine: $("engine").value,
      cpu: isW() && !gpu?.f16,
      id: id(),
      context: ctx(),
      vision: $("vision").checked,
      cache: cacheEnabled,
      file,
    });
  } catch (e) {
    fail(e.message);
  }
};

function clearAnswer() {
  answer = "";
  $("answer").classList.remove("ai-md");
  $("runtime").textContent = $("answer").textContent = $("toolLog").textContent = "";
  $("toolLog").hidden = $("copy").disabled = true;
  for (const key of ["first", "speed", "tokens", "elapsed"]) $(key).textContent = "—";
}
function endRun() {
  if (renderTimer) flushAnswer();
  clearTimeout(watchdog);
  clearInterval(clock);
  run = cancelRequested = null;
  $("runtime").textContent = "";
  setPhase("ready", id() + " · " + ready.backend + " · " + ready.via);
}
function complete(stats) {
  const row = {
    ...ready,
    ...run,
    ...stats,
    adapter: gpu?.name ?? null,
    time: new Date().toISOString(),
  };
  rows.unshift(row);
  endRun();
  $("runtime").textContent =
    stats.finish === "max_tokens"
      ? "Контекст заполнен"
      : stats.output >= row.limit
        ? "Лимит вывода"
        : row.tools && !row.calls
          ? "Без вызова функции"
          : "Готово";
  if (answer.trim()) {
    renderMarkdown($("answer"), answer);
    $("answer").scrollTop = 0;
  } else if (gguf[id()].fixedThinking)
    error("Нет текста ответа. Увеличьте лимит вывода, чтобы LFM2.5 успела завершить обдумывание.");
  else error("Нет текста ответа. Увеличьте лимит вывода или отключите Thinking.");
  $("first").textContent = seconds(stats.firstMs);
  $("elapsed").textContent = seconds(stats.elapsedMs);
  $("tokens").textContent = tokens(stats);
  $("speed").textContent = stats.speed ? number(stats.speed) + " т/с" : "—";
  const tr = $("results").insertRow(0);
  for (const v of [
    row.engine + " · " + row.backend,
    row.quantization ? row.model + " · " + row.quantization : row.model,
    row.test + (row.thinking ? " · Thinking" : ""),
    row.stream ? "Вкл" : "Выкл",
    row.context / 1024 + "k",
    row.via + " · " + seconds(row.loadMs),
    seconds(row.firstMs),
    number(row.speed),
    tokens(row),
    seconds(row.elapsedMs),
  ])
    tr.insertCell().textContent = v;
  $("empty").hidden = true;
  $("reset").disabled = $("export").disabled = false;
}
$("run").onclick = () => {
  if (phase === "running") return cancel();
  if (phase !== "ready" || !$("prompt").value.trim()) return;
  error();
  clearAnswer();
  run = {
    test: buttons.find((b) => b.dataset.test === test)?.textContent || "Свой запрос",
    calls: 0,
    stream: $("stream").checked,
    thinking: $("thinking").checked,
    tools: $("tools").checked,
    image: !!picture,
    limit: +$("output").value,
  };
  setPhase("running", "Выполняется запрос…");
  timer("elapsed");
  $("runtime").textContent = "Обработка…";
  worker.postMessage({
    type: "run",
    model: ready.model,
    ...run,
    output: run.limit,
    text: $("prompt").value.trim(),
    image: picture,
  });
};
$("prompt").onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    $("run").click();
  }
};
$("reset").onclick = () => {
  rows.length = 0;
  $("results").replaceChildren();
  $("empty").hidden = false;
  $("reset").disabled = $("export").disabled = true;
};
$("export").onclick = () => {
  const link = document.createElement("a");
  link.download = "gemma-lab.json";
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(answer);
    $("copy").textContent = "Скопировано";
    setTimeout(() => ($("copy").textContent = "Скопировать"), 1600);
  } catch {
    error("Выделите текст ответа и скопируйте вручную.");
  }
};

// A deterministic, offline chart. The model receives only the raster image.
function sampleChart() {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 466;
  const c = canvas.getContext("2d");
  c.fillStyle = "#0e1520";
  c.fillRect(0, 0, 960, 466);
  c.font = "600 21px system-ui";
  c.fillStyle = "#eaf0ff";
  c.fillText("TEST   /   1H     ·     DEMO", 26, 36);
  c.font = "16px monospace";
  const y = (price) => 416 - (price - 90) * 8.5;
  for (let p = 90; p <= 130; p += 5) {
    c.fillStyle = "#243248";
    c.fillRect(23, y(p), 856, 1);
    c.fillStyle = "#9caec6";
    c.fillText(String(p), 897, y(p) + 5);
  }
  let open = 97;
  for (let i = 0; i < 72; i++) {
    const x = 33 + i * 11.7;
    const close =
      97 +
      Math.min(i, 49) * 0.54 -
      Math.max(i - 49, 0) * 0.66 +
      2.8 * Math.sin(i / 3.5) +
      1.1 * Math.cos(i * 2);
    const top = y(Math.max(open, close));
    c.fillStyle = close > open ? "#26c5a0" : "#fc6674";
    c.fillRect(x - 1, top - 9, 2, Math.abs(y(open) - y(close)) + 18);
    c.fillRect(x - 4, top, 8, Math.max(2, Math.abs(y(open) - y(close))));
    if (i % 12 === 0) {
      c.fillStyle = "#9caec6";
      c.fillText(String(i % 24).padStart(2, "0") + ":00", x - 10, 447);
    }
    open = close;
  }
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
function attach(blob) {
  const img = $("preview").querySelector("img");
  if (picture) URL.revokeObjectURL(img.src);
  img.removeAttribute("src");
  picture = blob;
  if (picture) img.src = URL.createObjectURL(blob);
  $("preview").hidden = !picture;
  $("image").value = "";
  setPhase(phase);
}
const barCount = () => Math.floor(ctx() / 19);
const bar = (n) => "Бар " + n + " · цена " + (100 + ((n - 1) % 73));
function longTest() {
  const rows = Array.from({ length: barCount() }, (_, i) => bar(i + 1) + "\n");
  return (
    "Запомни контрольный код ВОЛНА-274. Ниже учебные данные.\n" +
    rows.join("") +
    "Какой контрольный код был указан в начале? Назови также цену последнего бара."
  );
}
const presets = {
  ru: [
    "Объясни по-русски разницу между SMA и EMA. Почему EMA быстрее реагирует на изменение цены? Приведи короткий пример для периода 10 свечей.",
    "Проверьте точность объяснения и качество русского языка.",
  ],
  tool: [
    "Вызови get_test_quote для TEST. Назови последнюю цену, объём и изменение в процентах к предыдущему закрытию.",
    "Учебная функция без доступа к бирже. Ожидается вызов с результатом 206, объёмом 12 500 и изменением +3%.",
  ],
  image: [
    "Опиши движение цены на этом часовом графике. Где произошёл разворот? Оцени уровень максимума и направление последних свечей.",
    "Демонстрационные свечи. Сначала рост, затем разворот около 127 и снижение.",
  ],
  long: [longTest, () => "Контрольный код — ВОЛНА-274. Последняя строка — " + bar(barCount()) + "."],
};
const presetValue = (value) => (typeof value === "function" ? value() : value);
function selectTest(name) {
  test = name;
  for (const b of buttons) b.classList.toggle("active", b.dataset.test === name);
  $("hint").textContent = name
    ? presetValue(presets[name][1])
    : "Каждый запуск начинается с пустой истории.";
}
async function preset(name) {
  if (name === "image" && !$("vision").checked) {
    if (phase !== "idle") return error("Выгрузите модель и включите «Изображения» перед загрузкой.");
    $("vision").checked = true;
    cacheInfo();
  }
  error();
  selectTest(name);
  $("prompt").value = presetValue(presets[name][0]);
  $("prompt").scrollTop = 0;
  $("tools").checked = name === "tool";
  if (name === "image") {
    $("run").disabled = true;
    const chart = await sampleChart();
    if (test === name) attach(chart);
  } else attach(null);
}
for (const b of buttons) b.onclick = () => preset(b.dataset.test);
$("context").onchange = () => {
  if (test === "long") preset("long");
};
$("prompt").oninput = () => {
  selectTest(null);
  setPhase(phase);
};
$("tools").onchange = () => {
  if (test === "tool" && !$("tools").checked) selectTest(null);
};
$("vision").onchange = () => {
  if (!$("vision").checked && picture) {
    attach(null);
    selectTest(null);
  }
  setPhase(phase);
  cacheInfo();
};
$("drop").onclick = () => {
  attach(null);
  selectTest(null);
};
$("attach").onclick = () => $("image").click();
$("image").onchange = () => {
  const image = $("image").files[0];
  if (!image) return;
  if (!["image/jpeg", "image/png"].includes(image.type) || image.size > 12 * 1024 * 1024)
    return error("Выберите изображение PNG или JPEG размером до 12 МБ.");
  error();
  selectTest(null);
  attach(image);
};
$("clear").onclick = () => {
  $("prompt").value = "";
  selectTest(null);
  clearAnswer();
  error();
  attach(null);
};
let userThinking = $("thinking").checked;
$("thinking").onchange = () => (userThinking = $("thinking").checked);
// Reasoning counts against the output limit. Keep the comparison limit for other models.
const outputLimits = new Map([["standard", $("output").value]]);
const outputGroup = () => (gguf[id()].defaultOutput ? id() : "standard");
$("output").onchange = () => outputLimits.set(outputGroup(), $("output").value);
function selectModel() {
  error();
  for (const [key, config] of Object.entries(isW() ? gguf : models))
    $("size" + key).textContent = gb(config.size);
  $("clock").textContent = "";
  $("status").textContent = "Модель не загружена";
  if (!hasVision()) {
    $("vision").checked = false;
    if (picture) {
      attach(null);
      selectTest(null);
    }
  }
  $("thinking").checked = gguf[id()].fixedThinking ?? userThinking;
  $("thinkingNote").hidden = !gguf[id()].fixedThinking;
  $("output").value = outputLimits.get(outputGroup()) ?? gguf[id()].defaultOutput;
  $("visionLabel").textContent =
    isW() && hasVision() ? "Изображения (+" + gb(gguf[id()].projector) + ")" : "Изображения";
  resetFile();
}
function selectEngine() {
  if (!isW() && !models[id()]) document.querySelector("[name=model][value=E2B]").checked = true;
  for (const choice of document.querySelectorAll("input[name=model]")) {
    choice.parentElement.hidden = !isW() && !models[choice.value];
  }
  $("vision").checked = !isW();
  selectModel();
}
for (const choice of document.querySelectorAll("input[name=model]")) choice.onchange = selectModel;
$("engine").onchange = selectEngine;
const initial = new URLSearchParams(location.search);
if (initial.get("stream") === "0") $("stream").checked = false;
if (initial.get("engine") === "wllama") {
  $("engine").value = "wllama";
  const selected = [...document.querySelectorAll("input[name=model]")].find(
    (el) => el.value === initial.get("model"),
  );
  if (selected) selected.checked = true;
  if (initial.get("local") === "1") $("source").open = true;
}
preset("ru");
selectEngine();
diagnose();
