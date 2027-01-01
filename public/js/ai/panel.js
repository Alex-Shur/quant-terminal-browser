import { routeTools } from "./tool-router.js";
import { idleTimer } from "./runtime-settings.js";
import { samplingEditor } from "./sampling.js";
import { promptDisplay, renderStats, streamContext } from "./api-stats.js";
import { thinkingView, thinkingCard } from "./thinking.js";
import { grant } from "../../browser/pages.js";
/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 * UI flow adapted from GoogleChromeLabs/webmcp-extension/extension/sidepanel/App.tsx.
 * Reworked for native DOM, a local model and scoped approvals.
 */
import { sampling, rememberReasoning, activeModel, browserModels, browserProfile, browserProfiles, miniDefaults } from "./minicpm-model.js";
import { attachMini, miniFields, miniHints } from "./minicpm.js";
import { chatGPTFields, attachChatGPT } from "./chatgpt.js";
import {
  allowedReasoning, attachChatGPTModel, chatGPTCapacity, chatGPTProfile, imageSupport,
  reasoningOptions, tokenCount,
} from "./chatgpt-model.js";
import { guardFields, guardSettings } from "./guard.js";
import { attachCollection, visibleGroups } from "./prompt-collection.js";
import { artifactMarkdown, artifacts } from "./artifacts.js";
import { renderMarkdown, watchMarkdownWidth, helpLink } from "./markdown.js";
import { openHowTo } from "../components/howto.js";
import { copyBar, copyButton, tableText, translateCopies } from "./copy.js";
import { chatTranscript } from "./chat-export.js";
import { isSubmitKey, messageActions, originalCommand } from "./resend.js";
import { attachSessions } from "./chat-sessions.js";
import { download } from "../api.js";
import { terminalTools, defaultCandleLimit, maxCandleLimit } from "./tools.js";
import { runJavascript, trustedHosts } from "./sandbox.js";
import { clearPythonCache, pythonInput, pythonSandbox } from "./python.js";
import { candleReader } from "./market.js";
import { webSearch, queryLimit, domainList } from "./search.js";
import { webFetch, pageURL, extractTables } from "./web-fetch.js";
import { bindLabels, toolDescription } from "./translate.js";
import { createWebClient, webDefaults, tr } from "./web-client.js";
import { webFields, readWebSettings } from "./web-settings.js";
import { loopbackHost, modelProviders as providers, providerProtocol } from "./model-url.js";
import { attachModelPicker } from "./model-picker.js";
import { isDrawingTool, modes, needsMode, modelContext, registerWebMCP } from "./registry.js";
import { automaticInstructions, roleDefault, rolePromptLimit, rolePrompts } from "./prompts.js";
import {
  request,
  runAgent,
  modelTools,
  defaultSupportsImages,
  modelBase,
  applyTokenLimit,
  localBase,
  localModel,
  recentHistory,
  contextSize,
  defaultMaxTokens,
  defaultSteps,
  maxSteps,
  defaultReasoning,
  contextCapacity,
  modelRoute,
} from "./agent.js";
import {
  compactDefaults,
  newConversation,
  restoreConversation,
  conversationBefore,
  resumeInterrupted,
  contextStats,
  compactCount,
  shouldCompact,
  compactConversation,
} from "./compact.js";
import { icon } from "../components/ui.js";
import { aiSettingsKey as settingsKey } from "../terminal-backup.js";

// Keep in-browser inference out of the server and proxy provider allowlist.
const providerChoices = { local: providers.local, browser: { name: "Browser WebGPU" },
  openai: providers.openai, chatgpt: providers.chatgpt, ...providers };

function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function decorateMarkdown(node) {
  for (const pre of node.querySelectorAll("pre"))
    pre.before(copyBar("Code", () => pre.textContent));
  for (const table of node.querySelectorAll("table"))
    table.before(copyBar("Table", () => tableText(table)));
}

function chatMessage(text, cls = "", markdown = true, node = element("div", undefined, "ai-msg " + cls), reply = false) {
  if (markdown) renderMarkdown(node, reply ? artifactMarkdown(text) : text, decorateMarkdown);
  else node.textContent = text;
  if (reply) artifacts(node);
  // Use the original message, without controls or the model's chart snapshot.
  node.prepend(copyButton("Message", () => text));
  return node;
}

function appendOutput(row, label, text, cls) {
  const pre = element("pre", text, cls);
  row.append(copyBar(label, () => pre.textContent), pre);
}

function attachFieldHelp(form, webHints, tr) {
  const hints = {
    ...webHints,
    provider: tr(
      "Each provider has separate model and generation settings. Save to apply. Switching providers starts a new chat.",
      "Для каждого провайдера сохраняются свои модель и параметры генерации. Смена провайдера после сохранения откроет новый чат.",
    ),
    protocol: tr(
      "Choose the API supported by your model server.",
      "Выберите API, который поддерживает сервер модели.",
    ),
    base: tr(
      "Local accepts localhost or a private IP. Cloud presets have fixed addresses. Custom needs an HTTPS API base URL. Editing it clears the key.",
      "Local принимает localhost или частный IP. У облачных сервисов адрес фиксирован. Для Custom нужен базовый HTTPS-адрес API. Изменение адреса очистит ключ.",
    ),
    sendKey: tr(
      "Choose how to send messages and edits. With Enter selected, use Shift + Enter for a new line.",
      "Выберите клавиши для отправки сообщений и правок. В режиме Enter используйте Shift + Enter для новой строки.",
    ),
    connection: tr(
      "Auto uses the local terminal proxy for cloud providers and local /v1 when available. Direct requires browser access. Proxy requires the local server.",
      "Auto использует доступный прокси терминала для облачных сервисов и локального /v1. Для Direct нужен доступ из браузера, для Proxy — локальный сервер.",
    ),
    key: tr(
      "Enter the token without the Bearer prefix for Chat Completions. Kept in this tab until reload. Leave blank to use a cloud provider key configured on the local proxy.",
      "Для Chat Completions введите токен без префикса Bearer. Ключ остаётся в памяти вкладки до перезагрузки. Оставьте поле пустым, чтобы использовать ключ облачного сервиса на локальном прокси.",
    ),
    model: tr(
      "Type a model ID or load models and use the arrow to open the full list. Type to filter. Agent mode requires a chat model with tool support.",
      "Введите имя вручную или загрузите модели. Стрелка открывает весь список, ввод текста фильтрует его. Для агента нужна чат-модель с поддержкой инструментов.",
    ),
    supportsImages: tr(
      "Enable for a model that can read images. Each chart screenshot requires your approval. Turn off for text-only models. WebMCP is configured separately.",
      "Включите для модели, которая умеет анализировать изображения. Каждый снимок графика требует вашего разрешения. Для текстовой модели выключите. WebMCP настраивается отдельно.",
    ),
    contextK: tr(
      "History budget, 8–512k. 1k = 1,024 tokens. Allow space for the reply. The server limit stays unchanged.",
      "Рабочий контекст от 8 до 512k. 1k = 1 024 токена. Терминал отбирает историю с запасом на ответ. Лимит сервера не меняется.",
    ),
    aiChatContext: tr(
      "ChatGPT history budget in tokens. Auto uses the selected model’s standard context. Maximum uses its advertised upper limit.",
      "Объём истории ChatGPT в токенах. Auto использует стандартное окно выбранной модели, Максимум — заявленный верхний предел.",
    ),
    aiChatTokens: tr(
      "Enter the exact token count, starting at 8,192. This does not change the server limit.",
      "Введите точное число токенов от 8 192. Лимит сервера не меняется.",
    ),
    reasoning: tr(
      "Higher effort may take longer. Server default omits the reasoning setting.",
      "Чем выше уровень, тем больше времени может занять ответ. «Как на сервере» оставляет выбор серверу.",
    ),
    maxTokens: tr(
      "Maximum generated tokens per model response, including reasoning if counted by the server. Default 32,768.",
      "Лимит токенов на один ответ модели, включая рассуждения, если сервер их учитывает. По умолчанию 32 768.",
    ),
    toolRouter: tr(
      "Hybrid selects tools locally for each message. Hybrid Cache keeps native tools fixed and sends extra schemas in chat for use via call_tool. Both modes support load_tools. All tools sends the full enabled set for the role.",
      "Гибридный режим подбирает функции локально для каждого сообщения. Hybrid Cache сохраняет базовый набор и добавляет схемы в переписку для вызова через call_tool. Оба режима поддерживают load_tools. В режиме «Все функции» сразу передаётся весь разрешённый набор роли.",
    ),
    steps: tr(
      `Tool calls per message (1–${maxSteps}, default ${defaultSteps}). Each call counts separately. If more calls are needed, you can double the limit for this message or stop tool calls.`,
      `Вызовы за одно сообщение (1–${maxSteps}, по умолчанию ${defaultSteps}). Каждый вызов считается отдельно. При нехватке вызовов можно удвоить лимит для этого сообщения или остановить вызовы.`,
    ),
    candleLimit: tr(
      "Maximum candles per request for AI and WebMCP (1–10,000). Default 3,000. Large requests use more model context.",
      "Сколько свечей за один запрос могут получить AI и WebMCP (1–10 000). По умолчанию 3000. Большие выборки занимают больше места в контексте модели.",
    ),
    saveHistory: tr(
      "Save new chats in this browser after each reply. Existing chats keep their storage mode.",
      "Сохранять новые чаты в браузере после каждого ответа. Режим уже открытых диалогов не меняется.",
    ),
    showThinking: tr("Show separate reasoning returned by the model. Saved chats retain these blocks.",
      "Показывать отдельные рассуждения, которые вернула модель. В сохранённых чатах эти блоки остаются."),
    autoCompact: tr(
      "Summarize old turns with the current model. No tool calls are available while summarizing.",
      "Старые сообщения сжимает выбранная модель. Во время сжатия ей недоступны инструменты.",
    ),
    compactPercent: tr(
      "Start at this percentage of context, or earlier to reserve room for the next answer.",
      "При таком заполнении контекста начнётся сжатие. Оно может начаться раньше, чтобы оставить место для ответа.",
    ),
    summaryTokens: tr(
      "Output limit per summary request, capped at one quarter of the context.",
      "Лимит токенов на запрос резюме, не более четверти контекста.",
    ),
    keepMessages: tr(
      "Keep this many recent messages verbatim. Each question and reply counts as two. Use zero to summarize everything.",
      "Сколько последних сообщений оставить дословно. Вопрос и ответ считаются за два сообщения. Укажите 0, чтобы сжать всё.",
    ),
    pythonEnabled: tr("Allow /python and approved AI or WebMCP runs. No network access from Python.", "Разрешить /python и подтверждённые запуски из ИИ и WebMCP. Код Python не имеет доступа к сети."),
    pythonTimeout: tr("5–180 seconds for code execution, excluding downloads and startup.", "От 5 до 180 секунд на выполнение кода без учёта загрузки и запуска Python."),
    pythonExtra: tr("Additional packages are downloaded as needed. Import them in your code.", "Дополнительные библиотеки загружаются при запуске. Импортируйте их в коде."),
    jsNetwork: tr(
      "Allow public HTTPS GET through Web Fetch for /js, Trading Buddy and WebMCP. Off by default.",
      "Разрешить публичные HTTPS GET через Web Fetch для /js, напарника и WebMCP. По умолчанию выключено.",
    ),
    jsDomains: tr(
      "Up to five exact hostnames separated by commas. Other addresses require approval.",
      "До пяти точных имён хостов через запятую. Для остальных адресов нужно подтверждение.",
    ),
    aiPromptRole: tr(
      "Edit any role without changing the current chat mode. You can edit several roles before saving.",
      "Выбор роли здесь не меняет режим напарника. До сохранения можно отредактировать сразу несколько ролей.",
    ),
    aiRolePrompt: tr(
      "Set the language, response format and priorities. An empty field restores the default on save. Do not enter secrets.",
      "Задайте язык, формат ответа и приоритеты. При сохранении пустого поля вернётся исходный текст. Не вводите секретные данные.",
    ),
    aiWeb: tr(
      "External browser agents get this access immediately, until reload. Independent of chat mode.",
      "Права внешних агентов браузера действуют сразу и до перезагрузки страницы. Режим чата выбирается отдельно.",
    ),
  };
  // Keep the help controls outside labels so tapping them never changes a field.
  let visible;
  function positionHelp() {
    if (!visible) return;
    const bounds = form.getBoundingClientRect();
    const anchor = visible.previousElementSibling.getBoundingClientRect();
    const spaceAbove = anchor.top - bounds.top;
    visible.classList.toggle(
      "below",
      spaceAbove < visible.offsetHeight + 6 && bounds.bottom - anchor.bottom > spaceAbove,
    );
  }
  form.addEventListener("scroll", positionHelp);
  for (const label of form.querySelectorAll("label:not(#aiLanConsent)")) {
    const field = label.querySelector("input,select,textarea");
    field.title = hints[field.name || field.id];
    field.id ||= "ai-" + field.name;
    label.htmlFor = field.id;
    const wrapper = element("div", undefined, "ai-field");
    const header = element("div", undefined, "ai-label");
    label.replaceWith(wrapper);
    header.append(label);
    if (field.type === "checkbox") header.prepend(field);
    wrapper.append(header, ...Array.from(label.children));
    addHelp(header, field, label.firstChild.textContent);
  }
  const download = form.querySelector("#aiMiniDownload");
  addHelp(download.closest(".ai-label"), download, download.textContent);

  function addHelp(header, field, caption) {
    const button = element("button", "?", "ai-help");
    const tip = element("span", field.title, "ai-tip");
    tip.id = field.id + "-description";
    tip.setAttribute("role", "tooltip");
    field.setAttribute("aria-describedby", tip.id);
    button.type = "button";
    button.setAttribute("aria-label", tr("Help for ", "Подсказка для поля «") + caption + tr("", "»"));
    button.setAttribute("aria-describedby", tip.id);
    header.append(button, tip);
    tip.hidden = true;
    const show = () => {
      if (visible) visible.hidden = true;
      visible = tip;
      tip.hidden = false;
      positionHelp();
    };
    const hide = () => {
      tip.hidden = true;
      if (visible === tip) visible = null;
    };
    button.onmouseenter = button.onfocus = show;
    button.onblur = hide;
    button.onmouseleave = () => {
      if (!button.matches(":focus-visible")) hide();
    };
    button.onclick = () => {
      button.focus();
      show();
    };
    button.onkeydown = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        hide();
      }
    };
  }
}

function sandboxInfo({ barCount = 0, timeout_ms = 10000, symbol, tf, timeframes = [] }, count = barCount) {
  const frames = [...new Set([tf, ...timeframes].filter(Boolean))];
  return (
    (symbol ? symbol + "   /   " : "") +
    (frames.length ? frames.join(", ") + "   /   " : "") +
    (frames.length > 1 ? tr("Candles per TF · ", "Свечей на ТФ · ") : tr("Candles · ", "Свечей · ")) +
    count +
    "   /   " +
    tr("Limit · ", "Лимит · ") +
    timeout_ms / 1000 +
    tr(" s", " с")
  );
}

function confirmAction(
  content,
  signal,
  accept = tr("Allow once", "Разрешить один раз"),
  decline = tr("Deny", "Отказать"),
  sessionLabel,
  waitForUser = false,
) {
  if (signal?.aborted || document.querySelector(".ai-confirm") || (!waitForUser && document.hidden)) return false;
  return new Promise((resolve) => {
    const dlg = element("dialog", undefined, "ai-confirm");
    const no = element("button", decline, "btn");
    const yes = element("button", accept, "btn primary");
    const row = element("div", undefined, "ai-row");
    row.append(no, yes);
    dlg.append(...content, row);
    const finish = (accepted) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      dlg.close();
      dlg.remove();
      resolve(accepted);
    };
    const cancel = () => finish(false);
    const timer = waitForUser ? null : setTimeout(cancel, 120000);
    dlg.onkeydown = (e) => e.stopPropagation();
    dlg.oncancel = cancel;
    no.onclick = cancel;
    yes.onclick = () => finish(true);
    if (sessionLabel) {
      const session = element("button", sessionLabel, "btn ai-allow-session");
      session.onclick = () => finish("session");
      row.append(session);
    }
    signal?.addEventListener("abort", cancel, { once: true });
    document.body.append(dlg);
    dlg.showModal();
    no.focus();
  });
}

