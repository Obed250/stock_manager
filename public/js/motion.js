export function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * #2 Number pop-in: animates numeric KPI values/badges when their text changes.
 */
export function popNumberChange(el, nextText) {
  if (!el) return;
  const next = String(nextText ?? "");
  const prev = el.dataset.hcPrevVal;
  el.textContent = next;
  el.dataset.hcPrevVal = next;

  if (prev === undefined || prev === next || prefersReducedMotion()) return;
  el.classList.remove("hc-num-pop");
  void el.offsetWidth;
  el.classList.add("hc-num-pop");
}

/**
 * #10 Error state shake: damped horizontal oscillation paired with accessible error alerts.
 */
export function triggerErrorShake(targetEl) {
  if (!targetEl || prefersReducedMotion()) return;
  targetEl.classList.remove("hc-error-shake");
  void targetEl.offsetWidth;
  targetEl.classList.add("hc-error-shake");
  const clear = () => targetEl.classList.remove("hc-error-shake");
  targetEl.addEventListener("animationend", clear, { once: true });
}

/**
 * #3 Text state swaps + #6 Icon swap: smoothly cross-fades a button's label/icon on confirmation.
 */
export function swapButtonState(btnEl, tempText, { durationMs = 1700, checkIcon = true } = {}) {
  if (!btnEl) return;
  const labelEl = btnEl.querySelector("span") || btnEl;
  const svgEl = btnEl.querySelector("svg");

  if (!btnEl.dataset.hcOrigText) {
    btnEl.dataset.hcOrigText = labelEl.textContent;
  }
  if (svgEl && !btnEl.dataset.hcOrigSvg) {
    btnEl.dataset.hcOrigSvg = svgEl.innerHTML;
  }

  clearTimeout(Number(btnEl.dataset.hcSwapTimer || 0));

  labelEl.classList.remove("hc-text-swap");
  void labelEl.offsetWidth;
  labelEl.textContent = tempText;
  labelEl.classList.add("hc-text-swap");

  if (svgEl && checkIcon) {
    svgEl.classList.add("hc-icon-swap");
    svgEl.innerHTML = `<polyline class="hc-check-draw" points="20 6 9 17 4 12"></polyline>`;
  }
  btnEl.classList.add("hc-btn-confirmed");

  const timer = window.setTimeout(() => {
    labelEl.classList.remove("hc-text-swap");
    void labelEl.offsetWidth;
    labelEl.textContent = btnEl.dataset.hcOrigText || tempText;
    labelEl.classList.add("hc-text-swap");
    if (svgEl && btnEl.dataset.hcOrigSvg) {
      svgEl.innerHTML = btnEl.dataset.hcOrigSvg;
      svgEl.classList.remove("hc-icon-swap");
    }
    btnEl.classList.remove("hc-btn-confirmed");
  }, durationMs);

  btnEl.dataset.hcSwapTimer = String(timer);
}

/**
 * #1 Subtle 3D tilt + specular glare on fine-pointer desktop cards.
 */
export function initCardTilt(selector = ".kpi-card") {
  if (typeof window === "undefined" || prefersReducedMotion()) return;
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

  const MAX_DEG = 3.2;
  document.querySelectorAll(selector).forEach((card) => {
    if (card.dataset.hcTiltBound === "true") return;
    card.dataset.hcTiltBound = "true";
    card.classList.add("hc-tilt-card");

    let rafId = 0;
    card.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rotY = (px - 0.5) * 2 * MAX_DEG;
      const rotX = (0.5 - py) * 2 * MAX_DEG;

      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        card.style.setProperty("--hc-rx", `${rotX.toFixed(2)}deg`);
        card.style.setProperty("--hc-ry", `${rotY.toFixed(2)}deg`);
        card.style.setProperty("--hc-gx", `${(px * 100).toFixed(1)}%`);
        card.style.setProperty("--hc-gy", `${(py * 100).toFixed(1)}%`);
        card.classList.add("is-tilting");
      });
    });

    card.addEventListener("pointerleave", () => {
      cancelAnimationFrame(rafId);
      card.classList.remove("is-tilting");
      card.style.removeProperty("--hc-rx");
      card.style.removeProperty("--hc-ry");
    });
  });
}

/**
 * #11 Input clear with dissolve on .search-box inputs.
 */
export function initSearchDissolveClear() {
  document.querySelectorAll(".search-box").forEach((box) => {
    const input = box.querySelector(".search-input");
    const searchBtn = box.querySelector(".search-icon-btn");
    if (!input || box.querySelector(".search-clear-btn")) return;

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "search-clear-btn";
    clearBtn.setAttribute("aria-label", "Clear search");
    clearBtn.setAttribute("title", "Clear");
    clearBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;

    const syncVisibility = () => {
      clearBtn.classList.toggle("visible", input.value.length > 0);
    };

    if (searchBtn) box.insertBefore(clearBtn, searchBtn);
    else box.appendChild(clearBtn);

    input.addEventListener("input", syncVisibility);
    clearBtn.addEventListener("click", () => {
      if (!input.value) return;
      if (prefersReducedMotion()) {
        input.value = "";
        syncVisibility();
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
        return;
      }
      input.classList.add("hc-dissolving");
      clearBtn.classList.remove("visible");
      window.setTimeout(() => {
        input.value = "";
        input.classList.remove("hc-dissolving");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
      }, 160);
    });

    syncVisibility();
  });
}

/**
 * #12 Exact-Element Skeleton Loaders & #15 Organic Shimmer templates
 * Matching real Products rows, Transactions rows (desktop table + mobile cards),
 * Category pills, and Dashboard list items so real data dissolves in with zero jump.
 */
