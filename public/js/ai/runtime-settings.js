import { qwen4Config } from "./qwen4-config.js";

const cards = [12, 16, 20, 24];
const card = data => cards.includes(+data?.vram) ? +data.vram : 16;
export function contextSizes(entry, data) {
  const values = [8, 16, 32, 64, 128, 160, 192, 224, 256];
  if (entry.ple && card(data) >= 24) values.push(512, 1024);
  return values;
}

// Use the next larger measured profile, retaining the requested window in n_ctx.
export function qwenProfileK(contextK) {
  return contextK > 128 && contextK < 256 ? 256 : Math.max(64, contextK);
}

export function qwenOptions(data, contextK = 128) {
  const vram = card(data);
  const useMtp = typeof data?.mtp === "boolean" ? data.mtp : vram >= 16;
  return { ...qwen4Config(vram, qwenProfileK(contextK), useMtp), n_ctx: contextK * 1024 };
}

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
    vram: card(data),
    ...(typeof data?.mtp === "boolean" && { mtp: data.mtp }),
    batch, ubatch: batch && ubatch > batch ? batch : ubatch,
    threads: threads.includes(+data?.threads) ? +data.threads : 0,
    flash: data?.flash !== false,
    seed: validSeed(data?.seed) ? data.seed : null,
    idle: delays.includes(+data?.idle) ? +data.idle : 0,
  };
}

// A different seed or timer never requires reloading the weights.
export function runtimeOptions(data, entry, kv, contextK = 128) {
  const p = runtimeProfile(data);
  const preset = entry.ple ? qwenOptions(p, contextK) : {};
  const batch = p.batch || preset.n_batch || entry.batch;
  const ubatch = p.ubatch || preset.n_ubatch || entry.ubatch;
  const format = !kv || kv === "auto" ? preset.cache_type_k : kv;
  return {
    ...preset,
    ...(entry.ple && { cache_type_k: format, cache_type_v: format }),
    ...(batch && { n_batch: batch }),
    ...(ubatch && { n_ubatch: batch ? Math.min(batch, ubatch) : ubatch }),
    ...(p.threads && { n_threads: p.threads }),
    flash_attn: format !== "f16" || p.flash,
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

export function runtimeEditor(root, tr, changed, context) {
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
  const vram = field("vram", ["VRAM profile", "Профиль VRAM"],
    ["12 GiB uses an expert cache. 16 GiB suits 64–256K. 20 GiB keeps Q8_0 at 256K. 24 GiB adds 512K and 1M.",
      "12 ГиБ — кеш экспертов. 16 ГиБ — для 64–256K. 20 ГиБ — Q8_0 до 256K. 24 ГиБ — доступны также 512K и 1M."], cards);
  vram.remove(0);
  labels.push(() => {
    for (const option of vram.options) {
      const gib = Number(option.value);
      const name = gib === 12 ? tr("Economy", "Эконом") : gib === 16 ? tr("Standard", "Стандарт") : "Max";
      option.text = name + " · " + gib + tr(" GiB", " ГиБ");
    }
  });
  const vramLabel = vram.closest("label");
  const placement = document.createElement("small");
  vramLabel.className = "ai-field";
  const limits = context.closest(".ai-limits");
  limits.before(vramLabel);
  limits.after(placement);
  const mtp = field("mtp", ["Multi-token prediction (MTP)", "Предсказание токенов (MTP)"],
    ["Auto enables MTP from 16 GiB. On also enables it with cached experts. Auto batch sizes follow the chosen profile.",
      "Авто включает MTP от 16 ГиБ. Вручную можно включить и с кешем экспертов. Для подбора батчей по профилю выберите Auto."],
    ["on", "off"]);
  const mtpLabel = mtp.closest("label");
  mtpLabel.className = vramLabel.className;
  vramLabel.after(mtpLabel);
  function contexts(entry, value = +context.value) {
    const choices = contextSizes(entry, read());
    const suffix = context.options[0].text.endsWith("K") ? "K" : "";
    if (context.options.length !== choices.length)
      context.replaceChildren(...choices.map(k => new Option(k + suffix, String(k))));
    context.value = choices.includes(value) ? value : choices.at(-1);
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
    return runtimeProfile({ vram: vram.value, mtp: mtp.value === "0" ? undefined : mtp.value === "on", batch: batch.value, ubatch: ubatch.value, flash: desiredFlash,
      threads: cpu.value, seed: seed.valueAsNumber, idle: idle.value });
  }
  function apply(data) {
    const p = runtimeProfile(data);
    for (const key of ["vram", "batch", "ubatch", "threads", "idle"]) fields[key].value = p[key];
    mtp.value = p.mtp == null ? "0" : p.mtp ? "on" : "off";
    desiredFlash = p.flash;
    seed.value = p.seed ?? "";
  }
  function refresh(entry, kv, enabled) {
    for (const translate of labels) translate();
    const p = read();
    mtpLabel.hidden = vramLabel.hidden = placement.hidden = !entry.ple;
    const preset = entry.ple ? qwenOptions(p, +context.value) : {};
    if (entry.ple) {
      const on = tr("On", "Вкл."), off = tr("Off", "Выкл.");
      mtp.options[0].text = tr("Auto", "Авто") + " (" + (p.vram >= 16 ? on : off) + ")";
      mtp.options[1].text = on;
      mtp.options[2].text = off;
      placement.textContent = (preset.moe_experts_in_ram
        ? tr("Expert cache · ", "Кеш экспертов · ") + preset.moe_cache_mib + tr(" MiB", " МиБ")
        : tr("All experts on GPU", "Все эксперты на GPU")) +
        (preset.spec_type ? tr(" · MTP on", " · MTP вкл.") : tr(" · MTP off", " · MTP выкл."));
    }
    const autoBatch = preset.n_batch || entry.batch;
    const maxBatch = p.batch || autoBatch;
    batch.options[0].text = autoBatch ? "Auto · " + autoBatch : "Auto";
    const autoU = preset.n_ubatch || entry.ubatch;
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
    cpu.options[0].text = "Auto · " + (isolated ? (entry.threads || 4) : 1);
    for (const opt of cpu.options) opt.disabled = !isolated && +opt.value > 1;
    note.textContent = [
      kv !== "f16" && tr("To disable Flash Attention, choose FP16 KV cache.", "Чтобы отключить Flash Attention, выберите KV-кеш FP16."),
      !isolated && tr("Only one WASM thread is available.", "Доступен только один поток WASM."),
    ].filter(Boolean).join(" ");
    note.hidden = !note.textContent;
  }
  return { read, apply, refresh, contexts };
}
