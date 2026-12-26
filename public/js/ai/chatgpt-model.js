import { tr } from "./web-client.js";

export const defaultChatGPTContext = 272000;
export const reasoningLevels = ["low", "medium", "high", "xhigh", "max"];
const validSize = n => Number.isSafeInteger(n) && n >= 8192;
const validEffort = value => typeof value === "string" && /^[a-z][a-z0-9_-]{0,31}$/.test(value) && value !== "server";

// Keep only the selected model's capability fields. The catalog also contains
// large instruction templates that must never become settings or chat input.
export function modelInfo(item) {
  const window = validSize(item?.context_window) ? item.context_window : null;
  const max = item?.max_context_window;
  const levels = item?.supported_reasoning_levels;
  const images = item?.input_modalities;
  return {
    slug: typeof item?.slug === "string" ? item.slug : "",
    context_window: window,
    max_context_window: validSize(max) && max >= (window || 0) ? max : null,
    supported_reasoning_levels: Array.isArray(levels)
      ? [...new Set(levels.map(v => v?.effort ?? v).filter(validEffort))] : null,
    default_reasoning_level: validEffort(item?.default_reasoning_level) ? item.default_reasoning_level : null,
    input_modalities: Array.isArray(images) ? images.filter(v => v === "image" || v === "text") : null,
  };
}

export function chatGPTProfile(source) {
  const stored = source.chatgpt;
  const info = modelInfo(source.model && stored?.info?.slug === source.model ? stored.info : null);
  const old = +source.contextK;
  // 32k was the shared cloud default. Preserve explicit legacy sizes.
  const legacy = !stored && Number.isInteger(old) && old >= 8 && old <= 512 && old !== 32;
  const limit = info.max_context_window ?? info.context_window ?? 512 * 1024;
  const custom = legacy ? old * 1024 : stored?.custom;
  let mode = legacy ? "custom" : stored?.mode;
  if (!["auto", "maximum", "custom"].includes(mode) || (mode === "maximum" && !info.max_context_window))
    mode = "default";
  return {
    mode,
    custom: Math.min(validSize(custom) ? custom : defaultChatGPTContext, limit),
    images: ["true", "false"].includes(stored?.images) ? stored.images :
      !stored && String(source.supportsImages) === "false" ? "false" : "auto",
    info,
  };
}

export function chatGPTCapacity(profile) {
  const standard = profile?.info?.context_window ?? defaultChatGPTContext;
  if (profile?.mode === "auto") return standard;
  if (profile?.mode === "maximum") return profile.info.max_context_window ?? standard;
  if (profile?.mode === "custom") return profile.custom;
  return Math.min(defaultChatGPTContext, standard, profile?.info?.max_context_window ?? Infinity);
}

export function allowedReasoning(config) {
  return config.provider === "chatgpt"
    ? config.chatgpt?.info?.supported_reasoning_levels ?? reasoningLevels : reasoningLevels;
}

export function imageSupport(profile) {
  return profile.images !== "false" && (profile.info.input_modalities?.includes("image") ?? true);
}

export function reasoningOptions(config) {
  const auto = config.provider === "chatgpt";
  const effort = config.chatgpt?.info?.default_reasoning_level;
  const label = auto ? "Auto" + (effort ? " (" + effort + ")" : "") : tr("Server default", "Как на сервере");
  return [{ value: "server", text: label }, ...allowedReasoning(config).map(value => ({
    value, text: value === "xhigh" ? "XHigh" : value[0].toUpperCase() + value.slice(1),
  }))];
}

export function tokenCount(value) {
  return value.toLocaleString(document.documentElement.lang);
}

