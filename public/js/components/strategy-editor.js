import { inspectStrategy } from "../strategy-runner.js";
import { ta } from "../../lib/indicators.js";
import { esc } from "../api.js";
import { t } from "../i18n.js";

export const exampleJS = `const fast = ta.ema(close, input.int("Fast EMA", 9, 1, 200));
const slow = ta.ema(close, input.int("Slow EMA", 21, 2, 500));
const stop = input.float("Stop %", 2, 0, 100);

if (ta.crossover(fast, slow)) strategy.long();
if (ta.crossunder(fast, slow)) strategy.short();
strategy.stopLoss(stop);
strategy.takeProfit(5);

plot(fast, "Fast EMA", "#2962ff");
plot(slow, "Slow EMA", "#ff9800");`;

const words = [
  ...Object.keys(ta).map(k => "ta."+k),
  ..."long short close stopLoss takeProfit trailingStop position positionSize entryPrice pnl equity barsInTrade".split(" ").map(k => "strategy."+k),
  ..."input.int input.float input.bool indicator timeframe plot plotshape hline bgcolor log barIndex close high low open time volume state".split(" "),
];
export function strategyEditor(root, draft) {
  root.innerHTML = `<div class="row-flex"><button class="btn small" id="jsCheck">${t("Check syntax")}</button>
    <span class="hint-text">Ctrl + Space · ${t("Suggestions")}</span><span id="jsStatus" role="status"></span></div>
    <div class="row-flex" id="jsInputs"></div>
    <div class="js-code"><pre aria-hidden="true"></pre><textarea id="jsCode" aria-label="JavaScript" wrap="off" spellcheck="false" autocapitalize="off"></textarea></div>
    <div class="row-flex" id="jsWords"></div>`;
  const area = root.querySelector("textarea"), pre = root.querySelector("pre");
  const status = root.querySelector("#jsStatus"), fields = root.querySelector("#jsInputs"), choices = root.querySelector("#jsWords");
  area.value = draft.code;
  function paint() {
    const re = /(\/\/[^\n]*|"[^"\n]*"|'[^'\n]*'|\b(?:const|let|if|else|return|for|function|true|false)\b|\b(?:strategy|ta|input)\.\w+|\b\d+(?:\.\d+)?\b)/g;
    pre.innerHTML = area.value.split(re).map((part,i) => i%2 ?
      `<span class="${part.startsWith("//")?"muted":/^[\d"']/.test(part)?"js-val":"js-key"}">${esc(part)}</span>` : esc(part)).join("")+"\n";
    pre.scrollTop = area.scrollTop;
    pre.scrollLeft = area.scrollLeft;
  }
  function check() {
    clearTimeout(timer);
    try {
      const {specs} = inspectStrategy(area.value);
      fields.replaceChildren();
      const names = new Set(specs.map(s => s.label));
      draft.inputs = Object.fromEntries(Object.entries(draft.inputs).filter(([k]) => names.has(k)));
      for (const {label,base,type,min,max,step} of specs) {
        const field = document.createElement("label"), el = document.createElement("input");
        field.className = "field";
        field.textContent = label;
        const value = Object.hasOwn(draft.inputs,label) ? draft.inputs[label] : base;
        if (type === "bool") { el.type = "checkbox"; el.checked = value; }
        else {
          el.type = "number"; el.step = step; el.value = value;
          if (min != null) el.min = min;
          if (max != null) el.max = max;
        }
        el.oninput = () => {
          const values = {...draft.inputs};
          if (type !== "bool" && !el.value) delete values[label];
          else values[label] = type === "bool" ? el.checked : el.valueAsNumber;
          draft.inputs = values;
        };
        field.append(el);
        fields.append(field);
      }
      status.textContent = t("Syntax OK");
      status.className = "up";
    } catch (e) {
      status.className = "down";
      status.textContent = e.message;
    }
  }
  let timer;
  area.oninput = () => {
    draft.code = area.value;
    paint();
    choices.replaceChildren();
    clearTimeout(timer);
    timer = setTimeout(check,300);
  };
  area.onscroll = () => { pre.scrollTop = area.scrollTop; pre.scrollLeft = area.scrollLeft; };
  area.onkeydown = e => {
    if (e.key === "Escape") choices.replaceChildren();
    if (e.key === "Tab" && choices.childElementCount) { e.preventDefault(); choices.firstChild.click(); return; }
    if (!e.ctrlKey || e.code !== "Space") return;
    e.preventDefault();
    const end = area.selectionStart;
    const prefix = area.value.slice(0,end).match(/[\w.]*$/)[0];
    choices.replaceChildren();
    for (const word of words.filter(w => w.startsWith(prefix))) {
      const b = document.createElement("button");
      b.textContent = word;
      b.className = "btn small";
      b.onclick = () => {
        area.setRangeText(word,end-prefix.length,end,"end");
        area.focus();
        area.dispatchEvent(new Event("input",{bubbles:true}));
      };
      choices.append(b);
    }
  };
  root.querySelector("#jsCheck").onclick = check;
  paint();
  check();
}
