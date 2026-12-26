import { $, icon } from "./ui.js";
import { t as translate } from "../i18n.js";

const files = { ru: "HowTo.md", en: "HowTo.en.md" };
let uiLanguage, guideLanguage;
// The guides share their section order. Text lengths and scroll offsets differ.
let readingPosition = { section: 0, progress: 0 };

export async function openHowTo(app, requestedLanguage, sectionIndex) {
  if (uiLanguage !== document.documentElement.lang) {
    uiLanguage = document.documentElement.lang;
    guideLanguage = uiLanguage === "ru" ? "ru" : "en";
  }
  const lang = requestedLanguage || guideLanguage;
  guideLanguage = lang;
  const filename = files[lang];
  const source = new URL("../../" + filename, import.meta.url);
  const t = (label) => translate(label, lang);
  const title = t("User guide");
  const search = t("Search the guide");
  const card = app.modal("HowTo · " + title, `
    <div class="guide" lang="${lang}">
      <div class="guide-tools">
        <label>${icon("search")}<input type="search" placeholder="${search}" aria-label="${search}" autocomplete="off"></label>
        <span class="guide-count" role="status"></span>
        <button class="btn" data-prev disabled title="${t("Previous match")}" aria-label="${t("Previous match")}">${icon("chevron-up")}</button>
        <button class="btn" data-next disabled title="${t("Next match")}" aria-label="${t("Next match")}">${icon("chevron-down")}</button>
        <a class="btn" download="${filename}" title="${t("Download Markdown")}" aria-label="${t("Download Markdown")}">${icon("download")}<span>${filename}</span></a>
      </div>
      <select class="in" aria-label="${t("Contents")}"></select>
      <nav aria-label="${t("Contents")}"></nav>
      <article tabindex="0" lang="${lang}" aria-label="${title}" aria-busy="true">${t("Loading…")}</article>
    </div>`);
  const header = $(".modal-head", card);
  header.lang = lang;
  const close = $("[data-close]", header);
  close.title = t("Close");
  close.insertAdjacentHTML("beforebegin", `
    <div class="guide-languages" role="group" aria-label="${t("Guide language")}">
      <button type="button" lang="ru" data-guide-lang="ru" aria-pressed="${lang === "ru"}" title="Русский">RU</button>
      <button type="button" lang="en" data-guide-lang="en" aria-pressed="${lang === "en"}" title="English">EN</button>
    </div>`);
  for (const button of header.querySelectorAll("[data-guide-lang]")) {
    button.onclick = () => {
      if (button.dataset.guideLang !== lang) openHowTo(app, button.dataset.guideLang);
    };
  }
  const root = $(".guide", card);
  const article = $("article", root);
  $("a", root).href = source.href;
  if (requestedLanguage) $('[aria-pressed="true"]', header).focus({ preventScroll: true });
  else if (matchMedia("(pointer: fine)").matches) $("input", root).focus({ preventScroll: true });
  try {
    const [response] = await Promise.all([fetch(source), import("../../vendor/markdown-it.min.js")]);
    if (!response.ok) throw new Error("HTTP " + response.status);
    const text = await response.text();
    if (!root.isConnected) return;
    if (!text.startsWith("# ")) throw new Error(filename);
    // The local guide contains plain Markdown and in-document links only.
    const md = globalThis.markdownit({ html: false, linkify: false }).disable("image");
    md.validateLink = (url) => url.startsWith("#");
    article.innerHTML = md.render(text);
    addContents(root, article, t);
    addSearch(root, article, t);
    if (sectionIndex != null)
      article.querySelectorAll("h1,h2,h3,h4,h5,h6")[sectionIndex]?.scrollIntoView({ block: "start" });
  } catch (e) {
    if (!root.isConnected) return;
    article.textContent = t("Could not open the guide") + " · " + filename + " · " + e.message + " ";
    const retry = document.createElement("button");
    retry.className = "btn";
    retry.textContent = t("Retry");
    retry.onclick = () => openHowTo(app, lang, sectionIndex);
    article.append(retry);
  } finally {
    article.removeAttribute("aria-busy");
  }
}

