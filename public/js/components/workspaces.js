import { askConfirmation } from "../components/confirmation.js";
import { $, icon } from "./ui.js";
import { t } from "../i18n.js";
import { esc } from "../api.js";

export function library(app, template = false) {
  const key = template ? "templates" : "workspaces";
  const items = (app.state[key] ||= {});
  const names = Object.keys(items);
  const title = template ? "Chart templates" : "Workspaces";
  const card = app.modal(
    t(title),
    `
    <div class="row-flex">
      <input class="in grow" maxlength="64" id="snapshotName" placeholder="${t("Name")}">
      <button class="btn primary" id="snapshotSave">${t("Save")}</button>
    </div>
    <p class="hint-text">${t(template ? "Apply indicators, chart type and timeframe to the current symbol." : "Save layouts, charts, appearance and the active list. Lists and drawings stay shared.")}</p>
    ${names
      .map(
        (
          name,
          i,
        ) => `<div class="library-row" data-index="${i}"><strong>${esc(name)}</strong><span class="spacer"></span>
    <button class="btn small" data-load>${t("Apply")}</button><button class="btn small danger" title="${t("Delete")}" data-remove>${icon("trash-2")}</button></div>`,
      )
      .join("")}`,
  );
  const input = $("#snapshotName", card);
  input.focus();
  input.onkeydown = (e) => {
    if (e.key === "Enter") $("#snapshotSave").click();
  };
  $("#snapshotSave").onclick = async () => {
    const name = input.value.trim();
    if (!name || name in Object.prototype) return input.focus();
    if (Object.hasOwn(items, name) && !await askConfirmation(t("Replace saved configuration?"), "Replace", name)) return;
    const { type, log, indicators, tf, indicatorColorIndex } = app.active.cfg;
    items[name] = structuredClone(
      template
        ? { type, log, indicators, tf, indicatorColorIndex }
        : {
            panes: app.panes.map((p) => p.tabs.config()),
            layout: app.state.layout,
            active: app.panes.indexOf(app.active),
            list: app.state.activeWatchlist,
            all: app.state.watchlistShowAll,
            hidden: app.settings.sideHidden,
            look: app.settings.look || {},
            volume: app.settings.volume,
            zone: app.settings.zone,
            side: $("#side").style.width,
            bottom: $("#bottom").style.height,
            tab: $("#bottom").classList.contains("collapsed")
              ? null
              : $("#bottomTabs .active").dataset.tab,
          },
    );
    app.persist();
    library(app, template);
  };
  card.querySelectorAll(".library-row").forEach((row) => {
    const name = names[row.dataset.index];
    $("[data-remove]", row).onclick = async () => {
      if (!await askConfirmation(t("Delete") + " «" + name + "»?")) return;
      delete items[name];
      app.persist();
      library(app, template);
    };
    $("[data-load]", row).onclick = () => {
      const saved = structuredClone(items[name]);
      app.closeModal();
      app.setTool("cursor");
      if (template) {
        Object.assign(app.active.cfg, { indicatorColorIndex: undefined }, saved);
        app.active.load();
        app.syncToolbar();
      } else {
        const { layout, active, panes, look, volume, zone, hidden, list, all, side, bottom, tab } =
          saved;
        app.panes.forEach((p) => p.destroy());
        app.panes = [];
        app.active = null;
        Object.assign(app.state, { layout, active, panes, watchlistShowAll: all });
        Object.assign(app.settings, { look, volume, zone, utc: zone === "UTC", sideHidden: hidden });
        if (Object.hasOwn(app.state.watchlists, list)) app.state.activeWatchlist = list;
        app.setLayout(layout, false);
        app.panels.restore({ side, bottom, tab });
      }
      app.persist();
    };
  });
}
