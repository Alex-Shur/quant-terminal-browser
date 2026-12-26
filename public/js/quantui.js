import { t } from "./i18n.js";
import { esc, fmtPct } from "./api.js";

// The worker has the built-in indicators. User-authored modules live in the page.
async function runChecks({ bars, strat, subBars, tf, symbol }) {
  if (strat.kind === "js") {
    const {runJS} = await import("./strategy-runner.js");
    return runJS({bars,strat,subBars,tf,symbol,checks:true});
  }
  if (!globalThis.Worker || JSON.stringify(strat).includes("custom:")) {
    const { quantChecks } = await import("../lib/strategy-checks.js");
    return quantChecks(bars, strat, { subBars });
  }
  const worker = new Worker(new URL("../browser/quant-worker.js", import.meta.url), { type: "module" });
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) =>
        data.error ? reject(new Error(data.error)) : resolve(data.checks);
      worker.onerror = (e) => reject(new Error(e.message || "Quant worker unavailable"));
      worker.postMessage({ bars, strat, subBars });
    });
  } finally {
    worker.terminate();
  }
}

export function mountQuantChecks(el, result) {
  el.innerHTML = `<div class="checks">
    <h4>${t("Quant checks")}</h4>
    <p class="hint-text">${t("Test sensitivity to costs, parameters and trade order. Includes walk-forward, PBO, deflated Sharpe and Monte Carlo.")}</p>
    <div class="row-flex"><button class="btn primary" data-run>${t("Run quant checks")}</button></div>
    <div data-out></div>
  </div>`;
  if (result.checks) {
    el.querySelector("[data-out]").innerHTML = render(result.checks);
    el.querySelector("[data-run]").textContent = t("Run again");
  }
  el.querySelector("[data-run]").onclick = (e) => {
    const btn = e.currentTarget,
      out = el.querySelector("[data-out]");
    btn.disabled = true;
    btn.textContent = t("Checking…");
    setTimeout(async () => {
      try {
        result.checks = await runChecks(result);
        out.innerHTML = render(result.checks);
      } catch (err) {
        out.innerHTML = `<p class="down">${esc(err.message)}</p>`;
      }
      btn.disabled = false;
      btn.textContent = t("Run again");
    }, 30);
  };
}

function render(q) {
  const total = q.gates.length;
  const cls = q.passed === total ? "up" : q.passed >= total / 2 ? "warn" : "down";
  const gateValue = (g) => {
    if (document.documentElement.lang !== "ru") return g.value;
    switch (g.key) {
      case "wf":
        return `Шарп вне обучающей выборки — ${q.walkForward.oosSharpe.toFixed(2)} (выше 0)`;
      case "pbo":
        return `Вероятность переобучения — ${(q.pbo.pbo * 100).toFixed(1)}% (ниже 50%)`;
      case "dsr":
        return `${q.dsr.toFixed(3)} после поправки на число испытаний (выше 0,95)`;
      case "cost":
        return `Доходность при повышенных издержках — ${fmtPct(q.costStress)} (выше 0%)`;
      case "robust":
        return `${q.robustness.share.toFixed(0)}% вариантов сохраняют хотя бы половину Шарпа (от 60%)`;
      default:
        return g.value;
    }
  };
  let html = `<div class="quant-verdict ${cls}">${t("Passed")} ${q.passed} ${t("of")} ${total} ${t("checks")}</div>`;
  html += `<table class="t"><tbody>${q.gates.map((g) => `<tr><td class="l"><b>${esc(t(g.label))}</b></td><td class="l muted">${esc(gateValue(g))}</td><td class="${g.pass ? "up" : "down"}">${t(g.pass ? "Pass" : "Fail")}</td></tr>`).join("")}</tbody></table>`;

  if (q.walkForward) {
    const wf = q.walkForward;
    const day = (t) =>
      t
        ? new Date(t * 1000).toLocaleDateString(undefined, {
            month: "short",
            year: "numeric",
          })
        : "";
    html += `<h4>${t("Walk-forward")}</h4><p class="hint-text">${t("Positive periods")} · ${wf.positiveFolds} / ${wf.folds.length}</p>
      <table class="t"><thead><tr><th class="l">${t("Stretch")}</th><th>${t("Settings picked")}</th><th>${t("Return")}</th><th>${t("Sharpe")}</th></tr></thead><tbody>${wf.folds.map((f) => `<tr><td class="l">${day(f.from)} to ${day(f.to)}</td><td>${esc(f.chosen.join(" / ") || "as set")}</td><td class="${f.testReturnPct >= 0 ? "up" : "down"}">${fmtPct(f.testReturnPct)}</td><td>${f.testSharpe.toFixed(2)}</td></tr>`).join("")}</tbody></table>`;
  }

  if (q.tunables.length === 2) {
    const [a, b] = q.tunables;
    const cell = (v) => q.variants.find((x) => x.values[0] === v[0] && x.values[1] === v[1]);
    html += `<h4>${t("Nearby settings")}</h4><p class="hint-text">${t("Net return for each combination of parameters. Your choice is outlined.")}</p>
      <table class="t heat"><thead><tr><th class="l">${esc(a.label)} \\ ${esc(b.label)}</th>${b.values.map((v) => `<th>${esc(v)}</th>`).join("")}</tr></thead><tbody>${a.values
        .map(
          (va) =>
            `<tr><td class="l"><b>${esc(va)}</b></td>${b.values
              .map((vb) => {
                const v = cell([va, vb]);
                const n = v?.netPct ?? 0,
                  k = Math.min(1, Math.abs(n) / 100);
                const bg =
                  n >= 0 ? `rgba(8,153,129,${0.12 + 0.55 * k})` : `rgba(242,54,69,${0.12 + 0.55 * k})`;
                return `<td style="background:${bg}" class="${v?.isBase ? "base" : ""}">${fmtPct(n)}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("")}</tbody></table>`;
  } else if (q.tunables.length === 1) {
    const [a] = q.tunables;
    html += `<h4>${t("Nearby settings")}</h4><table class="t"><thead><tr><th class="l">${esc(a.label)}</th>${q.variants.map((v) => `<th>${esc(v.values[0])}${v.isBase ? " (yours)" : ""}</th>`).join("")}</tr></thead><tbody><tr><td class="l">${t("Net return")}</td>${q.variants.map((v) => `<td class="${v.netPct >= 0 ? "up" : "down"}">${fmtPct(v.netPct)}</td>`).join("")}</tr></tbody></table>`;
  }

  const mc = q.monteCarlo;
  if (mc) {
    html += `<h4>${t("Monte Carlo")}</h4><p>${t("Order permutations")} · ${mc.runs.toLocaleString()}<br>
    P5 / P50 / P95 · ${fmtPct(mc.p5)} / ${fmtPct(mc.p50)} / ${fmtPct(mc.p95)}<br>
    ${t("Median drawdown")} · ${mc.ddP50.toFixed(1)}% · P95 ${mc.ddP95.toFixed(1)}%<br>
    ${t("Loss probability")} · ${mc.lossProb.toFixed(1)}%</p>`;
  }
  if (!q.tunables.length)
    html += `<p class="hint-text">${t("Some checks require a variable integer parameter, such as a moving average length.")}</p>`;
  html += `<p class="hint-text">PSR ${q.psr == null ? "—" : q.psr.toFixed(3)} · ${t("Trials")} ${q.trials} · ${t("Expected maximum Sharpe")} ${q.sr0.toFixed(2)}. ${t("These results use historical prices and do not guarantee future returns.")}</p>`;
  return html;
}