export function attachChatGPTModel(q, controls, changed) {
  const mode = q("ChatContext"), custom = q("ChatTokens"), note = q("ChatContextNote");
  const { model, supportsImages: images, reasoning } = controls;
  const catalog = new Map();
  const field = input => input.closest(".ai-field");
  const isChatGPT = () => controls.provider.value === "chatgpt";
  const info = () => catalog.get(model.value.trim()) ?? modelInfo(null);
  const read = () => ({ mode: mode.value, custom: +custom.value, images: images.value, info: info() });

  function context(selection = mode.value) {
    const on = isChatGPT();
    field(mode).hidden = mode.disabled = !on;
    field(custom).hidden = custom.disabled = !on || selection !== "custom";
    note.hidden = true;
    if (!on) return;
    field(controls.contextK).hidden = controls.contextK.disabled = true;
    const meta = info(), standard = meta.context_window, max = meta.max_context_window;
    const fallback = chatGPTCapacity({ info: meta });
    mode.replaceChildren(
      new Option(tr("Default", "По умолчанию") + " · " + tokenCount(fallback), "default"),
      new Option("Auto · " + tokenCount(standard ?? fallback), "auto"),
      new Option(tr("Maximum", "Максимум") + (max ? " · " + tokenCount(max) : ""), "maximum"),
      new Option(tr("Custom", "Вручную"), "custom"),
    );
    mode.options[2].disabled = !max;
    mode.value = selection === "maximum" && !max ? "default" : selection || "default";
    custom.max = max ?? standard ?? 512 * 1024;
    custom.placeholder = tokenCount(+custom.min) + " – " + tokenCount(+custom.max);
    const extended = mode.value === "maximum" ||
      (mode.value === "custom" && +custom.value > (standard ?? fallback));
    note.hidden = !extended && !!standard;
    note.classList.toggle("ai-risk", extended);
    note.textContent = extended
      ? tr("The server may reject a larger context. This setting only changes the local history budget.",
        "Сервер может отклонить расширенный контекст. Настройка меняет только объём истории в напарнике.")
      : tr("Model context unknown. Load models to check the limits.",
        "Контекст модели неизвестен. Загрузите модели для проверки лимитов.");
  }

  function refresh(profile) {
    const on = isChatGPT();
    const meta = info();
    const level = profile?.reasoning ?? reasoning.value;
    const options = reasoningOptions({ provider: controls.provider.value, chatgpt: { info: meta } });
    reasoning.replaceChildren(...options.map(o => new Option(o.text, o.value)));
    reasoning.value = options.some(o => o.value === level) ? level : "server";
    const vision = meta.input_modalities?.includes("image");
    const previous = profile ? (on ? profile.chatgpt.images : String(profile.supportsImages)) : images.value;
    images.querySelector('[value="auto"]')?.remove();
    if (on) {
      const auto = vision == null ? "Auto" : vision ? tr("Auto (images)", "Auto (изображения)") :
        tr("Auto (text only)", "Auto (только текст)");
      images.prepend(new Option(auto, "auto"));
    }
    images.querySelector('[value="true"]').disabled = on && vision === false;
    images.value = on && previous === "true" && vision === false ? "auto" : previous;
    context(profile?.chatgpt?.mode);
    changed();
  }

  function restore(profile) {
    if (isChatGPT()) {
      const chatgpt = chatGPTProfile(profile);
      if (chatgpt.info.slug && !catalog.has(chatgpt.info.slug)) catalog.set(chatgpt.info.slug, chatgpt.info);
      custom.value = chatgpt.custom;
      refresh({ ...profile, chatgpt });
    } else refresh(profile);
  }
  for (const event of ["input", "change"])
    model.addEventListener(event, () => { if (isChatGPT()) refresh(); });
  mode.onchange = custom.oninput = () => { context(); changed(); };
  return {
    read, refresh, restore,
    setModels(models) {
      catalog.clear();
      for (const item of models) {
        const slug = item.slug || item.id || item.name?.replace(/^models\//, "");
        if (typeof slug === "string" && slug) catalog.set(slug, modelInfo({ ...item, slug }));
      }
      refresh();
    },
  };
}