function addContents(root, article, t) {
  const nav = $("nav", root);
  const select = $("select", root);
  const headings = [...article.querySelectorAll("h1,h2")];
  const buttons = headings.map((heading, i) => {
    const text = heading.textContent;
    heading.id = "guide-" + text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-");
    const button = document.createElement("button");
    button.textContent = i ? text : t("Contents");
    button.onclick = () => heading.scrollIntoView({ block: "start" });
    nav.append(button);
    select.add(new Option(button.textContent, i));
    return button;
  });
  const credits = document.createElement("div");
  credits.className = "guide-credits";
  const ru = root.lang === "ru";
  for (const [file, label] of [
    ["LICENSE", ru ? "Лицензия EN" : "License EN"],
    ["LICENSE.ru.md", "RU"],
    ["LICENSE-MIT", "MIT"],
    ["NOTICE", ru ? "Авторы" : "Credits"],
  ]) {
    const link = document.createElement("a");
    link.href = new URL("../../" + file, import.meta.url);
    link.download = file;
    link.textContent = label;
    credits.append(link);
  }
  nav.append(credits);
  select.onchange = () => buttons[select.selectedIndex].click();
  article.onclick = (event) => {
    const link = event.target.closest("a[href]");
    if (!link) return;
    event.preventDefault();
    const id = "guide-" + decodeURIComponent(link.hash.slice(1));
    headings.find((h) => h.id === id)?.scrollIntoView({ block: "start" });
  };
  const start = (i) => i === 0 ? 0 : headings[i].offsetTop - 20;
  const height = (i) => (headings[i + 1] ? start(i + 1) : article.scrollHeight) - start(i);
  const section = Math.min(readingPosition.section, headings.length - 1);
  article.scrollTop = start(section) + readingPosition.progress * height(section);
  let active;
  function follow() {
    if (!root.isConnected) return;
    let index = 0;
    while (index + 1 < headings.length && start(index + 1) <= article.scrollTop + 1) index++;
    readingPosition = { section: index, progress: (article.scrollTop - start(index)) / height(index) };
    if (article.scrollHeight - article.scrollTop <= article.clientHeight + 1) index = headings.length - 1;
    if (index === active) return;
    buttons[active]?.removeAttribute("aria-current");
    active = index;
    buttons[index].setAttribute("aria-current", "location");
    select.selectedIndex = index;
    if (nav.clientHeight) buttons[index].scrollIntoView({ block: "nearest" });
  }
  article.onscroll = follow;
  follow();
}

function addSearch(root, article, t) {
  const field = $("input", root);
  const count = $(".guide-count", root);
  const prev = $("[data-prev]", root), next = $("[data-next]", root);
  const fold = (s) => s.toLowerCase().replaceAll("ё", "е");
  let hits = [], index = 0;

  function move(delta) {
    if (!hits.length) return;
    hits[index]?.classList.remove("current");
    index = (index + delta + hits.length) % hits.length;
    const mark = hits[index];
    mark.classList.add("current");
    count.textContent = (index + 1) + " / " + hits.length;
    mark.scrollIntoView({ block: "center", inline: "nearest" });
  }

  function find() {
    for (const mark of hits) mark.replaceWith(mark.textContent);
    article.normalize();
    hits = [];
    index = 0;
    const term = fold(field.value.trim());
    if (term.length >= 2) {
      // Only replace text nodes. Code, tables and navigation links retain their markup.
      const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const node of nodes) {
        const original = node.data, text = fold(original);
        let start = 0, pos;
        const parts = [];
        while ((pos = text.indexOf(term, start)) !== -1) {
          const mark = document.createElement("mark");
          mark.textContent = original.slice(pos, pos + term.length);
          hits.push(mark);
          parts.push(original.slice(start, pos), mark);
          start = pos + term.length;
        }
        if (parts.length) node.replaceWith(...parts, original.slice(start));
      }
    }
    prev.disabled = next.disabled = !hits.length;
    count.textContent = term.length >= 2 ? t("No matches.") : "";
    move(0);
  }
  field.title = t("Type at least two characters");
  field.oninput = find;
  field.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    }
  };
  prev.onclick = () => move(-1);
  next.onclick = () => move(1);
  if (field.value) find();
}