export function renderListSkeletons(count = 3, { withButton = false } = {}) {
  return Array.from({ length: count })
    .map(
      () => `
      <div class="list-item hc-skel-item" aria-hidden="true">
        <div class="list-item-main hc-skel-col">
          <span class="hc-skel-bar w-60"></span>
          <span class="hc-skel-bar w-40 sm"></span>
        </div>
        <span class="hc-skel-bar ${withButton ? "w-20 pill" : "w-15"}"></span>
      </div>`
    )
    .join("");
}

export function renderCategoryPillSkeletons(count = 4) {
  const widths = ["72px", "96px", "84px", "108px"];
  return Array.from({ length: count })
    .map(
      (_, i) =>
        `<span class="hc-skel-bar pill hc-skel-cat-pill" style="width:${widths[i % widths.length]}" aria-hidden="true"></span>`
    )
    .join("");
}

export function renderProductTableSkeletons(rows = 5) {
  return Array.from({ length: rows })
    .map(
      () => `
      <tr class="prod-row hc-skel-tr" aria-hidden="true">
        <td class="prod-cell-main">
          <div class="prod-cell">
            <div class="prod-thumb-box hc-skel-box"></div>
            <div class="prod-cell-info hc-skel-col">
              <span class="hc-skel-bar" style="width:150px;max-width:85%"></span>
              <span class="hc-skel-bar sm" style="width:96px;max-width:60%"></span>
            </div>
          </div>
        </td>
        <td class="num prod-cell-cost"><span class="hc-skel-bar hc-skel-right" style="width:68px"></span></td>
        <td class="num prod-cell-price"><span class="hc-skel-bar hc-skel-right" style="width:68px"></span></td>
        <td class="num prod-cell-stock"><span class="hc-skel-bar hc-skel-right" style="width:52px"></span></td>
        <td class="prod-cell-status"><span class="hc-skel-bar pill" style="width:74px"></span></td>
        <td class="actions-col prod-cell-actions">
          <div class="row-actions">
            <span class="hc-skel-bar pill" style="width:46px;height:30px"></span>
            <span class="hc-skel-bar pill" style="width:62px;height:30px"></span>
            <span class="hc-skel-bar pill" style="width:32px;height:32px;margin-left:auto"></span>
          </div>
        </td>
      </tr>`
    )
    .join("");
}

export function renderTxTableSkeletons(rows = 5) {
  return Array.from({ length: rows })
    .map(
      () => `
      <tr class="tx-row hc-skel-tr" aria-hidden="true">
        <td class="tx-cell-date"><span class="hc-skel-bar sm" style="width:94px"></span></td>
        <td class="tx-cell-type"><span class="hc-skel-bar pill" style="width:66px"></span></td>
        <td class="tx-cell-item">
          <span class="hc-skel-bar" style="width:150px;max-width:80%"></span>
          <span class="hc-skel-bar sm" style="width:105px;max-width:58%;margin-top:0.35rem"></span>
        </td>
        <td class="num tx-cell-qty"><span class="hc-skel-bar sm hc-skel-right" style="width:74px"></span></td>
        <td class="tx-cell-party"><span class="hc-skel-bar sm" style="width:120px;max-width:70%"></span></td>
        <td class="num tx-cell-total"><span class="hc-skel-bar hc-skel-right" style="width:78px"></span></td>
        <td class="actions-col tx-cell-actions">
          <div class="row-actions">
            <span class="hc-skel-bar pill" style="width:34px;height:34px"></span>
          </div>
        </td>
      </tr>`
    )
    .join("");
}

export function renderTableSkeletons(colspan = 6, rows = 4) {
  return colspan === 7 ? renderTxTableSkeletons(rows) : renderProductTableSkeletons(rows);
}

/**
 * Triggers a smooth dissolve-in when a container transitions from skeleton placeholders to real content.
 */
export function markContentRevealed(containerEl, wasSkeleton) {
  if (!containerEl || !wasSkeleton || prefersReducedMotion()) return;
  containerEl.classList.remove("hc-content-reveal");
  void containerEl.offsetWidth;
  containerEl.classList.add("hc-content-reveal");
}

/**
 * Wires live loading/shimmer + graceful error fallback onto Firebase product <img> elements.
 */
export function bindImageFetchStates(rootEl, fallbackHtml = "") {
  if (!rootEl) return;
  rootEl.querySelectorAll("img[data-fetch-img]").forEach((img) => {
    if (img.dataset.hcImgBound === "true") return;
    img.dataset.hcImgBound = "true";

    const box = img.closest(".prod-thumb-box, .detail-photo-box");
    if (!box) return;

    const markLoaded = () => {
      box.classList.remove("is-img-loading", "is-img-error");
      img.classList.add("is-img-loaded");
    };

    const markError = () => {
      box.classList.remove("is-img-loading");
      box.classList.add("is-img-error");
      box.classList.remove("has-photo");
      if (fallbackHtml) {
        const busyOverlay = box.querySelector(".media-busy-overlay");
        img.remove();
        box.insertAdjacentHTML("afterbegin", fallbackHtml);
        if (busyOverlay) box.appendChild(busyOverlay);
      } else {
        img.remove();
      }
      box.title = "Photo unavailable";
    };

    if (img.complete) {
      if (img.naturalWidth > 0) {
        markLoaded();
      } else {
        markError();
      }
      return;
    }

    box.classList.add("is-img-loading");
    img.addEventListener("load", markLoaded, { once: true });
    img.addEventListener("error", markError, { once: true });
  });
}