function confirmMoreCalls({ used, limit, next, requested }, signal) {
  return confirmAction([
    element("small", tr("Tool calls", "Вызовы инструментов") + " · " + used + "/" + limit),
    element("h3", tr("Increase the call limit?", "Увеличить лимит вызовов?")),
    element("p", tr(
      `The model requested ${requested} more. Increase the limit from ${limit} to ${next} for this message only?`,
      `Модель запрашивает ещё ${requested}. Увеличить лимит с ${limit} до ${next} только для этого сообщения?`,
    )),
    element("p", tr(
      "If you stop tool calls, the model will give a final answer using the results already received.",
      "Если остановить вызовы, модель подведёт итог по уже полученным данным.",
    )),
  ], signal, tr("Increase to ", "Увеличить до ") + next,
    tr("Stop tool calls", "Остановить вызовы"), undefined, true);
}

function confirmNetwork() {
  return confirmAction(
    [
      element("small", tr("JavaScript sandbox", "Песочница JavaScript")),
      element("h3", tr("Enable network access?", "Разрешить доступ к сети?")),
      element(
        "strong",
        tr("This can expose private data.", "Это может привести к утечке данных."),
        "ai-risk",
      ),
      element(
        "p",
        tr(
          "Code from Trading Buddy, WebMCP or /js can put candles, strategy parameters or secrets in a URL. The site and proxy can see that URL.",
          "Код напарника, WebMCP или команды /js может включить в адрес запроса свечи, параметры стратегии или секреты. Этот адрес увидят сайт и прокси.",
        ),
      ),
      element(
        "p",
        tr(
          "A malicious page can trick the model into sending data. Review the code and URL. Trusted hosts receive requests without a separate prompt.",
          "Вредоносная страница может убедить модель отправить данные. Проверяйте код и адрес. Запросы к доверенным доменам выполняются без отдельного подтверждения.",
        ),
      ),
      element(
        "p",
        tr(
          "This setting persists in this browser after saving.",
          "После сохранения настройка останется включённой в этом браузере.",
        ),
      ),
    ],
    undefined,
    tr("Enable network", "Включить сеть"),
    tr("Cancel", "Отмена"),
  );
}

function approval({ name, args, origin, chart, description }, signal, network, pythonTimeout) {
  const python = name === "run_python";
  if (python) args = { ...args, timeout_ms: pythonTimeout * 1000 };
  description = toolDescription(name, description);
  const external = origin === "WebMCP";
  const sessionLabel = external
    ? tr("Allow all for WebMCP", "Разрешить все для WebMCP")
    : tr("Allow all in this chat", "Разрешить все в чате");
  if (name === "set_timeframe")
    return confirmAction(
      [
        element("small", origin + "  /  " + chart),
        element("h3", tr("Switch timeframe to ", "Переключить таймфрейм на ") + args.tf + "?"),
        element(
          "p",
          external
            ? tr(
                "Allow all lets all connected WebMCP agents change the active chart’s timeframe without asking again until WebMCP is disconnected or the page reloads.",
                "Если разрешить все переключения, любые подключённые агенты WebMCP смогут менять таймфрейм активного графика без подтверждения до отключения WebMCP или перезагрузки страницы.",
              )
            : tr(
                "Allow all lets Trading Buddy change the active chart’s timeframe without asking again until you start a new chat or reload the page.",
                "Если разрешить все переключения, напарник сможет менять таймфрейм активного графика без подтверждения до нового чата или перезагрузки страницы.",
              ),
        ),
      ],
      signal,
      undefined,
      undefined,
      sessionLabel,
    );
  if (["create_strategy","update_strategy","create_js_strategy","update_js_strategy"].includes(name))
    description = tr(
      "Replace the current tester draft? Unsaved edits and the last test results will be cleared. Saved strategies will stay unchanged.",
      "Заменить текущий черновик в тестере? Несохранённые правки и результаты последнего теста будут сброшены. Сохранённые стратегии останутся без изменений.",
    );
  if (name === "save_strategy")
    description = args.overwrite
      ? tr("Overwrite saved strategy “", "Перезаписать сохранённую стратегию «") + args.name + tr("”?", "»?")
      : tr("Save the current draft as “", "Сохранить текущий черновик как «") + args.name + tr("”?", "»?");
  const code = args.code;
  const details = element(
    "pre",
    python || name === "run_javascript"
      ? sandboxInfo(args) + "\n\n" + code
      : code
        ? JSON.stringify({ ...args, code: undefined }, null, 2) + "\n\n" + code
        : JSON.stringify(args, null, 2),
  );
  const content = [
    element("small", origin + "  /  " + chart),
    element("h3", name),
    element(
      "p",
      python
        ? tr(
            "Run Python offline? Check the code and candles. The caller receives the output and, when images are supported, the plot.",
            "Запустить Python без доступа к сети? Проверьте код и свечи. Инициатор получит вывод и, при поддержке изображений, график.",
          )
        : name === "run_javascript"
        ? tr(
            "Run JavaScript in the sandbox? Check the code and the number of candles requested.",
            "Запустить JavaScript в песочнице? Проверьте код и количество запрошенных свечей.",
          )
        : name === "web_search"
          ? tr(
              "Send this query to DuckDuckGo through the terminal or configured proxy? Check for private details.",
              "Отправить запрос в DuckDuckGo через терминал или настроенный прокси? Проверьте, нет ли личных данных.",
            )
          : name === "web_fetch" || name === "extract_tables"
            ? tr(
                "Read this page through the terminal or configured proxy? Check that the URL contains no private data.",
                "Прочитать страницу через терминал или настроенный прокси? Убедитесь, что в ссылке нет личных данных.",
              )
            : name === "get_multi_timeframe"
              ? tr(
                  "Run the listed custom indicators on the requested timeframes outside the JavaScript sandbox? Denying skips custom scripts and keeps the candle and built-in results.",
                  "Запустить перечисленные пользовательские индикаторы на запрошенных ТФ вне песочницы JavaScript? При отказе останутся свечи и результаты встроенных индикаторов.",
                )
              : name === "calculate_indicator"
              ? tr(
                  "Run this installed custom indicator in the terminal? Its code runs outside the JavaScript sandbox. Only approve scripts you trust.",
                  "Запустить установленный пользовательский индикатор в терминале? Его код работает вне песочницы JavaScript. Разрешайте запуск только доверенных скриптов.",
                )
              : description,
    ),
    element("p", tr("The requester will receive the result.", "Запросивший агент получит результат.")),
    details,
  ];
  if (isDrawingTool(name)) {
    content.push(element("p", external
      ? tr("All connected WebMCP agents will be able to add levels, trendlines and zones on any active chart without asking until WebMCP disconnects or the page reloads.",
           "Все подключённые агенты WebMCP смогут добавлять уровни, трендовые линии и зоны на любом активном графике без подтверждения до отключения WebMCP или перезагрузки страницы.")
      : tr("Allow drawing lets Trading Buddy add levels, trendlines and zones on any active chart without asking again until you change chats or reload the page.",
           "Если разрешить рисование, напарник сможет добавлять уровни, трендовые линии и зоны на любом активном графике без подтверждения до смены чата или перезагрузки страницы.")));
    return confirmAction(content, signal, undefined, undefined, external
      ? tr("Allow drawing for WebMCP", "Разрешить рисование для WebMCP")
      : tr("Allow drawing in this chat", "Разрешить рисование в этом чате"));
  }
  if (name === "run_javascript" && network)
    content.splice(
      3,
      0,
      element(
        "strong",
        network.hosts.length
          ? tr(
              "Network enabled. Automatic GET requests to ",
              "Сеть включена. Без подтверждения доступны домены ",
            ) + network.hosts.join(", ")
          : tr(
              "Network enabled. Each URL requires approval.",
              "Сеть включена. Каждый адрес требует подтверждения.",
            ),
        "ai-risk",
      ),
    );
  if (name !== "run_javascript" && !python) return confirmAction(content, signal);
  content.push(
    element(
      "p",
      external
        ? tr(
            "Allow all lets all connected WebMCP agents run other code and read candles without further prompts until WebMCP is disconnected or the page reloads.",
            "Если разрешить все запуски, любые подключённые агенты WebMCP смогут выполнять другой код и читать свечи без подтверждения до отключения WebMCP или перезагрузки страницы.",
          )
        : tr(
            "Allow all lets Trading Buddy run other code and read candles for other symbols and timeframes without further prompts until a new chat or page reload.",
            "Если разрешить все запуски, напарник сможет выполнять другой код и читать свечи других инструментов и таймфреймов без подтверждения до нового чата или перезагрузки страницы.",
          ),
    ),
  );
  return confirmAction(content, signal, undefined, undefined, sessionLabel);
}

function attachPromptSizing(prompt) {
  const native = CSS.supports("field-sizing", "content");
  function fit() {
    if (native || !prompt.clientWidth) return;
    // Measure wrapped lines without a scrollbar, including when deleting text.
    prompt.style.height = "auto";
    if (!prompt.value) return;
    prompt.style.overflowY = "hidden";
    prompt.style.height = prompt.scrollHeight + "px";
    prompt.style.overflowY = "";
  }
  if (!native) {
    prompt.addEventListener("input", fit);
    let width;
    new ResizeObserver(([entry]) => {
      if (width === entry.contentRect.width) return;
      width = entry.contentRect.width;
      fit();
    }).observe(prompt.form);
  }
  // Programmatic changes (examples, commands and restored drafts) do not fire input.
  return (value) => {
    prompt.value = value;
    fit();
  };
}

function attachCommands(prompt, setPrompt, menu, state, levels, currentLevel, sendKey) {
  let selected = 0;
  const commands = () => [
    ["/compress", tr("Summarize older messages", "Сжать старые сообщения")],
    ["/reasoning", tr("Choose reasoning level", "Выбрать уровень рассуждений")],
    ["/search", tr("Search DuckDuckGo", "Поиск в DuckDuckGo")],
    ["/fetch", tr("Read a web page", "Прочитать страницу")],
    ["/tables", tr("Read HTML tables", "Извлечь таблицы")],
    ["/js", tr("Run JavaScript", "Запустить JavaScript")],
    ["/python", tr("Run Python", "Запустить Python")],
  ];
  function close() {
    menu.hidden = true;
    prompt.removeAttribute("aria-activedescendant");
  }
  function highlight(index, scroll = true) {
    const items = menu.children;
    selected = (index + items.length) % items.length;
    const active = items[selected];
    for (const item of items) item.setAttribute("aria-selected", item === active);
    prompt.setAttribute("aria-activedescendant", active.id);
    // Keep scrolling inside the list, without moving the chat or the page.
    if (!scroll) return;
    if (active.offsetTop < menu.scrollTop) menu.scrollTop = active.offsetTop;
    else if (active.offsetTop + active.offsetHeight > menu.scrollTop + menu.clientHeight)
      menu.scrollTop = active.offsetTop + active.offsetHeight - menu.clientHeight;
  }
  function choose(item, completeOnly = false) {
    if (!item || menu.hidden || prompt.disabled) return;
    const command = item.dataset.command;
    close();
    if (command === "/reasoning") return openLevels();
    if (["/search", "/fetch", "/tables", "/js", "/python"].includes(command)) return startCommand(command);
    setPrompt(command);
    prompt.focus({ preventScroll: true });
    if (!completeOnly) prompt.form.requestSubmit();
  }
  function startCommand(name) {
    setPrompt(name + " ");
    prompt.focus({ preventScroll: true });
    state.textContent =
      name === "/python"
        ? "/python --bars=100 print(df.tail())"
        : name === "/js"
        ? tr("Sandbox · /js return 2 + 2;", "Песочница · /js return 2 + 2;")
        : name !== "/search"
          ? tr("Paste a public HTTPS URL.", "Вставьте публичную HTTPS-ссылку.")
          : tr(
              "Enter a public search query for DuckDuckGo.",
              "Введите поисковый запрос для DuckDuckGo.",
            );
  }
  function suggest() {
    close();
    const text = prompt.value.trimStart().toLowerCase();
    if (prompt.disabled || !text.startsWith("/")) return;
    const levelMatch = text.match(/^\/reasoning[ \t]+(\S*)$/);
    const current = currentLevel();
    if (levelMatch && current === null) return;
    const entries = levelMatch
      ? levels().map((o) => [
          o.value,
          o.value === current ? tr("✓ Current", "✓ Выбрано") : o.value === "server" ? o.text : "",
        ])
      : commands();
    const prefix = levelMatch ? levelMatch[1] : text;
    const matches = entries.filter(([value]) => value.startsWith(prefix) && (current !== null || value !== "/reasoning"));
    if (!matches.length) return;
    menu.replaceChildren();
    let active = 0;
    for (const [value, description] of matches) {
      const item = element("div");
      item.id = "aiChoice" + menu.childElementCount;
      item.setAttribute("role", "option");
      item.dataset.command = levelMatch ? "/reasoning " + value : value;
      item.append(element("code", value), element("span", description));
      const index = menu.childElementCount;
      item.onpointermove = (e) => {
        if (e.pointerType === "mouse" && (e.movementX || e.movementY) && selected !== index)
          highlight(index, false);
      };
      item.onclick = () => choose(item);
      if (levelMatch && value === current) active = menu.childElementCount;
      menu.append(item);
    }
    menu.hidden = false;
    menu.scrollTop = 0;
    highlight(active);
  }
  function openLevels() {
    setPrompt("/reasoning ");
    if (document.activeElement === prompt) suggest();
    else prompt.focus({ preventScroll: true });
  }
  menu.onmousedown = (e) => e.preventDefault();
  prompt.onblur = close;
  prompt.onfocus = suggest;
  prompt.oninput = () => {
    state.textContent = "";
    suggest();
  };
  prompt.onkeydown = (e) => {
    if (e.isComposing || e.shiftKey || e.altKey || e.metaKey) return;
    // A held key must not also select a level in the newly opened submenu.
    const submit = isSubmitKey(e, sendKey());
    if (e.repeat && (submit || (!menu.hidden && ["Enter", "Tab"].includes(e.key)) || e.key === "Escape")) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!menu.hidden && ["ArrowUp", "ArrowDown", "Escape", "Enter", "Tab"].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        const start = prompt.value.length - prompt.value.trimStart().length;
        prompt.setRangeText("", start, prompt.value.length, "end");
        prompt.dispatchEvent(new Event("input", { bubbles: true }));
      } else if (e.key === "Enter" || e.key === "Tab") choose(menu.children[selected], e.key === "Tab");
      else highlight(selected + (e.key === "ArrowUp" ? -1 : 1));
    } else if (submit) {
      e.preventDefault();
      prompt.form.requestSubmit();
    }
  };
  return { close, openLevels, startCommand, suggest };
}

function settingsGroup(id, glyph, title) {
  return (
    '<details class="ai-section" name="ai-settings" data-group="' +
    id +
    '"><summary>' +
    '<span class="ai-section-icon">' +
    icon(glyph) +
    '</span><span class="ai-section-text"><b>' +
    title +
    "</b><small></small></span>" +
    icon("chevron-down") +
    '</summary><div class="ai-section-body">'
  );
}

