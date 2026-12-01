const enhancedSelects = new WeakMap();

function closeAllCustomSelects(exceptWrapper = null) {
  document.querySelectorAll(".cselect.open").forEach((el) => {
    if (el !== exceptWrapper) {
      el.classList.remove("open");
      el.querySelector(".cselect-trigger")?.setAttribute("aria-expanded", "false");
    }
  });
}

function syncOptions(selectEl, wrapper) {
  const triggerLabel = wrapper.querySelector(".cselect-label");
  const menu = wrapper.querySelector(".cselect-menu");
  const options = Array.from(selectEl.options);
  const selectedOpt = options[selectEl.selectedIndex] || options[0];

  triggerLabel.textContent = selectedOpt ? selectedOpt.textContent : "";

  menu.innerHTML = "";
  options.forEach((opt) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "cselect-option";
    item.setAttribute("role", "option");
    item.dataset.value = opt.value;
    item.textContent = opt.textContent;
    if (opt.selected) {
      item.classList.add("selected");
      item.setAttribute("aria-selected", "true");
    }
    if (opt.disabled) {
      item.disabled = true;
    }
    item.addEventListener("click", (e) => {
      e.stopPropagation();
      if (selectEl.value !== opt.value) {
        selectEl.value = opt.value;
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      }
      syncOptions(selectEl, wrapper);
      wrapper.classList.remove("open");
      wrapper.querySelector(".cselect-trigger")?.setAttribute("aria-expanded", "false");
    });
    menu.appendChild(item);
  });
}

export function enhanceSelect(selectEl) {
  if (!selectEl || selectEl.tagName !== "SELECT") return;
  if (enhancedSelects.has(selectEl)) {
    syncOptions(selectEl, enhancedSelects.get(selectEl));
    return;
  }

  const wrapper = document.createElement("div");
  wrapper.className = "cselect";
  if (selectEl.classList.contains("page-size-select")) {
    wrapper.classList.add("cselect-compact");
  }

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "cselect-trigger";
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  const labelAttr = selectEl.getAttribute("aria-label");
  if (labelAttr) trigger.setAttribute("aria-label", labelAttr);

  const labelSpan = document.createElement("span");
  labelSpan.className = "cselect-label";
  trigger.appendChild(labelSpan);

  const chevron = document.createElement("span");
  chevron.className = "cselect-chevron";
  chevron.setAttribute("aria-hidden", "true");
  chevron.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
  trigger.appendChild(chevron);

  const menu = document.createElement("div");
  menu.className = "cselect-menu";
  menu.setAttribute("role", "listbox");

  selectEl.classList.add("native-select-hidden");
  selectEl.parentNode.insertBefore(wrapper, selectEl);
  wrapper.appendChild(selectEl);
  wrapper.appendChild(trigger);
  wrapper.appendChild(menu);

  enhancedSelects.set(selectEl, wrapper);
  syncOptions(selectEl, wrapper);

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    if (selectEl.disabled) return;
    const isOpen = wrapper.classList.contains("open");
    closeAllCustomSelects(wrapper);
    wrapper.classList.toggle("open", !isOpen);
    trigger.setAttribute("aria-expanded", String(!isOpen));
  });

  selectEl.addEventListener("change", () => syncOptions(selectEl, wrapper));

  const optionObserver = new MutationObserver(() => syncOptions(selectEl, wrapper));
  optionObserver.observe(selectEl, { childList: true, subtree: true, attributes: true });
}

export function initCustomSelects() {
  document.querySelectorAll("select").forEach(enhanceSelect);

  const domObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.tagName === "SELECT") enhanceSelect(node);
        else node.querySelectorAll?.("select").forEach(enhanceSelect);
      }
    }
  });
  domObserver.observe(document.body, { childList: true, subtree: true });

  document.addEventListener("click", () => closeAllCustomSelects());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllCustomSelects();
  });
}
