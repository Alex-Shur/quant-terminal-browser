const sizes = [32, 64, 128, 256, 512, 1024, 2048, 4096];
const delays = [1, 3, 5, 10, 15, 30, 60, 120];
const threads = Array.from({ length: 32 }, (_, i) => i + 1);
const validSeed = n => Number.isInteger(n) && n >= 0 && n <= 2147483647;

// Only these fields can reach wllama, including when restoring imported settings.
export function runtimeProfile(data = {}) {
  const size = n => sizes.includes(+n) ? +n : 0;
  const batch = size(data?.batch);
  const ubatch = size(data?.ubatch);
  return {
    batch, ubatch: batch && ubatch > batch ? batch : ubatch,
    threads: threads.includes(+data?.threads) ? +data.threads : 0,
    flash: data?.flash !== false,
    seed: validSeed(data?.seed) ? data.seed : null,
    idle: delays.includes(+data?.idle) ? +data.idle : 0,
  };
}

// A different seed or timer never requires reloading the weights.
export function runtimeOptions(data, entry, kv) {
  const p = runtimeProfile(data);
  const batch = p.batch || entry.batch || (entry.ple ? 512 : 0);
  const ubatch = p.ubatch || entry.ubatch || (entry.ple ? 512 : 0);
  return {
    ...(entry.mtpDraftTokens && { spec_type: "draft-mtp", spec_draft_n_max: entry.mtpDraftTokens }),
    ...(batch && { n_batch: batch }),
    ...(ubatch && { n_ubatch: batch ? Math.min(batch, ubatch) : ubatch }),
    ...(p.threads && { n_threads: p.threads }),
    flash_attn: kv !== "f16" || p.flash,
  };
}

export function idleTimer(expire) {
  let timer, delay = 0;
  return minutes => {
    const next = delays.includes(minutes) ? minutes : 0;
    if (delay === next) return;
    clearTimeout(timer);
    delay = next;
    if (delay) timer = setTimeout(() => {
      delay = 0;
      expire();
    }, delay * 60000);
  };
}

export function runtimeEditor(root, tr, changed) {
  const fields = {};
  const labels = [];
  function field(key, title, hint, options) {
    const label = document.createElement("label");
    const text = document.createElement("span");
    const input = document.createElement(options ? "select" : "input");
    input.className = "in";
    input.id = "gpuRuntime-" + key;
    if (options) {
      input.add(new Option("Auto", "0"));
      for (const n of options) input.add(new Option(String(n), String(n)));
    } else {
      Object.assign(input, { type: "number", min: 0, max: 2147483647, step: 1, placeholder: "Auto" });
    }
    labels.push(() => {
      text.textContent = tr(...title);
      label.title = tr(...hint);
    });
    fields[key] = input;
    label.append(text, input);
    root.append(label);
    input.onchange = changed;
    return input;
  }
  const batch = field("batch", ["Batch size", "Batch size"],
    ["Maximum tokens processed per prompt batch.", "Максимальное число токенов в пакете обработки промпта."], sizes);
  const ubatch = field("ubatch", ["UBatch size", "UBatch size"],
    ["Physical batch size, at most Batch size.", "Физический пакет вычислений, не больше Batch size."], sizes);
  const flash = field("flash", ["Flash Attention", "Flash Attention"],
    ["Allow attention optimization. Required for quantized V cache.", "Разрешить оптимизацию внимания. Обязательна для квантованного V-кеша."], [1]);
  const cpu = field("threads", ["CPU threads", "Потоки CPU"],
    ["WASM threads. Multiple threads require shared memory.", "Число потоков WASM. Для нескольких потоков нужна разделяемая память."], threads);
  const seed = field("seed", ["Seed", "Seed"],
    ["Blank uses a random seed. A fixed seed improves repeatability without guaranteeing identical output.",
      "Пустое поле — случайное значение. Фиксированный Seed повышает повторяемость без гарантии полного совпадения."]);
  const idle = field("idle", ["Auto unload", "Автовыгрузка"],
    ["Release model memory after inactivity. Chat and saved files are kept.",
      "Освободить память после простоя. Чат и сохранённые файлы останутся."], delays);
  const note = document.createElement("small");
  root.append(note);
  let desiredFlash = true;
  flash.onchange = () => { desiredFlash = flash.value === "1"; changed(); };
  function read() {
    return runtimeProfile({ batch: batch.value, ubatch: ubatch.value, flash: desiredFlash,
      threads: cpu.value, seed: seed.valueAsNumber, idle: idle.value });
  }
  function apply(data) {
    const p = runtimeProfile(data);
    for (const key of ["batch", "ubatch", "threads", "idle"]) fields[key].value = p[key];
    desiredFlash = p.flash;
    seed.value = p.seed ?? "";
  }
  function refresh(entry, kv, enabled) {
    for (const translate of labels) translate();
    const p = read();
    const autoBatch = entry.batch || (entry.ple ? 512 : 0);
    const maxBatch = p.batch || autoBatch;
    batch.options[0].text = autoBatch ? "Auto · " + autoBatch : "Auto";
    const autoU = entry.ubatch || (entry.ple ? 512 : 0);
    ubatch.options[0].text = autoU ? "Auto · " + Math.min(autoU, maxBatch || autoU) : "Auto";
    for (const opt of ubatch.options) opt.disabled = !!maxBatch && +opt.value > maxBatch;
    if (maxBatch && +ubatch.value > maxBatch) ubatch.value = maxBatch;
    flash.options[0].text = tr("Off", "Выкл.");
    flash.options[1].text = tr("On", "Вкл.");
    flash.disabled = !enabled || kv !== "f16";
    flash.value = kv !== "f16" || desiredFlash ? "1" : "0";
    idle.options[0].text = tr("Off", "Выкл.");
    for (const opt of [...idle.options].slice(1)) opt.text = opt.value + tr(" min", " мин");
    const isolated = globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";
    cpu.options[0].text = "Auto · " + (isolated ? 4 : 1);
    for (const opt of cpu.options) opt.disabled = !isolated && +opt.value > 1;
    note.textContent = [
      kv !== "f16" && tr("To disable Flash Attention, choose FP16 KV cache.", "Чтобы отключить Flash Attention, выберите KV-кеш FP16."),
      !isolated && tr("Only one WASM thread is available.", "Доступен только один поток WASM."),
    ].filter(Boolean).join(" ");
    note.hidden = !note.textContent;
  }
  return { read, apply, refresh };
}
