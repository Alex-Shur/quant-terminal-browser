// The editable input is the only value saved in the provider profile.
export function attachModelPicker(input, toggle, list) {
  const scroller = input.closest(".ai-scroll");
  let ids = [], labels = new Map(), active = -1;

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }

  function highlight(index) {
    list.children[active]?.setAttribute("aria-selected", "false");
    active = index;
    const option = list.children[index];
    if (!option) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
  }

  function position() {
    if (list.hidden) return;
    const bounds = scroller.getBoundingClientRect();
    const box = input.getBoundingClientRect();
    const above = box.top - bounds.top, below = bounds.bottom - box.bottom;
    if (box.bottom <= bounds.top || box.top >= bounds.bottom) return close();
    const up = below < Math.min(list.scrollHeight + 10, 220) && above > below;
    list.classList.toggle("above", up);
    list.style.maxHeight = Math.min(210, Math.max(0, (up ? above : below) - 8)) + "px";
  }

  function open(filter = "") {
    const matches = filter ? ids.filter(id => id.toLowerCase().includes(filter) ||
      labels.get(id)?.toLowerCase().includes(filter)) : ids;
    if (!matches.length) return close();
    input.scrollIntoView({ block: "nearest", inline: "nearest" });
    list.replaceChildren(...matches.map((id, i) => {
      const option = document.createElement("span");
      option.id = list.id + "-" + i;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.dataset.model = id;
      option.textContent = labels.get(id) || id;
      return option;
    }));
    list.scrollTop = 0;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    position();
    if (!list.hidden) highlight(matches.indexOf(input.value));
  }

  function choose(option) {
    input.value = option.dataset.model;
    input.focus({ preventScroll: true });
    input.setSelectionRange(0, 0);
    close();
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Keep focus on the input while using the list, including its scrollbar.
  toggle.onmousedown = list.onmousedown = event => event.preventDefault();
  toggle.onclick = () => {
    input.focus();
    if (list.hidden) open();
    else close();
  };
  list.onclick = event => {
    const option = event.target.closest('[role="option"]');
    if (option) choose(option);
  };
  input.onclick = () => { if (list.hidden) open(); };
  input.oninput = () => open(input.value.trim().toLowerCase());
  input.onblur = close;
  scroller.addEventListener("scroll", position);
  input.onkeydown = event => {
    if (event.isComposing || !ids.length) return;
    const { key } = event;
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (list.hidden) open();
      if (list.hidden) return;
      const count = list.children.length;
      highlight(key === "ArrowDown" ? (active + 1) % count : active <= 0 ? count - 1 : active - 1);
    } else if (!list.hidden && (key === "Enter" || key === "Escape")) {
      event.preventDefault();
      event.stopPropagation();
      if (key === "Enter" && active >= 0) choose(list.children[active]);
      else close();
    }
  };

  return {
    close,
    setModels(models, show = false, names = new Map()) {
      close();
      ids = models;
      labels = names;
      toggle.hidden = !ids.length;
      list.replaceChildren();
      if (show && ids.length) {
        input.focus();
        input.select();
        open();
      }
    },
  };
}