function attachPromptEditor(q, labels, saved, preview) {
  const role = q("PromptRole"), editor = q("RolePrompt");
  const section = role.closest(".ai-section");
  const summary = section.querySelector("summary small");
  const reset = q("ResetPrompt"), all = q("ResetPrompts");
  let drafts = { ...saved };
  modes.forEach((value, i) => role.add(new Option(labels[i], value)));
  function status() {
    const custom = rolePrompts(drafts);
    const count = Object.keys(custom).length;
    summary.textContent = count
      ? tr("Customized · ", "Изменено · ") + count + " / " + modes.length
      : tr("All defaults", "Все по умолчанию");
    q("PromptStatus").textContent = !editor.value.trim()
      ? tr("Default on save", "При сохранении вернётся исходный текст")
      : custom[role.value] ? tr("Custom", "Изменён") : tr("Default", "По умолчанию");
    q("PromptLength").textContent = editor.value.length + " / " + rolePromptLimit;
    reset.disabled = editor.value === roleDefault(role.value);
    all.disabled = !count && reset.disabled;
    for (const [i, option] of Array.from(role.options).entries())
      option.text = labels[i] + (custom[option.value] ? " •" : "");
  }
  function refreshRules() {
    if (section.open) q("AutoRules").textContent = preview(role.value);
  }
  section.addEventListener("toggle", refreshRules);
  function display() {
    editor.value = drafts[role.value] ?? roleDefault(role.value);
    editor.scrollTop = 0;
    refreshRules();
    status();
  }
  role.onchange = display;
  editor.oninput = () => {
    drafts[role.value] = editor.value;
    status();
  };
  reset.onclick = () => {
    delete drafts[role.value];
    display();
  };
  all.onclick = () => {
    drafts = {};
    display();
  };
  return {
    open(mode) {
      role.value = mode;
      display();
    },
    translate: status,
    read: () => rolePrompts(drafts),
    saved(prompts) { drafts = { ...prompts }; },
  };
}

function attachSettingsGroups(scroller, controls, web, contextLabel) {
  const groups = {};
  for (const section of scroller.querySelectorAll(".ai-section")) {
    groups[section.dataset.group] = section.querySelector("summary small");
    section.ontoggle = () => {
      if (
        !section.open ||
        (section.contains(document.activeElement) && !document.activeElement.matches("summary"))
      )
        return;
      // Opening the next group can collapse a tall section above it.
      const bounds = section.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      if (bounds.top < viewport.top || bounds.bottom > viewport.bottom)
        scroller.scrollTop = section.offsetTop - 8;
    };
  }
  function updateGroups() {
    const selected = (field) => field?.selectedOptions[0]?.text || "";
    const mini = controls.provider.value === "browser";
    groups.model.textContent = mini ? browserModels[controls.miniModel.value].label + " · WebGPU" : controls.model.value.trim() || tr("Choose a model", "Выберите модель");
    groups.output.textContent = mini ? controls.miniContextK.value + "k · " + controls.miniMaxTokens.value :
      contextLabel() + " · " + selected(controls.reasoning);
    groups.compact.textContent =
      controls.autoCompact.value === "true"
        ? tr("Auto · ", "Автоматически · ") + (controls.compactPercent.value || "—") + "%"
        : tr("Manual only", "Только вручную");
    groups.guard.textContent =
      selected(controls.loopGuard) +
      " · " +
      tr("Streaming ", "Поток ") +
      selected(mini ? controls.miniStreamSeconds : controls.streaming).toLowerCase();
    groups.web.textContent =
      "DuckDuckGo · " + tr("Cache ", "Кеш ") + selected(controls.webCache).toLowerCase();
    const online = controls.jsNetwork.value === "true";
    groups.sandbox.textContent = online
      ? tr("Network enabled", "Сеть включена")
      : tr("Network disabled", "Сеть выключена");
    groups.sandbox.classList.toggle("ai-risk", online);
    groups.python.textContent = controls.pythonEnabled.value === "true"
      ? "NumPy · Pandas · Matplotlib"
      : tr("Off", "Выкл.");
    groups.mcp.textContent = web.disabled
      ? tr("Unavailable in this browser", "Недоступен в этом браузере")
      : selected(web);
  }
  scroller.addEventListener("input", updateGroups);
  scroller.addEventListener("change", updateGroups);
  return updateGroups;
}

function buildPanel(root, tr) {
  const webForm = webFields(tr);
  const protection = guardFields(tr);
  const portrait = tr(
    new URL("../../icons/bormotunchik-en.png", import.meta.url).href,
    new URL("../../icons/bormotunchik.png", import.meta.url).href,
  );
  const buddySettings = tr("Buddy settings", "Настройки напарника");
  const saveChat = tr("Download chat as Markdown (.md)", "Сохранить чат в Markdown (.md)");
  const newChat = tr("New chat", "Новый чат");
  root.innerHTML = [
    '<div class="ai-row ai-head"><b><span class="ai-avatar"><img src="' + portrait +
      '" alt="' + tr("Bormotunchik", "Бормотунчик") + '"></span><span class="ai-title">' +
      tr("Trading Buddy", "Напарник") +
      '</span></b>',
    '<button class="btn small" id="aiNew" aria-label="' + newChat + '" title="' + newChat + '">' +
      icon("plus") + "<span>" + tr("New", "Новый") + "</span></button>",
    '<button class="btn small" id="aiTools" aria-controls="aiCatalog" aria-expanded="false"></button>',
    '<button class="btn small" id="aiSetup" aria-controls="aiConfig" aria-expanded="false" aria-label="' +
      buddySettings + '" title="' + buddySettings +
      '">' +
      icon("settings") +
      "</button>",
    '<button class="btn small" type="button" id="aiSaveChat" aria-label="' + saveChat +
      '" title="' + saveChat + '" disabled>' + icon("download") + "</button></div>",
    '<div class="ai-row ai-context"><button class="btn small" id="aiSessions" aria-expanded="false" aria-controls="aiDrawer" title="' +
      tr("Chat sessions", "Сессии чата") + '">' + icon("history") + tr("Chats", "Чаты") + '</button>' +
      '<span id="aiTemporaryBadge" hidden>' + tr("Temporary", "Временный") + '</span>' +
      '<span id="aiChart"></span><span id="aiNetBadge" class="ai-risk" hidden>' +
      tr("JS online", "JS · сеть") +
      '</span><span id="aiWebBadge" hidden>WebMCP</span>' +
      '<div class="ai-model-level"><span id="aiActiveModel" dir="auto"></span>' +
      '<label id="aiLevelLabel"><span></span><select id="aiLevel"></select></label></div></div>',
    '<div id="aiDrawer" hidden><aside aria-labelledby="aiSessionsTitle"><div class="ai-row">' +
      '<b id="aiSessionsTitle">' + tr("Chat sessions", "Сессии чата") + '</b><span class="spacer"></span>' +
      '<button class="btn small" id="aiSessionsNew" title="' + newChat + '">' + icon("plus") + tr("New", "Новый") +
      '</button><button class="btn small" id="aiSessionsClose" aria-label="' + tr("Close", "Закрыть") +
      '">' + icon("x") + '</button></div>' +
      '<button class="btn small" id="aiTemporaryNew">' + icon("plus") + tr("Temporary chat", "Временный чат") +
      '</button><div class="ai-scroll"><p id="aiSessionsEmpty">' +
      tr("Send a message to start your first chat.", "Отправьте сообщение, чтобы создать первый чат.") +
      '</p><div id="aiSessionsList"></div></div><small>' + icon("bookmark") +
      tr("Favorites stay at the top and survive history cleanup.",
        "Избранные чаты закреплены сверху и остаются при очистке истории.") +
      '</small><button class="btn small" id="aiClearHistory">' + icon("trash-2") +
      tr("Clear history", "Очистить историю") + '</button></aside></div>',
    '<small id="aiSessionWarning" role="alert" hidden></small>',
    '<div id="aiJsAccess" aria-live="polite"></div>',
    '<div id="aiPyAccess" aria-live="polite"></div>',
    '<div id="aiTfAccess" aria-live="polite"></div>',
    '<div id="aiDrawAccess" aria-live="polite"></div>',
    '<form id="aiConfig" novalidate hidden><div id="aiSections" class="ai-scroll">',
    '<label>' + tr("Send message", "Отправка") +
      '<select class="in" name="sendKey"><option value="ctrlEnter">Ctrl + Enter</option>' +
      '<option value="enter">Enter</option></select></label>',
    settingsGroup("model", "layers-2", tr("Model and provider", "Модель и провайдер")),
    "<label>" + tr("Provider", "Провайдер") + '<select class="in" name="provider">' +
      Object.entries(providerChoices).map(([id, p]) => '<option value="' + id + '">' + p.name + "</option>").join("") +
      "</select></label>",
    '<label>API<select class="in" name="protocol"><option value="openai">OpenAI · Chat Completions</option><option value="anthropic">Anthropic · Messages</option></select></label>',
    miniFields(tr),
    '<div id="aiRemote">',
    chatGPTFields(tr),
    '<label>Base URL<input class="in" name="base" required type="url" autocomplete="off"></label>',
    "<label>" + tr("Connection", "Подключение") +
      '<select class="in" name="connection"><option value="auto">Auto</option>' +
      '<option value="direct">Direct</option><option value="proxy">Proxy</option></select></label>',
    '<p id="aiRoute" aria-live="polite"></p>',
    "<label>" +
      tr("API key · memory only", "Ключ API · только в памяти") +
      '<input class="in" name="key" type="password" autocomplete="off"></label>',
    '<label id="aiLanConsent" hidden><input type="checkbox" id="aiLanKey"><span id="aiLanCaption"></span></label>',
    '<div class="ai-row"><button type="button" class="btn small" id="aiTest">' +
      tr("Load models", "Загрузить модели") +
      '</button><output id="aiStatus"></output></div>',
    "<label>" +
      tr("Model ID", "Имя модели") +
      '<span class="ai-model-picker"><input name="model" class="in" role="combobox" autocomplete="off" spellcheck="false" ' +
      'aria-autocomplete="list" aria-expanded="false" aria-controls="aiModelList">' +
      '<button type="button" id="aiModelToggle" tabindex="-1" hidden aria-label="' +
      tr("Show all models", "Показать все модели") + '">' + icon("chevron-down") + '</button>' +
      '<span id="aiModelList" role="listbox" hidden aria-label="' + tr("Available models", "Доступные модели") + '"></span></span></label>',
    "<label>" +
      tr("Image support", "Поддержка изображений") +
      '<select class="in" name="supportsImages"><option value="true">' +
      tr("On · Text and images", "Вкл. · Текст и изображения") +
      '</option><option value="false">' +
      tr("Off · Text only", "Выкл. · Только текст") +
      "</option></select></label>",
    "<p>" +
      tr(
        "The model receives messages and tool results. Changing the model or API address starts a new chat.",
        "Модель получает сообщения и результаты вызовов. При смене адреса API или модели откроется новый чат.",
      ) +
      "</p></div>",
    "</div></details>",
    settingsGroup("collection", "bookmark", tr("Prompt collection", "Коллекция промптов")),
    '<div id="aiCollection"></div></div></details>',
    settingsGroup("prompts", "pencil", tr("Role prompts", "Промпты ролей")),
    "<label>" + tr("Role", "Роль") + '<select class="in" id="aiPromptRole"></select></label>',
    "<label>" + tr("System prompt", "Системный промпт") +
      '<textarea class="in" id="aiRolePrompt" rows="9" spellcheck="false" maxlength="' +
      rolePromptLimit + '"></textarea></label>',
    '<div class="ai-row"><small id="aiPromptStatus"></small><span class="spacer"></span>' +
      '<small id="aiPromptLength"></small></div>',
    '<div class="ai-row ai-prompt-actions"><button type="button" class="btn small" id="aiResetPrompt">' +
      tr("Reset role", "Сбросить роль") +
      '</button><button type="button" class="btn small" id="aiResetPrompts">' +
      tr("Reset all roles", "Сбросить все роли") + "</button></div>",
    "<p>" + tr(
      "Changes apply to your next message after saving. Tool permissions stay the same.",
      "После сохранения изменения применятся со следующего сообщения. Права на инструменты сохранятся.",
    ) + "</p>",
    '<details class="ai-auto-rules"><summary>' +
      tr("Instructions added automatically", "Что терминал добавляет автоматически") +
      '</summary><div id="aiAutoRules" lang="en"></div></details></div></details>',
    settingsGroup("output", "sliders-horizontal", tr("Context and output", "Контекст и ответы")),
    '<div class="ai-limits">',
    "<label>" +
      tr("Context (k)", "Контекст (k)") +
      '<input class="in" name="contextK" type="number" min="8" max="512" step="1" list="aiContexts" required></label>',
    '<datalist id="aiContexts">' +
      [8, 16, 32, 64, 128, 256, 512].map((k) => '<option value="' + k + '"></option>').join("") +
      "</datalist>",
    '<label>' + tr("Context", "Контекст") + '<select class="in" id="aiChatContext"></select></label>',
    '<label>' + tr("Tokens", "Токены") +
      '<input class="in" id="aiChatTokens" type="number" min="8192" step="1" required></label>',
    "<label>" +
      tr("Reasoning", "Рассуждения") +
      '<select class="in" name="reasoning">' +
      '<option value="server">' +
      tr("Server default", "Как на сервере") +
      "</option>" +
      "</select></label>",
    "<label>" +
      tr("Max output", "Макс. вывод") +
      '<input class="in" name="maxTokens" type="number" min="64" max="65536" required></label>',
    "<label>" +
      tr("Calls", "Вызовы") +
      '<input class="in" name="steps" type="number" min="1" max="' + maxSteps + '" required></label>',
    "<label>" +
      tr("Candle limit", "Лимит свечей") +
      '<input class="in" name="candleLimit" type="number" min="1" max="' +
      maxCandleLimit +
      '" required></label></div>',
    "<label>" + tr("Tool router", "Подбор функций") +
      '<select class="in" name="toolRouter"><option value="hybrid">' +
      tr("Hybrid", "Гибридный") + '</option><option value="hybridCache">Hybrid Cache</option><option value="all">' +
      tr("All tools", "Все функции") + "</option></select></label>",
    '<p id="aiChatContextNote" hidden></p>',
    '<small id="aiTemperature">' + tr("Temperature set by server", "Температуру задаёт сервер") + "</small>",
    "</div></details>",
    settingsGroup("compact", "shrink", tr("Chat history and context compression", "История чатов и сжатие контекста")),
    "<label>" + tr("Show model reasoning", "Показывать рассуждения модели") +
      '<select class="in" name="showThinking"><option value="true">' + tr("On", "Вкл.") +
      '</option><option value="false">' + tr("Off", "Выкл.") + "</option></select></label>",
    "<label>" + tr("Automatically save history", "Автоматически сохранять историю") +
      '<select class="in" name="saveHistory"><option value="true">' + tr("On", "Вкл.") +
      '</option><option value="false">' + tr("Off", "Выкл.") + "</option></select></label>",
    '<div class="ai-limits">',
    "<label>" +
      tr("Auto compact", "Автосжатие") +
      '<select class="in" name="autoCompact"><option value="true">' +
      tr("On", "Вкл.") +
      '</option><option value="false">' +
      tr("Off", "Выкл.") +
      "</option></select></label>",
    "<label>" +
      tr("Threshold (%)", "Порог (%)") +
      '<input class="in" name="compactPercent" type="number" min="10" max="100" required></label>',
    "<label>" +
      tr("Summary tokens", "Токены резюме") +
      '<input class="in" name="summaryTokens" type="number" min="128" max="32768" required></label>',
    "<label>" +
      tr("Keep messages", "Оставить сообщ.") +
      '<input class="in" name="keepMessages" type="number" min="0" max="100" step="2" required></label>',
    "</div>",
    "</div></details>",
    settingsGroup("guard", "history", tr("Loop protection", "Защита от зацикливания")),
    protection.html,
    "</div></details>",
    settingsGroup("web", "search", "Web Search · Web Fetch"),
    webForm.html,
    "</div></details>",
    settingsGroup("sandbox", "panels-top-left", tr("JavaScript sandbox", "Песочница JavaScript")),
    "<label>" +
      tr("Network access", "Доступ к сети") +
      '<select class="in" name="jsNetwork"><option value="false">' +
      tr("Off", "Выкл.") +
      '</option><option value="true">' +
      tr("On", "Вкл.") +
      "</option></select></label>",
    "<label>" +
      tr("Trusted domains", "Доверенные домены") +
      '<input class="in" name="jsDomains" maxlength="510" placeholder="iss.moex.com, www.cbr.ru"></label>',
    "<p>" +
      tr(
        "Leave blank to review every URL. Only public HTTPS GET via Web Fetch. No network during replay.",
        "Оставьте поле пустым для проверки каждого адреса. Только публичные HTTPS GET через Web Fetch. В повторе сеть отключена.",
      ) +
      "</p>",
    "</div></details>",
    settingsGroup("python", "panels-top-left", tr("Python sandbox", "Песочница Python")),
    "<label>Python · Pyodide" +
      '<select class="in" name="pythonEnabled"><option value="false">' + tr("Off", "Выкл.") +
      '</option><option value="true">' + tr("On", "Вкл.") + "</option></select></label>",
    "<p>" + tr(
      "NumPy, Pandas and Matplotlib load from jsDelivr on first use (about 23 MB). Each run starts fresh, without network access.",
      "NumPy, Pandas и Matplotlib загружаются с jsDelivr при первом запуске (около 23 МБ). Каждый запуск в новом окружении без доступа к сети.",
    ) + "</p>",
    "<label>" + tr("Additional libraries", "Дополнительные библиотеки") +
      '<select class="in" name="pythonExtra"><option value="">' + tr("None", "Нет") +
      '</option><option value="scipy">SciPy</option><option value="scikit-learn">SciPy + scikit-learn</option>' +
      '<option value="statsmodels">SciPy + statsmodels</option><option value="all">SciPy + scikit-learn + statsmodels</option></select></label>',
    "<label>" + tr("Time limit, s", "Лимит времени, с") +
      '<input class="in" name="pythonTimeout" type="number" min="5" max="180" required></label>',
    '<div class="ai-row"><button type="button" class="btn small" id="aiPyLoad">' + tr("Download", "Загрузить") +
      '</button><button type="button" class="btn small" id="aiPyClear">' + tr("Clear cache", "Очистить кеш") +
      '</button></div><p id="aiPyStatus" role="status"></p></div></details>',
    settingsGroup("mcp", "layout-grid", "WebMCP"),
    "<label>" +
      tr("External agents · this page only", "Внешние агенты · до перезагрузки") +
      '<select class="in" id="aiWeb"></select></label><p id="aiWebInfo"></p>',
    "<p>" +
      tr(
        "Enabling shares chart data, the tester draft and saved strategies with external agents. Changes, screenshots, alerts, watchlist and source require approval.",
        "При включении внешним агентам доступны данные графика, черновик тестера и сохранённые стратегии. Изменения, снимки, алерты, список и исходники требуют подтверждения.",
      ) +
      '</p></div></details></div><div class="ai-config-footer">',
    '<div id="aiMiniStatus" role="status" hidden></div>',
    '<button class="btn primary" id="aiSave">' +
      tr("Save and return", "Сохранить и вернуться") +
      "</button>",
    "</div></form>",
    '<div id="aiCatalog" class="ai-scroll" hidden></div>',
    '<div id="aiStream" class="ai-scroll" role="log"><div id="aiWelcome"><div class="ai-greeting">',
    '<div class="ai-portrait"><img src="' + portrait + '" alt="' +
      tr("Hello! I’m Bormotunchik. How can I help you?", "Привет! Я Бормотунчик. Чем могу помочь?") + '"></div>',
    "<h3>" + tr("Chart analysis", "Анализ графика") + '</h3><p id="aiIntro"></p></div></div>' +
      '<button class="btn small" id="aiEarlier" hidden>' + tr("Show older messages", "Показать более ранние сообщения") +
      '</button></div>',
    '<div id="aiMemory" class="ai-memory">' +
      '<div class="ai-status">' +
      '<span id="aiActivity" aria-hidden="true" hidden></span>' +
      '<div id="aiState" role="status"></div></div>' +
      '<div class="ai-counts"><small id="aiUsage"></small><small id="aiGpuStats" hidden></small><small id="aiCallCount" hidden></small>' +
      '<button type="button" class="btn small" id="aiEject" hidden><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 3 2 15h20zM2 18h20v3H2z"/></svg></button>' +
      '</div><progress id="aiMeter" max="100" value="0" aria-label="' +
      tr("Context usage", "Заполнение контекста") +
      '"></progress></div>',
    '<form id="aiCompose"><div id="aiCommands" role="listbox" hidden aria-label="' +
      tr("Chat commands", "Команды чата") +
      '"></div><div id="aiPendingProvider" hidden><small role="status"></small>' +
      '<div class="ai-row"><button type="button" class="btn small primary" id="aiReviewProvider">' +
      tr("Review settings", "К настройкам") + '</button>' +
      '<button type="button" class="btn small" id="aiKeepProvider"></button></div></div>' +
      '<small id="aiPlan" hidden>' + tr("Using ChatGPT plan", "План ChatGPT") +
      ' · <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">' +
      tr("Manage usage", "Управление лимитами") + '</a></small>',
    '<textarea class="in" id="aiPrompt" rows="3" maxlength="16000" aria-controls="aiCommands" aria-autocomplete="list" required placeholder="' +
      tr("Ask about the chart or type /", "Спросите о графике или введите /") +
      '"></textarea>',
    '<div class="ai-compose-footer"><small id="aiRouteCount"></small>' +
      '<button type="button" class="btn small" id="aiRouterBadge" aria-controls="aiConfig"></button>' +
      '<select id="aiMode" class="in" aria-label="' +
      tr("Mode", "Режим") +
      '"></select><small id="aiHint"></small><button class="btn primary" id="aiSend"></button></div></form>',
  ].join("");
  attachFieldHelp(root.querySelector("#aiSections"), {
    ...webForm.hints, ...protection.hints, ...miniHints(tr),
  }, tr);
}

