const params = [
  ["temperature", "Temperature", 0, 2, 0.01, 0.7,
    "Higher values increase randomness.", "Чем выше значение, тем разнообразнее ответ."],
  ["top_p", "Top P", 0, 1, 0.01, 0.95,
    "Keep tokens up to this cumulative probability.", "Порог суммарной вероятности рассматриваемых токенов."],
  ["top_k", "Top K", 0, 1000, 1, 20,
    "Number of most likely tokens to consider. Zero disables the limit in wllama.", "Число наиболее вероятных токенов. Ноль отключает ограничение в wllama."],
  ["min_p", "Min P", 0, 1, 0.01, 0,
    "Minimum probability relative to the most likely token.", "Минимальная вероятность относительно самого вероятного токена."],
  ["presence_penalty", "Presence penalty", -2, 2, 0.01, 0,
    "Positive values discourage tokens already used.", "Положительные значения снижают вероятность уже использованных токенов."],
  ["repeat_penalty", "Repetition penalty", 0.1, 3, 0.01, 1,
    "Above 1 discourages repetition. 1 is neutral.", "Выше 1 уменьшает повторы. 1 не влияет на результат."],
];

function clean(values) {
  const result = {};
  for (const [key, , min, max] of params) {
    const n = values?.[key];
    if (Number.isFinite(n) && n >= min && n <= max && (key !== "top_k" || Number.isInteger(n)))
      result[key] = n;
  }
  return result;
}

function profileKey(provider, model, thinking) {
  if (!model?.trim()) return "";
  return provider === "browser" ? (thinking ? "on:" : "off:") + model.trim()
    : provider === "local" ? "local:" + model.trim() : "";
}

export function samplingProfiles(saved) {
  const profiles = {};
  for (const [id, values] of Object.entries(saved ?? {})) {
    if (/^(on|off|local):.{1,512}$/.test(id) && values && typeof values === "object")
      profiles[id] = clean(values);
  }
  return profiles;
}

export function samplingOverrides(config, thinking) {
  const id = profileKey(config.provider, config.model, thinking);
  if (!id) return {};
  const values = clean(config.samplingProfiles?.[id]);
  if (config.provider === "local" && config.protocol === "anthropic") {
    delete values.min_p;
    delete values.repeat_penalty;
    delete values.presence_penalty;
    if (values.temperature > 1) delete values.temperature;
  }
  return values;
}

export function samplingEditor(root, tr, current, defaults) {
  let profiles = {}, id, stamp;
  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };
  function refresh(force = false) {
    const { provider, model, thinking, protocol } = current();
    const gpu = provider === "browser";
    const messages = !gpu && protocol === "anthropic";
    const key = profileKey(provider, model, thinking);
    const next = JSON.stringify([key, messages, tr("en", "ru")]);
    if (!force && next === stamp) return;
    stamp = next;
    id = key;
    root.hidden = !id;
    root.replaceChildren();
    if (!id) return;
    const auto = gpu ? defaults(model, thinking, false) : {};
    const withTools = gpu ? defaults(model, thinking, true) : {};
    const custom = Object.hasOwn(profiles, id);
    const summary = make("summary", tr("Sampling parameters", "Параметры генерации") +
      " · " + (custom ? tr("Custom", "Вручную") : "Auto"));
    const mode = make("select");
    mode.className = "in";
    mode.setAttribute("aria-label", tr("Sampling mode", "Режим генерации"));
    mode.add(new Option(gpu ? tr("Auto · model defaults", "Auto · профиль модели")
      : tr("Auto · server defaults", "Auto · настройки сервера"), "auto"));
    mode.add(new Option(tr("Custom", "Вручную"), "custom"));
    mode.value = custom ? "custom" : "auto";
    mode.onchange = () => {
      if (mode.value === "auto") delete profiles[id];
      else profiles[id] = {};
      refresh(true);
    };
    const hint = make("small", (gpu ? "Thinking " + (thinking ? "ON" : "OFF") + " · " : "") +
      (gpu ? tr("Unchecked values follow the model profile.", "Без галочки действует профиль модели.")
        : tr("Only checked values are sent. Server support varies.", "Серверу передаются только отмеченные параметры. Поддержка зависит от сервера.")));
    root.append(summary, mode, hint);
    for (const [name, title, min, upper, step, fallback, en, ru] of params) {
      if (messages && !["temperature", "top_p", "top_k"].includes(name)) continue;
      const max = messages && name === "temperature" ? 1 : upper;
      const row = make("div");
      row.className = "sampling-row";
      row.title = tr(en, ru);
      if (auto[name] !== withTools[name])
        row.title += tr(" Auto with tools: ", " Auto с инструментами: ") + withTools[name];
      const label = make("label");
      const check = make("input");
      check.type = "checkbox";
      check.checked = custom && Object.hasOwn(profiles[id], name) && profiles[id][name] <= max;
      check.disabled = !custom;
      label.append(check, title);
      const slider = make("input"), number = make("input");
      slider.type = "range";
      number.type = "number";
      number.className = "in";
      for (const field of [slider, number]) {
        Object.assign(field, { min, max, step, disabled: !custom });
        field.setAttribute("aria-label", title + (field === slider ? tr(" slider", " ползунок") : ""));
      }
      const show = () => {
        const value = check.checked ? profiles[id][name] : auto[name];
        slider.value = value ?? fallback;
        number.value = value ?? "";
        number.placeholder = "Auto";
      };
      check.onchange = () => {
        if (check.checked) profiles[id][name] = Number(slider.value);
        else delete profiles[id][name];
        show();
      };
      slider.oninput = () => {
        check.checked = true;
        profiles[id][name] = Number(slider.value);
        show();
      };
      number.oninput = () => {
        if (!number.value && !number.validity.badInput) {
          check.checked = false;
          delete profiles[id][name];
        } else if (number.validity.valid) {
          check.checked = true;
          profiles[id][name] = number.valueAsNumber;
          slider.value = number.value;
        }
      };
      number.onblur = () => {
        if (number.validity.valid) show();
        else {
          number.value = Math.max(min, Math.min(max, number.valueAsNumber || 0));
          if (step === 1) number.value = Math.round(number.valueAsNumber);
          else number.value = number.valueAsNumber.toFixed(2);
          number.oninput();
        }
      };
      show();
      row.append(label, slider, number);
      root.append(row);
    }
    const reset = make("button", tr("Reset to Auto", "Сбросить в Auto"));
    reset.type = "button";
    reset.className = "btn small";
    reset.disabled = !custom;
    reset.onclick = () => { delete profiles[id]; refresh(true); };
    root.append(reset);
  }
  const form = root.closest("form");
  for (const event of ["input", "change"])
    form.addEventListener(event, e => { if (!root.contains(e.target)) refresh(); });
  return {
    open(saved) { profiles = samplingProfiles(saved); root.open = false; refresh(true); },
    refresh,
    read: () => samplingProfiles(profiles),
  };
}