export function assistantPanel(app, api, restored) {
  const root = element("section", undefined, "qt-ai");
  const translateLabels = bindLabels(root, translate => buildPanel(root, translate));
  const q = (id) => root.querySelector("#ai" + id);
  const stream = q("Stream"),
    welcome = q("Welcome"),
    form = q("Config"),
    prompt = q("Prompt"),
    mode = q("Mode"),
    web = q("Web");
  watchMarkdownWidth(stream);
  const controls = form.elements;
  root.addEventListener("click", event => {
    const link = event.target.closest(".ai-md a[href]");
    const match = link && helpLink.exec(link.getAttribute("href"));
    if (!match) return;
    event.preventDefault();
    openHowTo(app, match[1], Number(match[2]));
  });
  const chatModel = attachChatGPTModel(q, controls, () => {
    validateLimits();
    updateGroups();
  });
  const updateGroups = attachSettingsGroups(q("Sections"), controls, web, () =>
    controls.provider.value === "chatgpt" ? tokenCount(chatGPTCapacity(chatModel.read())) :
      (controls.contextK.value || "—") + "k");
  controls.webDomains.oninput = () => {
    try {
      domainList(controls.webDomains.value);
      controls.webDomains.setCustomValidity("");
    } catch (e) {
      controls.webDomains.setCustomValidity(e.message);
    }
  };
  function validateLimits() {
    controls.maxTokens.setCustomValidity(
      controls.provider.value !== "chatgpt" && +controls.maxTokens.value >= +controls.contextK.value * 1024
        ? tr(
            "Max output must be less than the context size.",
            "Макс. вывод должен быть меньше контекста.",
          )
        : "",
    );
  }
  controls.contextK.oninput = controls.maxTokens.oninput = validateLimits;
  // Keep the source of live status lines, independently of messages and user text.
  const statusLabels = new Map();
  function setStatus(node, label) {
    node.textContent = label();
    statusLabels.set(node, { label, text: node.textContent });
  }
  // Only the current draft may authorize a key. Never serialize this checkbox.
  const lanKey = q("LanKey");
  let approvedBase = "";
  const needsConsent = (base) => base.startsWith("http:") && !loopbackHost(new URL(base).hostname);
  lanKey.onchange = () => {
    approvedBase = lanKey.checked ? modelBase(controls.base.value.trim(), controls.provider.value) : "";
    resetTest();
  };
  function showRoute() {
    q("LanConsent").hidden = true;
    const hint = q("Route");
    hint.classList.remove("ai-risk");
    if (controls.provider.value === "browser") {
      hint.textContent = "";
      return;
    }
    if (controls.provider.value === "chatgpt") {
      hint.textContent = tr("Local proxy · Responses API · Streaming", "Локальный прокси · Responses API · Потоковый ответ");
      return;
    }
    let base;
    try {
      base = modelBase(controls.base.value.trim(), controls.provider.value);
    } catch {
      hint.textContent = controls.provider.value === "custom"
        ? tr("Enter an HTTPS API base URL.", "Укажите базовый HTTPS-адрес API.") : tr(
        "Use localhost or a private IP, e.g. http://192.168.1.50:8080/v1.",
        "Укажите localhost или частный IP, например http://192.168.1.50:8080/v1.",
      );
      return;
    }
    try {
      const provider = controls.provider.value;
      const { local } = modelRoute({ provider, base, connection: controls.connection.value }, null);
      const runtime = grant?.runtime || (document.querySelector('meta[name="qt-proxy-runtime"]')?.content === "Python"
        ? "Python" : "Node.js");
      hint.textContent = local
        ? tr("Via the terminal’s local proxy · ", "Через локальный прокси терминала · ") + runtime
        : tr("Direct from the browser · check CORS", "Напрямую из браузера · проверьте CORS");
      const url = new URL(base);
      if (provider !== "local") {
        hint.textContent += local
          ? tr(". Leave the key blank to use ", ". Оставьте ключ пустым для ") +
            "QT_" + provider.toUpperCase() + "_API_KEY" +
            (provider === "custom" ? tr(". Set QT_CUSTOM_BASE_URL on the proxy.", ". Задайте QT_CUSTOM_BASE_URL на прокси.") : "")
          : tr(". The API key is accessible to this page.", ". Ключ API доступен коду страницы.");
        hint.textContent += tr(" Messages and tool results go to ", " Сообщения и результаты инструментов получит ") + url.hostname + ".";
      }
      if (needsConsent(base)) {
        q("LanConsent").hidden = !controls.key.value.trim();
        lanKey.checked = approvedBase === base;
        q("LanCaption").textContent = tr(
          "Allow sending the API key without encryption over HTTP to ",
          "Разрешить отправку ключа API без шифрования по HTTP на ",
        ) + url.host;
        hint.textContent += tr(
          ". HTTP sends messages and any API key unencrypted over the LAN.",
          ". По HTTP сообщения и ключ API передаются по локальной сети без шифрования.",
        );
      }
    } catch (e) {
      hint.classList.add("ai-risk");
      hint.textContent = e.message;
    }
  }
  const modelPicker = attachModelPicker(controls.model, q("ModelToggle"), q("ModelList"));
  function resetTest() {
    testing?.abort();
    testing = undefined;
    modelPicker.setModels([]);
    q("Status").textContent = "";
    showRoute();
  }
  controls.base.oninput = () => {
    approvedBase = "";
    controls.key.value = "";
    resetTest();
  };
  controls.connection.onchange = controls.protocol.onchange = resetTest;
  controls.key.oninput = () => {
    approvedBase = "";
    resetTest();
  };
  const labels = [], hints = [];
  function translateModes() {
    labels.splice(0, labels.length,
      tr("Chat", "Чат"),
      tr("Analyst", "Аналитик"),
      tr("Agent", "Агент"),
      tr("Developer", "Разработчик"),
      tr("Bonds", "Облигации"),
    );
    hints.splice(0, hints.length,
      tr("Messages and HowTo", "Сообщения и справка HowTo"),
      tr("Read and calculate", "Чтение и расчёты"),
      tr("Chart changes with approval", "Изменения с подтверждением"),
      tr("Code drafts, manual save", "Черновики кода, ручное сохранение"),
      tr("MOEX bonds and local portfolio", "Облигации MOEX и локальный портфель"),
    );
    modes.forEach((value, i) => {
      if (!mode.options[i]) mode.add(new Option("", value));
      if (!web.options[i]) web.add(new Option("", value));
      mode.options[i].text = labels[i];
      web.options[i].text = i ? labels[i] : tr("Off", "Отключено");
    });
  }
  translateModes();
  mode.value = "analyst";
  let lastRoute;
  let disabledTools = [];
  let savedPrompts = {};
  let collection = [];
  let profiles = {};
  let miniProfiles = {};
  // Only these fields can enter a persisted server profile. Keys stay in the tab.
  const profileFields = ["protocol", "base", "connection", "model", "supportsImages",
    "contextK", "maxTokens", "reasoning", "streaming"];
  function profileOf(source) {
    const profile = Object.fromEntries(profileFields.filter(k => source?.[k] != null).map(k => [k, source[k]]));
    if (source?.chatgpt) {
      profile.chatgpt = chatGPTProfile(source);
      delete profile.contextK;
    }
    return profile;
  }
  let config = {
    samplingProfiles: {},
    provider: "local",
    base: localBase,
    connection: "auto",
    protocol: "openai",
    ...miniDefaults,
    model: localModel,
    supportsImages: defaultSupportsImages,
    maxTokens: defaultMaxTokens,
    sendKey: "ctrlEnter",
    toolRouter: "hybrid",
    steps: defaultSteps,
    candleLimit: defaultCandleLimit,
    ...compactDefaults,
    showThinking: true,
    ...guardSettings(),
    ...webDefaults,
    jsNetwork: false,
    saveHistory: true,
    pythonEnabled: false,
    pythonExtra: "",
    pythonTimeout: 60,
    jsDomains: "",
    contextK: contextSize / 1024,
    reasoning: defaultReasoning,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey));
    miniProfiles = browserProfiles(saved?.miniProfiles);
    // Older versions forced both Tarkh profiles to use a local file.
    if (saved && (saved.defaultsVersion ?? 1) < 6) {
      if (browserModels[saved.miniModel]?.extension === ".tarkh") saved.miniSource = "hf";
      for (const [id, profile] of Object.entries(miniProfiles)) {
        if (browserModels[id].extension === ".tarkh") profile.miniSource = "hf";
      }
    }
    if (saved?.profiles && typeof saved.profiles === "object") profiles = saved.profiles;
    savedPrompts = rolePrompts(saved?.rolePrompts);
    if (Array.isArray(saved?.collection)) collection = saved.collection;
    if (Array.isArray(saved?.disabledTools)) disabledTools = saved.disabledTools;
    if (saved && !(saved.base === "http://127.0.0.1:1234/v1" && !saved.model)) {
      // Upgrade the previous default, preserving explicit overrides on future saves.
      if (!saved.defaultsVersion && saved.maxTokens === 8192) delete saved.maxTokens;
      if ((saved.defaultsVersion ?? 1) < 3 && saved.steps === 6) delete saved.steps;
      if ((saved.defaultsVersion ?? 1) < 7 && saved.steps === 12) delete saved.steps;
      if ((saved.defaultsVersion ?? 1) < 8 && saved.steps === 32) delete saved.steps;
      if (!Number.isInteger(saved.steps) || saved.steps < 1 || saved.steps > maxSteps) delete saved.steps;
      if ((saved.defaultsVersion ?? 1) < 4 && saved.miniMaxTokens === 2048 && +saved.miniContextK !== 8)
        delete saved.miniMaxTokens;
      if ((saved.defaultsVersion ?? 1) < 5 && +saved.miniContextK === 32) delete saved.miniContextK;
      for (const key of Object.keys(config))
        if (!Object.hasOwn(webDefaults, key) && key !== "jsNetwork" && key !== "jsDomains")
          config[key] = saved[key] ?? config[key];
      Object.assign(config, guardSettings(saved), readWebSettings(saved));
      if (config.provider === "chatgpt") {
        config.chatgpt = chatGPTProfile(saved);
        delete config.contextK;
        config.supportsImages = imageSupport(config.chatgpt);
        if (!allowedReasoning(config).includes(config.reasoning)) config.reasoning = "server";
      }
      config.jsDomains = trustedHosts(typeof saved.jsDomains === "string" ? saved.jsDomains : "").join(
        ", ",
      );
      config.jsNetwork = saved.jsNetwork === true;
    }
  } catch {
    /* session only */
  }
  if (config.sendKey !== "enter") config.sendKey = "ctrlEnter";
  if (!["all", "hybridCache"].includes(config.toolRouter)) config.toolRouter = "hybrid";
  config.pythonEnabled = config.pythonEnabled === true;
  if (!Number.isInteger(config.pythonTimeout) || config.pythonTimeout < 5 || config.pythonTimeout > 180)
    config.pythonTimeout = 60;
  if (!["scipy", "scikit-learn", "statsmodels", "all"].includes(config.pythonExtra)) config.pythonExtra = "";
  if (!["auto", "direct", "proxy"].includes(config.connection)) config.connection = "auto";
  if (!Object.hasOwn(providerChoices, config.provider)) config.provider = "local";
  // A retired catalog entry must not overwrite the saved profile of the fallback model.
  if (!Object.hasOwn(browserModels, config.miniModel)) {
    const fallback = browserProfile(config.miniModel);
    Object.assign(config, miniProfiles[fallback.miniModel] ?? fallback);
  }
  Object.assign(config, browserProfile(config.miniModel, config));
  miniProfiles[config.miniModel] = browserProfile(config.miniModel, config);
  // Older versions used MiniCPM5 as a protocol of the local server profile.
  if (profiles.local?.protocol === "minicpm") profiles.local.protocol = "openai";
  if (config.provider === "local" && config.protocol === "minicpm") {
    profiles.local = { ...profileOf(config), protocol: "openai", ...profileOf(profiles.local) };
    config.provider = "browser";
  }
  if (config.provider === "browser") config = activeModel(config);
  else {
    config.protocol = providerProtocol(config.provider, config.protocol);
    if (!["local", "custom"].includes(config.provider)) config.base = providers[config.provider].base;
  }
  function applyFields(values) {
    // Cached settings modules can expose options absent from this version of the form.
    for (const [key, value] of Object.entries(values)) {
      if (key === "chatgpt" || key === "miniRuntime" || key === "samplingProfiles") continue;
      const field = controls.namedItem(key);
      if (field?.type === "checkbox") field.checked = String(value) === "true";
      else if (field) field.value = value;
      else console.warn("AI settings field unavailable:", key);
    }
  }
  applyFields(config);
  showRoute();
  config.rolePrompts = savedPrompts;
  const mini = attachMini(q, controls, miniProfiles, app.toast.bind(app));
  const sampler = samplingEditor(q("Sampling"), tr, () => ({
    provider: controls.provider.value, protocol: controls.protocol.value,
    model: mini.selected() ? controls.miniModel.value : controls.model.value,
    thinking: controls.miniThinking.value === "true",
  }), sampling);
  sampler.open(config.samplingProfiles);
  const eject = q("Eject");
  const idle = idleTimer(() => {
    if (!busy && !mini.loading() && mini.ready()) eject.onclick();
  });
  eject.onclick = () => {
    if (busy || !mini.ready()) return;
    mini.unload();
    mini.refresh();
    update();
    setStatus(q("State"), () => tr("WebGPU model unloaded", "Модель WebGPU выгружена"));
  };
  let statsModel, lastPrompt;
  const statsKey = () => JSON.stringify([config.provider, config.protocol, config.base, config.model]);
  function sendApi(options, body, signal, receive, activity, onSample) {
    const key = statsKey();
    if (statsModel !== key) lastPrompt = null;
    statsModel = key;
    const row = q("GpuStats");
    function display(stats) {
      if (config.provider !== "local") return renderStats(row, stats);
      lastPrompt = promptDisplay(lastPrompt, stats);
      renderStats(row, { ...stats, ...lastPrompt });
    }
    display({});
    return request(options, body, signal, receive, activity, stats => {
      display(stats);
      onSample?.(stats);
    });
  }
  const chatGPT = attachChatGPT(q, controls, resetTest, () => {
    q("Plan").hidden = config.provider !== "chatgpt" || !chatGPT.connected();
  });
  const drafts = new Map();
  let selectedProvider = config.provider;
  function refreshProvider(profile) {
    const fixed = !["local", "custom"].includes(selectedProvider);
    controls.base.readOnly = fixed;
    controls.protocol.closest(".ai-field").hidden = fixed;
    controls.protocol.disabled = mini.selected();
    mini.refresh();
    chatGPT.refresh();
    chatModel.restore(profile);
  }
  function switchProvider() {
    approvedBase = "";
    if (selectedProvider !== "browser") {
      const old = Object.fromEntries([...profileFields, "key"]
        .filter(k => controls.namedItem(k)).map(k => [k, controls[k].value]));
      if (selectedProvider === "chatgpt") old.chatgpt = chatModel.read();
      drafts.set(selectedProvider, old);
    }
    selectedProvider = controls.provider.value;
    queueMicrotask(() => sampler.refresh());
    if (mini.selected()) {
      controls.key.value = "";
      refreshProvider({});
      resetTest();
      return;
    }
    const local = selectedProvider === "local";
    const next = {
      base: providers[selectedProvider].base, model: local ? localModel : "", connection: "auto",
      protocol: "openai", key: "", reasoning: local ? defaultReasoning : "server",
      contextK: local ? contextSize / 1024 : 32, maxTokens: local ? defaultMaxTokens : 4096,
      supportsImages: local || selectedProvider === "chatgpt", streaming: true,
      ...profileOf(profiles[selectedProvider]), ...drafts.get(selectedProvider),
    };
    if (!local && selectedProvider !== "custom") next.base = providers[selectedProvider].base;
    next.protocol = providerProtocol(selectedProvider, next.protocol);
    applyFields(next);
    refreshProvider(next);
    resetTest();
  }
  controls.provider.onchange = switchProvider;
  refreshProvider(config);
  // Loading models uses the draft. Sending to the old provider after a switch
  // could disclose a message intended for a different service.
  const providerChanged = () => controls.provider.value !== config.provider;
  function showPendingProvider() {
    const pending = q("PendingProvider");
    pending.hidden = !providerChanged();
    if (pending.hidden) return;
    pending.querySelector("small").textContent = tr(
      "Save your settings before sending to ", "Перед отправкой сохраните выбор провайдера ",
    ) + providerChoices[controls.provider.value].name + ".";
    q("KeepProvider").textContent = tr("Keep ", "Оставить ") + providerChoices[config.provider].name;
  }
  q("ReviewProvider").onclick = () => {
    controls.provider.closest("details").open = true;
    show("config");
  };
  q("KeepProvider").onclick = () => {
    controls.provider.value = config.provider;
    switchProvider();
    update();
    prompt.focus();
  };
  function requireSetup() {
    if (providerChanged()) {
      controls.provider.closest("details").open = true;
      return true;
    }
    if (config.provider === "chatgpt" && !chatGPT.connected()) {
      controls.provider.value = "chatgpt";
      if (selectedProvider !== "chatgpt") switchProvider();
      controls.provider.closest("details").open = true;
      return true;
    }
    if (config.protocol !== "minicpm") return !config.model;
    if (mini.ready()) return false;
    if (!mini.selected()) {
      controls.provider.value = "browser";
      switchProvider();
    }
    controls.provider.closest("details").open = true;
    return true;
  }
  let networkConfirmed = config.jsNetwork;
  controls.jsDomains.disabled = !networkConfirmed;
  controls.jsNetwork.onchange = async () => {
    networkConfirmed = false;
    controls.jsDomains.disabled = true;
    if (controls.jsNetwork.value === "true") {
      controls.jsNetwork.value = "false";
      if (await confirmNetwork()) {
        controls.jsNetwork.value = "true";
        networkConfirmed = true;
        controls.jsDomains.disabled = false;
        updateGroups();
      }
    }
  };
  controls.jsDomains.oninput = () => {
    try {
      trustedHosts(controls.jsDomains.value);
      controls.jsDomains.setCustomValidity("");
    } catch {
      controls.jsDomains.setCustomValidity(
        tr("Enter up to 5 public hostnames without paths.", "Укажите до 5 публичных доменов без путей."),
      );
    }
  };
  const setPrompt = attachPromptSizing(prompt);
  const gpuLevels = () => browserModels[config.miniModel].efforts ?? ["on", "off"];
  const levels = () => config.protocol === "minicpm"
    ? gpuLevels().map(value => ({ value, text: value === "xhigh" ? "XHigh" : value[0].toUpperCase() + value.slice(1) }))
    : reasoningOptions(config);
  const currentLevel = () => config.protocol === "minicpm"
    ? config.miniEffort || (config.miniThinking ? "on" : "off")
    : config.reasoning;
  const sendKey = () => config.sendKey;
  const commands = attachCommands(prompt, setPrompt, q("Commands"), q("State"), levels, currentLevel, sendKey);
  const levelSelect = q("Level");
  function refreshLevel() {
    const label = q("LevelLabel");
    label.hidden = currentLevel() == null;
    levelSelect.disabled = !!busy;
    if (label.hidden) return;
    label.firstElementChild.textContent = tr("Reasoning ·", "Рассуждения ·");
    levelSelect.title = tr("Choose reasoning level", "Выбрать уровень рассуждений");
    levelSelect.replaceChildren(...levels().map(({ text, value }) => new Option(text, value)));
    levelSelect.value = currentLevel();
  }
  levelSelect.onchange = () => {
    if (!busy) changeLevel(levelSelect.value);
  };
  function changeLevel(level) {
    if (config.protocol === "minicpm") {
      config = activeModel({ ...config, miniEffort: level, miniThinking: level === "on" });
      const profile = browserProfile(config.miniModel, config);
      miniProfiles[config.miniModel] = profile;
      mini.setReasoning(profile);
    } else {
      config.reasoning = level;
      if (profiles[config.provider]) profiles[config.provider].reasoning = level;
      if (!providerChanged()) controls.reasoning.value = level;
    }
    saveSettings();
    refreshLevel();
  }
  function saveSettings() {
    try {
      localStorage.setItem(
        settingsKey,
        JSON.stringify({ ...config, profiles, miniProfiles, collection, disabledTools: tools.disabledNames().filter(name => name !== "run_python"), defaultsVersion: 8, key: undefined }),
      );
    } catch {
      setStatus(q("State"), () => tr("Settings saved in memory only. Check browser storage.",
        "Настройки сохранены только в памяти. Проверьте хранилище браузера."));
    }
  }
  validateLimits();
  let transcript = chatTranscript();
  let pending = "";
  q("SaveChat").onclick = () => {
    const now = new Date();
    const stamp = now.toISOString().slice(0, 19).replaceAll(":", "-");
    download("quant-terminal-chat-" + stamp + "Z.md", transcript.markdown(now, pending), "text/markdown;charset=utf-8");
  };
  let conversation = newConversation(),
    busy,
    registration,
    screen = "chat",
    testing;
  const client = createWebClient(
    () => config,
    (status, signal) => {
      if (busy?.signal === signal) q("State").textContent = status;
    },
  );
  let networkAccess = new AbortController();
  function sandboxNetwork(pane) {
    if (!config.jsNetwork || !pane || pane.replay) return;
    const hosts = trustedHosts(config.jsDomains);
    const domains = config.jsDomains;
    return {
      hosts,
      revoked: networkAccess.signal,
      api,
      client,
      active: () =>
        config.jsNetwork && config.jsDomains === domains && app.active === pane && !pane.replay,
      ask: (url, signal) =>
        confirmAction(
          [
            element("small", tr("JavaScript sandbox · HTTPS GET", "Песочница JavaScript · HTTPS GET")),
            element("h3", new URL(url).hostname),
            element(
              "p",
              tr(
                "Allow this request once? The site and proxy see the entire URL. Check it for private data. The execution timer is running.",
                "Разрешить этот запрос один раз? Сайт и прокси увидят весь адрес. Проверьте, нет ли в нём личных данных. Таймер выполнения уже идёт.",
              ),
            ),
            element("pre", url),
          ],
          signal,
        ),
    };
  }
  const readCandles = candleReader(app, api);
  function pythonProgress(node, stage, n, total) {
    const label = () => ({
      load: tr("Loading Pyodide", "Загрузка Pyodide") + (n ? " · " + n + "/" + total : "…"),
      init: tr("Starting Python…", "Запуск Python…"),
      run: tr("Running Python…", "Выполнение Python…"),
      cached: tr("Libraries cached", "Библиотеки сохранены в кеше"),
      uncached: tr("Browser cache unavailable", "Кеш браузера недоступен"),
    })[stage];
    setStatus(node, label);
  }
  const python = pythonSandbox((...args) => {
    if (busy) pythonProgress(q("State"), ...args);
  });
  let preloading = false;
  const pythonOptions = (extra = config.pythonExtra) => ({
    extra: extra === "all" ? ["scipy", "scikit-learn", "statsmodels"] : extra ? ["scipy", extra] : [],
    timeout: config.pythonTimeout,
  });
  function pythonButtons() {
    q("PyLoad").disabled = controls.pythonEnabled.value !== "true";
    q("PyLoad").textContent = preloading ? tr("Stop", "Остановить") : tr("Download", "Загрузить");
    q("PyClear").disabled = preloading;
  }
  controls.pythonEnabled.onchange = () => {
    if (preloading && controls.pythonEnabled.value !== "true") python.stop();
    pythonButtons();
  };
  pythonButtons();
  q("PyLoad").onclick = async () => {
    if (preloading) return python.stop();
    preloading = true;
    pythonButtons();
    try {
      await python.run(null, pythonOptions(controls.pythonExtra.value), undefined,
        (...args) => pythonProgress(q("PyStatus"), ...args));
    } catch (e) {
      q("PyStatus").textContent = e.name === "AbortError" ? tr("Stopped", "Остановлено") : e.message;
    } finally {
      preloading = false;
      pythonButtons();
    }
  };
  q("PyClear").onclick = async () => {
    try {
      await clearPythonCache();
      setStatus(q("PyStatus"), () => tr("Python cache cleared", "Кеш Python очищен"));
    } catch (e) { q("PyStatus").textContent = e.message; }
  };
  const runPython = (input, signal) => python.run(input, pythonOptions(), signal);
  const tools = terminalTools(
    app,
    api,
    (event, signal) => approval(event, signal, event.chart ? sandboxNetwork(app.active) : undefined, config.pythonTimeout),
    report,
    client,
    sandboxNetwork,
    showAccess,
    runPython,
  );
  for (const name of disabledTools) tools.setEnabled(name, false);
  tools.setEnabled("run_python", config.pythonEnabled);
  const collectionEditor = attachCollection(q("Collection"), collection, labels);
  const promptEditor = attachPromptEditor(q, labels, config.rolePrompts, (role) => {
    const options = {
      supportsImages: mini.selected() ? mini.vision() : chatGPT.selected()
        ? imageSupport(chatModel.read()) : controls.supportsImages.value === "true",
      jsNetwork: networkConfirmed && controls.jsNetwork.value === "true",
    };
    const available = modelTools(tools, role, options).map((tool) => tool.name);
    return automaticInstructions(new Set(available), options, undefined, role);
  });
  config.candleLimit = tools.setCandleLimit(config.candleLimit);
  controls.candleLimit.value = config.candleLimit;
  const permissions = () => [
    ["run_javascript", q("JsAccess"), tr("JS auto-run", "Автозапуск JS")],
    ["run_python", q("PyAccess"), tr("Python auto-run", "Автозапуск Python")],
    ["drawings", q("DrawAccess"), tr("Drawing", "Рисование")],
    ["set_timeframe", q("TfAccess"), tr("Timeframe changes", "Смена ТФ")],
  ];
  const origins = ["AI", "WebMCP"];
  function showAccess() {
    for (const [name, access, label] of permissions()) {
      access.replaceChildren();
      for (const origin of origins) {
        if (!tools.hasSession(name, origin)) continue;
        const row = element("div", undefined, "ai-row ai-grant");
        const revoke = element("button", tr("Revoke", "Отозвать"), "btn small");
        revoke.dataset.origin = origin;
        revoke.setAttribute("aria-label", revoke.textContent + " · " + label + " · " + origin);
        revoke.onclick = () => revokeAccess(origin, name);
        row.append(element("span", label + " · " + origin, "ai-risk"), revoke);
        access.append(row);
      }
    }
  }
  function revokeAccess(origin, name) {
    for (const [tool] of permissions()) {
      if (name && name !== tool) continue;
      for (const source of origin ? [origin] : origins) tools.revokeSession(tool, source);
    }
    showAccess();
  }
  function show(next) {
    sessions.close();
    q("Sessions").hidden = next !== "chat";
    modelPicker.close();
    screen = next;
    form.hidden = next !== "config";
    if (next === "config") {
      if (!q("Sections").inert) {
        mini.refresh();
        chatGPT.refresh();
        chatModel.refresh();
      }
      sampler.refresh();
      promptEditor.open(mode.value);
      updateGroups();
    }
    q("Catalog").hidden = next !== "tools";
    stream.hidden = q("Memory").hidden = q("Compose").hidden = next !== "chat";
    if (next === "chat") showPendingProvider();
    q("Setup").classList.toggle("primary", next === "config");
    q("Setup").setAttribute("aria-expanded", String(next === "config"));
    q("Tools").classList.toggle("primary", next === "tools");
    q("Tools").setAttribute("aria-expanded", String(next === "tools"));
    if (next === "tools") renderCatalog();
    if (next === "chat" && welcome.hidden) stream.scrollTop = stream.scrollHeight;
  }
  function chartLabel() {
    const cfg = app.active?.cfg;
    return cfg ? cfg.symbol + " · " + cfg.tf : "";
  }
  function refresh() {
    q("NetBadge").hidden = !config.jsNetwork || !!app.active?.replay;
    q("Chart").textContent = chartLabel();
  }
  function contextLabel() {
    return config.provider === "chatgpt" ? tokenCount(contextCapacity(config)) : config.contextK + "k";
  }
  let liveContext;
  function updateMeter() {
    const { used, percent, estimated } = liveContext ?? contextStats(conversation, config);
    q("Usage").textContent =
      (estimated && used ? "≈ " : "") +
      used.toLocaleString(document.documentElement.lang) +
      " / " +
      contextLabel() +
      " · " +
      percent.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 }) +
      "%";
    q("Meter").value = Math.min(100, percent);
    q("Meter").classList.toggle("ai-full", percent >= config.compactPercent);
  }
  function updateToolCount() {
    const catalog = modelTools(tools, mode.value, config);
    const count = catalog.length;
    const names = config.toolRouter !== "all" && lastRoute;
    const visible = names || routeTools(catalog, config.toolRouter).list()
      .filter(tool => tool.name !== "load_tools").map(tool => tool.name);
    q("RouteCount").textContent = visible.length + "/" + count;
    q("RouteCount").title = (names ? tr("Last request", "Последний запрос") : tr("Initial selection", "Начальный набор")) +
      "\n" + visible.join(", ");
    const badge = q("RouterBadge");
    badge.textContent = config.toolRouter === "hybridCache" ? "Hybrid Cache" :
      config.toolRouter === "all" ? tr("All", "Все") : "Hybrid";
    badge.title = tr("Open tool router settings", "Настроить подбор функций");
    badge.disabled = !!busy || q("Sections").inert;
    q("Tools").textContent = tr("Tools ", "Функции ") + (names ? names.length + "/" : "") + count;
    q("Tools").title = names
      ? badge.textContent + tr(" · last request", " · последний запрос") + "\n" + names.join(", ")
      : config.toolRouter === "all" ? tr("All tools", "Все функции") : badge.textContent;
  }

  function renderCatalog() {
    const catalog = q("Catalog");
    const expanded = new Set(Array.from(catalog.querySelectorAll("details[open]"),
      details => details.parentElement.querySelector("[data-tool]").dataset.tool));
    const all = { includeDisabled: true };
    const local = modelTools(tools, mode.value, config, all);
    const external = web.value === "chat" ? [] : tools.list(web.value, all);
    const webOnly = external.filter((tool) => !local.includes(tool));
    catalog.replaceChildren(
      element("h4", labels[mode.selectedIndex]),
      element("p", hints[mode.selectedIndex]),
    );
    if (!local.length && !webOnly.length) {
      catalog.append(element("p", tr(
        "Switch to Analyst, Agent, Developer or Bonds to choose tools.",
        "Для выбора функций перейдите в режим «Аналитик», «Агент», «Разработчик» или «Облигации».",
      )));
      return;
    }
    catalog.append(
      element("p", tr(
        "Switches apply to AI and WebMCP immediately. Manual slash commands stay available.",
        "Выбор сразу действует для AI и WebMCP. Ручные команды через / остаются доступны.",
      )),
      element("small", tr("• Requires approval", "• Требуется подтверждение")),
    );
    function addRows(list) {
      for (const tool of list) {
        if (tool.permission !== tool.name) continue;
        const row = element("div", undefined, "ai-tool");
        const details = element("details");
        details.open = expanded.has(tool.name);
        const summary = element("summary", tool.name + (tool.approval ? "  •" : ""));
        const alias = list.find((other) => other !== tool && other.permission === tool.name);
        if (alias) summary.append(element("small", alias.name));
        details.append(
          summary,
          element("p", toolDescription(tool.name, tool.description)),
          element("pre", JSON.stringify(tool.inputSchema, null, 2)),
        );
        const toggle = element("input");
        toggle.type = "checkbox";
        toggle.setAttribute("role", "switch");
        toggle.setAttribute("aria-label", alias ? tool.name + " / " + alias.name : tool.name);
        toggle.dataset.tool = tool.name;
        toggle.checked = tools.isEnabled(tool.name);
        toggle.onchange = () => {
          tools.setEnabled(tool.name, toggle.checked);
          if (tool.name === "run_python") {
            if (!toggle.checked) python.stop();
            config.pythonEnabled = toggle.checked;
            controls.pythonEnabled.value = String(toggle.checked);
            pythonButtons();
            updateGroups();
            renderExamples();
          }
          saveSettings();
          showAccess();
          lastRoute = null;
          updateToolCount();
          if (external.includes(tool)) publishWebTools();
        };
        row.append(details, toggle);
        catalog.append(row);
      }
    }
    addRows(local);
    if (webOnly.length) {
      catalog.append(element("h4", tr("WebMCP only", "Только WebMCP")));
      addRows(webOnly);
    }
  }

  let elapsedTimer;
  function showActivity() {
    const activity = q("Activity");
    activity.hidden = !busy;
    if (busy && !elapsedTimer) {
      // Continuous compositor animations compete with WebGPU on some Chrome drivers.
      const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
      const start = performance.now();
      let frame = 0;
      const tick = () => {
        const icon = reduced.matches ? "" : frames[frame++ % frames.length] + " ";
        const text = icon + Math.floor((performance.now() - start) / 1000) + tr(" s", " с");
        if (activity.textContent !== text) activity.textContent = text;
      };
      tick();
      elapsedTimer = setInterval(tick, config.protocol === "minicpm" ? 500 : 100);
    } else if (!busy && elapsedTimer) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
      activity.textContent = "";
    }
  }

  function update() {
    refreshLevel();
    showPendingProvider();
    updateMeter();
    q("Plan").hidden = config.provider !== "chatgpt" || !chatGPT.connected();
    updateToolCount();
    mode.title = q("Hint").textContent = hints[mode.selectedIndex];
    const unloaded = config.protocol === "minicpm" && !mini.ready();
    eject.hidden = config.protocol !== "minicpm" || !mini.ready();
    eject.disabled = !!busy;
    idle(!busy && !eject.hidden ? config.miniRuntime?.idle : 0);
    eject.title = tr("Unload WebGPU model from memory", "Выгрузить модель WebGPU из памяти");
    eject.setAttribute("aria-label", eject.title);
    if (config.protocol === "minicpm" || statsModel !== statsKey()) statsModel = null;
    if (unloaded || (config.protocol !== "minicpm" && statsModel !== statsKey())) q("GpuStats").hidden = true;
    const modelName = config.protocol === "minicpm" ? browserModels[config.model].label : config.model;
    const activeModelLabel = q("ActiveModel");
    activeModelLabel.textContent = activeModelLabel.title = modelName || "";
    activeModelLabel.hidden = !modelName;
    q("Intro").textContent = unloaded
      ? tr("Load the model in settings · ", "Загрузите модель в настройках · ") + browserModels[config.model].label
      : config.model
      ? providerChoices[config.provider].name + " · " + config.model + " · " + contextLabel()
      : tr("Choose a model to get started.", "Для начала укажите модель.");
    renderCatalog();
    const send = q("Send");
    const label = busy
      ? tr("Stop", "Стоп")
      : config.model ? tr("Send", "Отправить") : tr("Set up", "Настроить");
    send.setAttribute("aria-label", label);
    const enter = sendKey() === "enter";
    send.title = !busy && config.model ? label + (enter ? " (Enter)" : " (Ctrl+Enter)") : label;
    if (busy) send.removeAttribute("aria-keyshortcuts");
    else send.setAttribute("aria-keyshortcuts", enter ? "Enter" : "Control+Enter");
    send.classList.toggle("ai-stop", !!busy);
    if (busy || config.model) send.innerHTML = icon(busy ? "stop" : "send");
    else send.textContent = label;
    mode.disabled = !!busy;
    q("Sessions").disabled = q("Setup").disabled = q("New").disabled = q("Tools").disabled = !!busy || q("Sections").inert;
    q("Earlier").disabled = !!busy;
    showActivity();
    stream.setAttribute("aria-busy", String(!!busy));
    if (busy) commands.close();
    prompt.disabled = !!busy;
    for (const button of stream.querySelectorAll(".ai-read, .ai-message-action")) button.disabled = !!busy;
    for (const editor of stream.querySelectorAll(".ai-message-editor")) editor.inert = !!busy;
    refresh();
  }
  const earlier = q("Earlier");
  const pageSize = 100;
  let visibleFrom = 0, replay;
  function append(node, stick = true) {
    if (replay) return replay.append(node);
    welcome.hidden = true;
    q("SaveChat").disabled = false;
    if (node.parentElement !== stream) stream.append(node);
    while (transcript.entries.length - visibleFrom > pageSize) {
      earlier.nextElementSibling.remove();
      visibleFrom++;
    }
    earlier.hidden = !visibleFrom;
    if (stick) stream.scrollTop = stream.scrollHeight;
  }
  // Build history off screen without executing tools or making model requests.
  function prependHistory() {
    const end = visibleFrom;
    visibleFrom = Math.max(0, end - pageSize);
    replay = document.createDocumentFragment();
    try {
      for (const entry of transcript.entries.slice(visibleFrom, end)) {
        if (entry.role) displayMessage(entry);
        else if (entry.output === undefined) append(element("small", entry.name + " …"));
        else displayReport(entry)(entry.output, entry.failed);
      }
      earlier.after(replay);
      earlier.hidden = !visibleFrom;
    } finally {
      replay = null;
    }
  }
  earlier.onclick = () => {
    const height = stream.scrollHeight, top = stream.scrollTop;
    prependHistory();
    stream.scrollTop = top + stream.scrollHeight - height;
  };
  function displayMessage(entry) {
    const { role, text, count, ms } = entry;
    if (role === "thinking") {
      const card = thinkingCard(tr, text, ms);
      card.hidden = !config.showThinking;
      append(card);
    } else if (role === "summary") {
      const card = element("details", undefined, "ai-call ai-summary");
      card.append(element("summary", tr("Messages summarized · ", "Сжато сообщений · ") + count), chatMessage(text));
      append(card);
    } else {
      const cls = { user: "ai-user", notice: "ai-notice", error: "down" }[role];
      const assistant = role === "reply" || role === "intermediate";
      const block = chatMessage(text, cls, role === "user" || assistant, undefined, assistant);
      if (role === "user") messageActions(block, entry, resend, !!busy, sendKey);
      append(block);
    }
  }
  function appendMessage(role, text, count) {
    transcript.message(role, text, count);
    displayMessage(transcript.entries.at(-1));
  }
  function searchLink(title, url) {
    const link = element("a", title + " ↗");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }
  function webButton(label, name, args, cls = "") {
    const button = element("button", label, "btn small ai-read " + cls);
    button.disabled = !!busy;
    button.title = args.url || args.query;
    button.onclick = () => directWeb(name, args);
    return button;
  }
  function tableView(row, out, actions) {
    if (!out.table) {
      row.append(element("p", tr("No HTML tables found.", "На странице нет HTML-таблиц.")));
      return;
    }
    const selected = out.tables[out.table - 1];
    const select = element("select", undefined, "in ai-table-select ai-read");
    select.setAttribute("aria-label", tr("Table", "Таблица"));
    for (const entry of out.tables) {
      const label = entry.caption || tr("Table ", "Таблица ") + entry.index;
      select.add(new Option(label + " · " + entry.rows + " × " + entry.columns, entry.index));
    }
    select.value = String(out.table);
    select.disabled = !!busy;
    select.onchange = () => {
      const table = +select.value;
      select.value = String(out.table);
      directWeb("extract_tables", { url: out.url, table });
    };
    const wrap = element("div", undefined, "ai-grid-scroll");
    const table = element("table");
    for (const [i, values] of [out.columns, ...out.rows].entries()) {
      const line = element("tr");
      for (const value of values) line.append(element(i ? "td" : "th", value));
      table.append(line);
    }
    wrap.append(table);
    row.append(select, copyBar("Table", () => tableText(table)), wrap);
    if (out.rows.length)
      row.append(
        element(
          "small",
          tr("Rows ", "Строки ") +
            (out.offset + 1) +
            "–" +
            (out.offset + out.rows.length) +
            " / " +
            selected.rows,
        ),
      );
    if (selected.truncated)
      row.append(
        element(
          "small",
          tr("Large table or cell text truncated.", "Большая таблица или содержимое ячеек сокращены."),
        ),
      );
    if (out.nextOffset !== null)
      actions.append(
        webButton(tr("More rows", "Ещё строки"), "extract_tables", {
          url: out.url,
          table: out.table,
          offset: out.nextOffset,
        }),
      );
  }
  function webReport(entry) {
    const { name, args } = entry;
    const row = element("details", undefined, "ai-call ai-search");
    const search = name === "web_search";
    const tables = name === "extract_tables";
    const label = search ? "DuckDuckGo" : tables ? tr("Tables", "Таблицы") : "Web Fetch";
    const summary = element("summary", label + " · " + (search ? args.query : args.url) + " …");
    row.append(summary);
    append(row);
    return (out, error) => {
      summary.textContent =
        (error ? "× " : "✓ ") + label + " · " +
        (search ? args.query : error ? args.url : new URL(out.url).hostname);
      if (error) summary.classList.add("down");
      messageActions(row, entry, resend, !!busy, sendKey);
      const actions = element("div", undefined, "ai-row ai-web-actions");
      if (error) {
        const message = out.message || out.error;
        const details = out.message
          ? [
            out.error,
            out.status && "HTTP " + out.status,
            out.attempts && tr("Attempts ", "Попыток ") + out.attempts,
            out.retryAfter && tr("Wait ", "Подождите ") + out.retryAfter + tr(" s", " с"),
          ].filter(Boolean).join(" · ")
          : "";
        row.append(
          copyBar("Error", () => [message, details].filter(Boolean).join("\n")),
          element("p", message, "down"),
        );
        if (details) row.append(element("small", details));
      } else {
        const stamp =
          (out.cached ? tr("Cached", "Из кеша") : tr("Loaded", "Загружено")) +
          " · " +
          new Date(out.timestamp).toLocaleTimeString();
        row.append(
          element("small", stamp + (search ? " · " + tr("Page ", "Стр. ") + out.page : ""), "ai-stamp"),
        );
        if (search) {
          if (!out.count) row.append(element("p", tr("No results", "Ничего не найдено")));
          for (const { title, url, snippet } of out.results) {
            const item = element("div", undefined, "ai-search-result");
            const source = element("div", undefined, "ai-row");
            source.append(element("small", new URL(url).hostname), element("span", undefined, "spacer"));
            item.append(copyButton("Search result", () =>
              [title, url, snippet].filter(Boolean).join("\n")));
            if (pageURL(url)) source.append(webButton(tr("Read", "Читать"), "web_fetch", { url }));
            item.append(searchLink(title, url), source, element("p", snippet));
            row.append(item);
          }
          if (out.warning) row.append(element("p", out.warning.message, "down"));
          if (out.nextPage)
            actions.append(
              webButton(
                tr("Show more", "Показать ещё"),
                name,
                { query: out.query, limit: out.limit, ...out.filters, page: out.nextPage },
                "ai-next",
              ),
            );
        } else {
          row.append(searchLink(out.title || out.url, out.url));
          if (tables) tableView(row, out, actions);
          else {
            row.append(
              element(
                "small",
                out.offset + 1 + "–" + (out.offset + out.text.length) + " / " + out.totalChars,
              ),
            );
            appendOutput(row, "Page text", out.text);
            if (out.nextOffset !== null)
              actions.append(
                webButton(
                  tr("Read more", "Читать дальше"),
                  name,
                  { url: out.url, offset: out.nextOffset },
                  "ai-next",
                ),
              );
            if (out.tables.length)
              actions.append(
                webButton(
                  tr("Tables", "Таблицы") + " · " + out.tables.length,
                  "extract_tables",
                  { url: out.url },
                  "ai-tables",
                ),
              );
          }
        }
        actions.append(
          webButton(tr("Refresh", "Обновить"), name, { ...args, refresh: true }, "ai-refresh"),
        );
        row.append(actions);
      }
      if (search && !out.error?.startsWith("Permission denied") && !busy?.signal.aborted)
        row.append(
          searchLink(
            tr("Open in DuckDuckGo", "Открыть в DuckDuckGo"),
            out.link || "https://duckduckgo.com/?" + new URLSearchParams({ q: args.query }),
          ),
        );
      if (row.isConnected) row.scrollIntoView({ block: "nearest" });
    };
  }
  function sandboxReport(entry, language = "JavaScript") {
    const { args, origin } = entry;
    const row = element("details", undefined, "ai-call ai-sandbox");
    const summary = element("summary", language + " · " + origin + " …");
    row.open = origin === "/python";
    const info = element("small");
    info.textContent = sandboxInfo(language === "Python" ? { ...args, timeout_ms: config.pythonTimeout * 1000 } : args);
    row.append(summary, info);
    appendOutput(row, language, args.code, "ai-js-code");
    append(row);
    return (out, error) => {
      const failed = error || out.isError;
      summary.textContent = (failed ? "× " : "✓ ") + language + " · " + origin;
      if (failed) summary.classList.add("down");
      messageActions(row, entry, resend, !!busy, sendKey);
      if (out.barCount !== undefined) info.textContent = sandboxInfo(args, out.barCount);
      appendOutput(
        row, failed ? "Error" : "Output",
        out.content ?? out.error, failed ? "ai-js-output down" : "ai-js-output",
      );
      if (language === "Python" && out.image) {
        const plot = element("img");
        plot.alt = tr("Python plot", "График Python");
        plot.src = out.image;
        row.append(plot);
      }
      if (row.isConnected) stream.scrollTop = stream.scrollHeight;
    };
  }
  function report(event) {
    const owner = transcript;
    const finishTool = transcript.tool(event);
    const display = displayReport(owner.entries.at(-1));
    return (out, error) => {
      finishTool(out, error);
      display(out, error);
      if (event.origin === "WebMCP" && owner === transcript && !busy) {
        sessions.record(transcript.entries, conversation, event.chart);
        sessions.render();
      }
    };
  }
  function displayReport(entry) {
    const { name, args, origin } = entry;
    if (busy && origin === "AI") setStatus(q("State"), () => tr("Tool · ", "Инструмент · ") + name);
    if (name === "run_javascript") return sandboxReport(entry);
    if (name === "run_python") return sandboxReport(entry, "Python");
    if (["web_search", "web_fetch", "extract_tables"].includes(name)) return webReport(entry);
    const row = element("details", undefined, "ai-call");
    const summary = element("summary", origin + " · " + name + " …");
    row.append(summary);
    appendOutput(row, "Arguments", applyTokenLimit(args));
    append(row);
    return (out, error) => {
      summary.textContent = (error ? "× " : "✓ ") + origin + " · " + name;
      if (error) summary.classList.add("down");
      if (out?.image) {
        const img = element("img");
        img.src = out.image;
        if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined")
          row.append(copyBar("Chart", () => img));
        row.append(img);
      } else appendOutput(row, error ? "Error" : "Result", applyTokenLimit(out));
    };
  }
  const sessions = attachSessions(q, {
    autosave: () => config.saveHistory !== false,
    activate,
    locked: () => !!busy || screen !== "chat",
    target: () => ({
      model: config.model,
      address: config.protocol === "minicpm" ? "WebGPU" : config.base,
      target: JSON.stringify([config.provider, config.protocol, config.base, config.model]),
    }),
    confirm: (title, text, label) => confirmAction([element("h3", title), element("p", text)],
      undefined, label, tr("Cancel", "Отмена")),
  }, restored);
  function activate(session) {
    statsModel = lastPrompt = null;
    if (config.protocol !== "minicpm") q("GpuStats").hidden = true;
    revokeAccess("AI");
    client.clear();
    transcript = chatTranscript(session?.entries);
    q("SaveChat").disabled = !transcript.entries.length;
    lastRoute = null;
    conversation = restoreConversation(session);
    if (session && modes.includes(session.mode)) mode.value = session.mode;
    q("CallCount").hidden = true;
    stream.replaceChildren(welcome, earlier);
    visibleFrom = transcript.entries.length;
    welcome.hidden = visibleFrom > 0;
    const first = welcome.querySelector("details");
    if (first) first.open = true;
    stream.scrollTop = 0;
    setPrompt(session?.draft || "");
    q("State").textContent = "";
    prependHistory();
    show("chat");
    update();
  }
  q("New").onclick = sessions.newChat;
  q("Setup").onclick = () => {
    if (screen === "config") {
      show("chat");
      update();
    } else {
      if (config.protocol === "minicpm" && !mini.ready()) controls.provider.closest("details").open = true;
      show("config");
    }
  };
  q("RouterBadge").onclick = () => {
    show("config");
    controls.toolRouter.closest("details").open = true;
    controls.toolRouter.focus();
    controls.toolRouter.scrollIntoView({ block: "nearest" });
  };
  q("Tools").onclick = () => show(screen === "tools" ? "chat" : "tools");
  mode.onchange = () => {
    lastRoute = null;
    if (!welcome.hidden) q("State").textContent = "";
    update();
  };
  const read = () => {
    const data = Object.fromEntries(new FormData(form));
    const base = mini.selected() ? "" : modelBase(data.base.trim(), data.provider);
    const key = data.key?.trim() || "";
    if (key && needsConsent(base) && approvedBase !== base)
      throw Error(tr("Allow sending the key over HTTP only on a trusted LAN, or use HTTPS.",
        "Разрешите передачу ключа по HTTP только в доверенной сети или используйте HTTPS."));
    const chatgpt = chatGPT.selected() ? chatModel.read() : null;
    // Keep browser-specific settings separate from all server profiles.
    for (const name of Object.keys(miniDefaults)) {
      const field = controls.namedItem(name);
      if (!field || field.disabled) data[name] = config[name] ?? "";
      else if (field.type === "checkbox") data[name] = String(field.checked);
    }
    return activeModel({
      ...data,
      miniRuntime: mini.selected() ? mini.runtime() : config.miniRuntime,
      samplingProfiles: sampler.read(),
      ...readWebSettings(data),
      ...guardSettings(data),
      rolePrompts: promptEditor.read(),
      ...(chatgpt && { chatgpt }),
      supportsImages: chatgpt ? imageSupport(chatgpt) : String(data.supportsImages) === "true",
      jsNetwork: networkConfirmed && data.jsNetwork === "true",
      saveHistory: data.saveHistory === "true",
      pythonEnabled: data.pythonEnabled === "true",
      pythonTimeout: +data.pythonTimeout,
      jsDomains: controls.jsDomains.disabled
        ? config.jsDomains
        : trustedHosts(data.jsDomains).join(", "),
      base, key,
      model: data.model?.trim() || "",
      steps: +controls.steps.value,
      candleLimit: +controls.candleLimit.value,
      showThinking: controls.showThinking.value === "true",
      autoCompact: controls.autoCompact.value === "true",
      compactPercent: +controls.compactPercent.value,
      summaryTokens: +controls.summaryTokens.value,
      keepMessages: +controls.keepMessages.value,
      ...(!chatgpt && { contextK: +data.contextK }),
      maxTokens: +data.maxTokens,
      miniContextK: +data.miniContextK,
      miniMaxTokens: +data.miniMaxTokens,
    });
  };
  q("Test").onclick = async () => {
    testing?.abort();
    modelPicker.setModels([]);
    const ctrl = (testing = new AbortController());
    const timer = setTimeout(() => ctrl.abort(), controls.provider.value === "local" ? 12000 : 25000);
    setStatus(q("Status"), () => tr("Checking…", "Проверка…"));
    try {
      const options = read();
      const route = modelRoute(options, null);
      const result = await request(options, null, ctrl.signal);
      if (ctrl !== testing) return;
      const models = (result.data || result.models || []).filter(item =>
        options.provider !== "chatgpt" || !item.visibility || item.visibility === "list");
      const ids = [...new Set(models.map(item =>
        item.slug || item.id || item.name?.replace(/^models\//, "")).filter(id => typeof id === "string" && id))];
      if (!ids.length) throw new Error(tr("No models returned. Enter a model ID manually.", "Список пуст. Введите имя модели вручную."));
      // Keep edits made during the request and preserve a working short local alias.
      // Explicit picks always use the full ID returned by the server.
      const unchanged = controls.model.value.trim() === options.model;
      const alias = options.provider === "local" && options.model === localModel &&
        ids.some(id => id.startsWith(localModel + "-"));
      if (unchanged && !alias && !ids.includes(options.model)) controls.model.value = ids[0];
      if (options.provider === "chatgpt") chatModel.setModels(models);
      modelPicker.setModels(ids, unchanged && document.activeElement === q("Test"),
        new Map(models.filter(m => m.slug && m.display_name).map(m => [m.slug, m.display_name])));
      updateGroups();
      sampler.refresh();
      const count = ids.length;
      setStatus(q("Status"), () => tr("Models: ", "Моделей: ") + count + (route.local ? " · Proxy" : " · Direct"));
    } catch (e) {
      if (ctrl === testing && chatGPT.selected()) chatGPT.check();
      if (ctrl === testing)
        q("Status").textContent = ctrl.signal.aborted
          ? tr("Connection timed out", "Время ожидания истекло")
          : e.message;
    } finally {
      clearTimeout(timer);
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (mini.cancel()) return;
    const nextCollection = collectionEditor.read();
    if (!nextCollection) return;
    // Reveal the first invalid field before invoking the browser's validation UI.
    const invalid = form.querySelector("input:invalid, select:invalid");
    if (invalid) {
      invalid.closest(".ai-section").open = true;
      invalid.closest("details").open = true;
      invalid.focus();
      invalid.reportValidity();
      return;
    }
    try {
      const next = read();
      if (mini.selected()) { idle(0); await mini.load(); }
      else {
        modelRoute(next, null);
        if (chatGPT.selected() && (!chatGPT.connected() || !next.model))
          throw Error(tr("Sign in with ChatGPT and choose a model.", "Войдите через ChatGPT и выберите модель."));
        mini.unload();
      }
      if (
        config.provider !== next.provider ||
        config.protocol !== next.protocol ||
        config.base !== next.base ||
        config.model !== next.model ||
        (config.key || "") !== next.key
      ) {
        const draft = prompt.value;
        sessions.newChat();
        setPrompt(draft);
      }
      if (contextCapacity(config) !== contextCapacity(next)) conversation.usage = 0;
      if (Object.keys(webDefaults).some((k) => config[k] !== next[k])) client.clear();
      if (config.jsNetwork !== next.jsNetwork || config.jsDomains !== next.jsDomains) {
        revokeAccess(undefined, "run_javascript");
        networkAccess.abort();
        networkAccess = new AbortController();
      }
      if (config.pythonEnabled !== next.pythonEnabled || config.pythonExtra !== next.pythonExtra ||
          config.pythonTimeout !== next.pythonTimeout) {
        if (!next.pythonEnabled) python.stop();
        revokeAccess(undefined, "run_python");
        tools.setEnabled("run_python", next.pythonEnabled);
      }
      if (config.candleLimit !== next.candleLimit || config.pythonEnabled !== next.pythonEnabled) {
        tools.setCandleLimit(next.candleLimit);
        // WebMCP clients may keep a copy of the input schema from registration.
        if (registration && !registration.signal.aborted) publishWebTools();
      }
      for (const [id, draft] of drafts) {
        try {
          profiles[id] = { ...profileOf(draft), base: modelBase(draft.base, id) };
        } catch { /* Do not persist incomplete addresses or credentials in URLs. */ }
      }
      if (!mini.selected()) profiles[next.provider] = profileOf(next);
      else miniProfiles = mini.profiles();
      lastRoute = null;
      config = next;
      for (const card of stream.querySelectorAll(".ai-thinking")) card.hidden = !config.showThinking;
      sessions.render();
      collection = nextCollection;
      renderExamples();
      promptEditor.saved(config.rolePrompts);
      saveSettings();
      show("chat");
      update();
    } catch (e) {
      controls.base.closest("details").open = true;
      if (mini.selected()) { update(); return mini.error(e); }
      controls.base.focus();
      q("Status").textContent = e.message;
    }
  };
  web.disabled = !modelContext()?.registerTool;
  let registeredCount = 0;
  function webStatus() {
    q("WebInfo").textContent = web.disabled
      ? tr(
        "WebMCP unavailable in this browser. Built-in chat works independently.",
        "В этом браузере WebMCP недоступен. Чат работает независимо.",
      )
      : registeredCount ? tr("Registered: ", "Зарегистрировано: ") + registeredCount : "";
  }
  webStatus();
  web.onchange = () => {
    revokeAccess("WebMCP");
    return publishWebTools();
  };
  async function publishWebTools() {
    registration?.abort();
    q("WebBadge").hidden = true;
    registeredCount = 0;
    webStatus();
    if (web.value === "chat") return;
    const ctrl = (registration = new AbortController());
    try {
      const count = await registerWebMCP(tools, web.value, ctrl);
      if (!ctrl.signal.aborted) {
        registeredCount = count;
        webStatus();
        q("WebBadge").hidden = false;
      }
    } catch (e) {
      if (ctrl === registration) {
        web.value = "chat";
        revokeAccess("WebMCP");
        if (screen === "tools") renderCatalog();
        updateGroups();
        q("WebInfo").textContent = e.message;
      }
    }
  }
  window.addEventListener("pagehide", () => {
    revokeAccess("AI");
    busy?.abort();
    testing?.abort();
    web.value = "chat";
    web.onchange();
  });
  function renderExamples() {
    const groups = Array.from(welcome.querySelectorAll("details"));
    const open = groups.find(group => group.open)?.dataset.group;
    for (const group of groups) group.remove();
    for (const { id, title, glyph, items } of visibleGroups(collection)) {
      const group = element("details", undefined, "ai-section");
      group.dataset.group = id;
      group.setAttribute("name", "ai-examples");
      const header = element("summary");
      const badge = element("span", undefined, "ai-section-icon");
      badge.innerHTML = icon(glyph);
      header.append(badge, element("b", title), element("small", items.length));
      header.insertAdjacentHTML("beforeend", icon("chevron-down"));
      group.append(header);
      if (id === "python" && !config.pythonEnabled) {
        const notice = element("div", undefined, "ai-row ai-python-notice");
        const setup = element("button", tr("Buddy settings", "Настройки напарника"), "btn small");
        setup.type = "button";
        setup.onclick = () => {
          show("config");
          controls.pythonEnabled.closest("details").open = true;
          controls.pythonEnabled.focus();
        };
        notice.append(element("small", tr("Python is off", "Python выключен")), setup);
        group.append(notice);
      }
      for (const { text, original, mode: required } of items) {
        const button = element("button", text.trim().split("\n", 1)[0], "ai-chip");
        button.type = "button";
        const index = modes.indexOf(required);
        const builtin = text === original?.text && required === original.mode;
        if (builtin) {
          button.replaceChildren(element("span", button.textContent), element("small", labels[index], "ai-chip-role"));
        }
        button.onclick = () => {
          if (builtin && needsMode(mode.value, required)) {
            mode.value = required;
            mode.onchange();
          }
          setStatus(q("State"), () => {
            if (!builtin)
              return needsMode(mode.value, required) ? tr("Suggested mode · ", "Подходящий режим · ") + labels[index] : "";
            const missing = original.tools.filter(name => !tools.isEnabled(name));
            if (missing.length)
              return tr("Enable in Tools · ", "Включите в «Функции» · ") + missing.join(", ");
            if (original.tools.some(isDrawingTool) && !tools.hasSession("drawings", "AI")) return labels[mode.selectedIndex] +
              tr(" · Allow once or for this chat", " · Можно разрешить один раз или на весь чат");
            return required === "agent" || required === "developer" ? labels[mode.selectedIndex] : "";
          });
          setPrompt(text.trim());
          prompt.focus();
        };
        group.append(button);
      }
      group.ontoggle = () => {
        if (group.open && document.activeElement === header)
          group.scrollIntoView({ block: "nearest" });
      };
      welcome.append(group);
    }
    const next = Array.from(welcome.querySelectorAll("details"));
    if (next.length && (open || !groups.length))
      (next.find(group => group.dataset.group === open) || next[0]).open = true;
  }
  renderExamples();
  q("Send").onclick = (e) => {
    if (busy || (!config.model && !prompt.value.trimStart().startsWith("/"))) {
      e.preventDefault();
      if (busy) busy.abort();
      else show("config");
    }
  };
  async function compact(nextPrompt = "", state = conversation, commit) {
    const count = compactCount(state, config, nextPrompt);
    if (!count) return;
    setStatus(q("State"), () => tr("Summarizing conversation…", "Сжатие диалога…"));
    const result = await compactConversation({
      state,
      send: config.protocol === "minicpm" ? mini.send : sendApi,
      config,
      prompt: nextPrompt,
      signal: busy.signal,
    });
    busy.signal.throwIfAborted();
    commit?.();
    conversation = result;
    lastRoute = null;
    appendMessage("summary", result.summary, count);
    updateMeter();
  }
  function finish(chart) {
    liveContext = null;
    sessions.record(transcript.entries, conversation, chart);
    busy = null;
    q("State").textContent = "";
    update();
    if (root.isConnected && screen === "chat") prompt.focus();
  }
  function compactError(e) {
    const reason = busy.signal.aborted ? tr("Stopped", "Остановлено") : e.message;
    appendMessage("error", tr("Compression failed. History preserved. ", "Сжатие не выполнено. История сохранена. ") +
      reason);
  }
  async function directWeb(name, args, command = "", retry) {
    if (busy) return;
    const chart = chartLabel();
    const search = name === "web_search";
    busy = new AbortController();
    if (retry) retry.commit();
    else if (command) setPrompt("");
    update();
    q("State").textContent = search
      ? tr("Searching DuckDuckGo…", "Поиск в DuckDuckGo…")
      : tr("Reading page…", "Чтение страницы…");
    const done = report({ name, args, origin: "/", command });
    try {
      const result = search
        ? await webSearch(api, args, busy.signal, client)
        : name === "extract_tables"
          ? await extractTables(api, args, busy.signal, client)
          : await webFetch(api, args, busy.signal, client);
      done(result);
    } catch (e) {
      done(e.web ?? { error: busy.signal.aborted ? tr("Stopped", "Остановлено") : e.message }, true);
      if (command && !retry) setPrompt(command);
    } finally {
      finish(chart);
    }
  }
  async function runCommand(text, retry) {
    commands.close();
    const state = q("State");
    const [name, level, extra] = text.toLowerCase().split(/\s+/);
    if (name === "/js" || name === "/python") {
      const py = name === "/python";
      if (py && !tools.isEnabled("run_python")) {
        state.textContent = tr("Enable Python in Buddy settings first.", "Включите Python в настройках напарника.");
        return;
      }
      const input = text.slice(name.length).trim();
      if (!input) return commands.startCommand(name);
      const match = input.match(/^--bars=(\d+)\s+([\s\S]+)$/);
      if (input.startsWith("--bars") && !match) {
        state.textContent = py ? "/python --bars=100 print(df.tail())" : "/js --bars=20 return bars.at(-1).close;";
        return;
      }
      const args = { code: match ? match[2] : input, barCount: match ? Number(match[1]) : 0 };
      const network = !py && sandboxNetwork(app.active);
      const chart = chartLabel();
      if (py) args.timeout_ms = config.pythonTimeout * 1000;
      if (network) args.timeout_ms = 30000;
      busy = new AbortController();
      if (retry) retry.commit();
      else setPrompt("");
      state.textContent = py ? tr("Running Python…", "Выполнение Python…") : tr("Running JavaScript…", "Выполнение JavaScript…");
      update();
      const done = report({ name: py ? "run_python" : "run_javascript", args, origin: name, command: text });
      try {
        let out;
        if (py) {
          if (args.barCount > config.candleLimit) throw new Error(tr("Candle limit · ", "Лимит свечей · ") + config.candleLimit);
          const data = args.barCount ? await readCandles(app.active, {}, args.barCount, busy.signal) : null;
          out = await runPython(pythonInput(args, data, config.candleLimit), busy.signal);
        } else out = await runJavascript(args, app.active, busy.signal, network);
        done(out);
        if (out.isError && !retry) setPrompt(text);
      } catch (e) {
        done({ error: busy.signal.aborted ? tr("Stopped", "Остановлено") : e.message }, true);
        if (!retry) setPrompt(text);
      } finally {
        finish(chart);
      }
      return;
    }
    if (name === "/search" || name === "/fetch" || name === "/tables") {
      const query = text.slice(name.length).trim();
      if (!query) return commands.startCommand(name);
      if (name === "/fetch") return directWeb("web_fetch", { url: query }, text, retry);
      if (name === "/tables") return directWeb("extract_tables", { url: query }, text, retry);
      if (query.length > queryLimit) {
        state.textContent = tr(
          "Search query limit is 300 characters.",
          "Максимум 300 символов в поисковом запросе.",
        );
        return;
      }
      return directWeb("web_search", { query }, text, retry);
    }
    if (name === "/reasoning") {
      if (!level) return commands.openLevels();
      const gpu = config.protocol === "minicpm";
      const entry = browserModels[config.miniModel];
      const choice = gpu && entry.efforts && level === "on" ? entry.effort
        : gpu && entry.efforts && level === "off" ? (entry.effortOff ?? "none") : level;
      if (extra || !(gpu ? gpuLevels().includes(choice) : level === "server" || allowedReasoning(config).includes(level))) {
        state.textContent = tr("Choose a level with /reasoning", "Выберите уровень через /reasoning");
        return;
      }
      state.textContent = "";
      changeLevel(choice);
      setPrompt("");
      return;
    }
    if (name !== "/compress" || level) {
      state.textContent =
        tr("Available commands", "Доступные команды") +
        " · /compress · /reasoning · /search · /fetch · /tables · /js · /python";
      return;
    }
    setPrompt("");
    if (!compactCount(conversation, config)) {
      state.textContent = tr("No older messages to summarize.", "Пока нечего сжимать.");
      if (conversation.history.length) {
        state.textContent += tr(" Keep messages · ", " Оставить сообщений · ") + config.keepMessages;
      }
      return;
    }
    if (requireSetup()) return show("config");
    busy = new AbortController();
    update();
    try {
      await compact();
    } catch (e) {
      compactError(e);
    } finally {
      finish();
    }
  }
  async function resend(entry, text) {
    if (busy || !text || screen !== "chat") return;
    const owner = transcript;
    const entries = owner.entries;
    const index = entries.indexOf(entry);
    const length = entries.length;
    const command = originalCommand(entry);
    if (index < 0 || (!command && entry.role !== "user")) return;
    if (entries.some(item => !item.role && item.output === undefined)) {
      q("State").textContent = tr("Wait for tools to finish.", "Дождитесь завершения вызовов инструментов.");
      return;
    }
    const warnings = [];
    if (index < length - 1)
      warnings.push(element("p", tr(
        "All later messages and tool results will be removed from this chat. Actions already performed cannot be undone.",
        "Из чата будут удалены все последующие сообщения и результаты вызовов инструментов. Уже выполненные действия сохранятся.",
      )));
    if (command) warnings.push(element("pre", text));
    if (warnings.length && !await confirmAction([
      element("h3", tr("Resend request?", "Отправить запрос повторно?")), ...warnings,
    ], undefined, tr("Resend", "Повторить"), tr("Cancel", "Отмена"))) return;
    if (busy || screen !== "chat" || owner !== transcript || length !== entries.length || entries[index] !== entry) return;
    const prefix = entries.slice(0, index);
    const state = conversationBefore(prefix);
    const failed = command ? entry.failed && index === length - 1 :
      entries.at(-1)?.role === "error" && !entries.slice(index + 1).some(e => e.role === "user" || e.role === "reply");
    const retry = {
      state, prefix,
      commit() {
        entries.length = index;
        conversation = state;
        lastRoute = null;
        stream.replaceChildren(welcome, earlier);
        visibleFrom = index;
        prependHistory();
        if (failed && prompt.value === (entry.command || entry.text)) setPrompt("");
        q("CallCount").hidden = true;
        updateMeter();
      },
    };
    if (command) return runCommand(text, retry);
    return sendMessage(text, retry);
  }
  q("Compose").onsubmit = (e) => {
    e.preventDefault();
    const text = prompt.value.trim();
    if (!text || busy) return;
    if (text.startsWith("/")) {
      q("CallCount").hidden = true;
      return runCommand(text);
    }
    return sendMessage(text);
  };
  async function sendMessage(text, retry) {
    q("CallCount").hidden = true;
    if (requireSetup()) return show("config");
    // The active tab or timeframe can change while the model is replying.
    const chart = chartLabel();
    busy = new AbortController();
    update();
    let partial, paint;
    const trace = config.showThinking ? thinkingView(tr, card => {
      if (partial) stream.insertBefore(card, partial);
      else append(card);
    }, (card, text, ms) => {
      transcript.entries.push({ role: "thinking", text, ms });
      append(card, false);
    }) : null;
    function commitReply(role, reply) {
      clearTimeout(paint);
      paint = null;
      pending = "";
      if (partial?.isConnected) {
        const stick = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 48;
        transcript.message(role, reply);
        partial.classList.remove("ai-streaming");
        append(chatMessage(reply, "", true, partial, true), stick);
        partial = null;
      } else appendMessage(role, reply);
    }
    function preview(chunk) {
      if (chunk === null) {
        clearTimeout(paint);
        partial?.remove();
        partial = paint = null;
        pending = "";
        return;
      }
      if (!partial) {
        partial = element("div", "", "ai-msg ai-streaming");
        append(partial);
        setStatus(q("State"), () => tr("Receiving reply…", "Получаю ответ…"));
      }
      pending += chunk;
      if (!paint)
        paint = setTimeout(
          () => {
            paint = null;
            const stick = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 48;
            renderMarkdown(partial, pending, decorateMarkdown);
            if (stick) stream.scrollTop = stream.scrollHeight;
          },
          pending.length > 8000 ? 180 : 60,
        );
    }
    try {
      const previous = retry?.state ?? conversation;
      const recovery = resumeInterrupted(previous, retry?.prefix ?? transcript.entries, text);
      const state = recovery?.state ?? previous;
      // Do not discard the old answer if preparing the replacement context fails.
      if (shouldCompact(state, config, text)) {
        try {
          await compact(text, state, retry?.commit);
        } catch (e) {
          compactError(e);
          return;
        }
      } else {
        retry?.commit();
        conversation = state;
      }
      if (!retry) setPrompt("");
      appendMessage("user", text);
      const turn = [...conversation.history, { role: "user", content: text }];
      let usage = 0, reasoning, replayTurn;
      const reply = await runAgent({
        onReasoning: (text, saved) => { reasoning = text; replayTurn = saved; },
        config: { ...config, mode: mode.value },
        send(options, body, signal, receive, activity) {
          const send = config.protocol === "minicpm" ? mini.send : sendApi;
          // Recalculate the prompt once per tool round or retry, excluding image bytes.
          let images = 0;
          const content = JSON.stringify([body.system, body.messages, body.tools], (key, value) => {
            if (value?.type === "image" || value?.type === "image_url") {
              images++;
              return "[image]";
            }
            return value;
          });
          const input = contextStats({ history: [{ content }] }, config);
          input.used += images * 1024;
          const sample = stats => {
            if (signal.aborted) return;
            liveContext = streamContext(input, stats);
            updateMeter();
          };
          sample({});
          return send(options, body, signal, receive, activity, sample);
        },
        history: turn,
        recoveredResults: recovery?.results,
        previousRoute: lastRoute,
        onRoute(names) { lastRoute = names; updateToolCount(); },
        summary: conversation.summary,
        tools,
        signal: busy.signal,
        preview,
        onIntermediate(content) {
          // A tool round is visible in the transcript but does not complete the user turn.
          const text = typeof content === "string" && content.trim() ? content : pending;
          if (text.trim()) commitReply("intermediate", text);
          else preview(null);
        },
        trace,
        notice: (message) => appendMessage("notice", message),
        confirmMoreCalls,
        callProgress: (used, limit) => {
          const counter = q("CallCount");
          counter.hidden = false;
          counter.classList.toggle("ai-full", used === limit);
          setStatus(counter, () => tr("Calls", "Вызовы") + " · " + used + "/" + limit);
        },
        progress: (used) => {
          if (used) usage = used;
          else setStatus(q("State"), () => config.protocol === "minicpm"
            ? tr("Generating… ", "Генерация… ") + browserModels[config.model].label
            : tr("Thinking… ", "Обработка… ") + config.model);
        },
      });
      const full = [...turn, { role: "assistant", content: reply }];
      if (reasoning || replayTurn) rememberReasoning(full.at(-1), config.model, reasoning, replayTurn);
      conversation = {
        summary: conversation.summary,
        usage,
        history: config.autoCompact
          ? full
          : recentHistory(full, contextCapacity(config), config.maxTokens, conversation.summary),
      };
      commitReply("reply", reply);
      updateMeter();
      // The completed turn is committed even if the separate summary request fails.
      if (shouldCompact(conversation, config)) {
        try {
          await compact();
        } catch (e) {
          compactError(e);
        }
      }
    } catch (e) {
      preview(null);
      if (e.partialAnswer) appendMessage("notice", tr("Partial answer", "Неполный ответ") + "\n\n" + e.partialAnswer);
      if (config.provider === "chatgpt" && !busy.signal.aborted) chatGPT.check();
      appendMessage("error", busy.signal.aborted ? tr("Stopped", "Остановлено") : e.message);
      if (!retry) setPrompt(text);
    } finally {
      finish(chart);
    }
  }
  sessions.resume();
  update();
  return {
    chatSnapshot() {
      if (busy || transcript.entries.some(entry => !entry.role && !Object.hasOwn(entry, "output")))
        throw new Error(tr("Wait for the current tool or reply to finish.", "Дождитесь завершения вызова или ответа в чате."));
      return sessions.snapshot();
    },
    translate() {
      translateLabels();
      sampler.refresh(true);
      sessions.render();
      translateModes();
      translateCopies(stream);
      for (const [node, { label, text }] of statusLabels) {
        if (node.textContent === text) setStatus(node, label);
        else statusLabels.delete(node);
      }
      renderExamples();
      showAccess();
      webStatus();
      showRoute();
      validateLimits();
      mini.refresh();
      chatGPT.refresh();
      chatModel.refresh();
      promptEditor.translate();
      collectionEditor.translate();
      pythonButtons();
      updateGroups();
      if (!q("Commands").hidden) commands.suggest();
      update();
    },
    mount(side) {
      side.replaceChildren(root);
      refresh();
      show(screen);
    },
    refresh,
  };
}
