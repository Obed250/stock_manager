/* Pre-paint 3-way theme initializer (Auto / Light / Dark) — CSP-safe external script in <head>.
 * Prevents flash of wrong theme (FOWT) and keeps icons/meta/toggle in sync with zero layout shift. */
(function initTheme() {
  const STORAGE_KEY = "stock_manager_theme";
  const LIGHT_META_COLOR = "#f3f5f8";
  const DARK_META_COLOR = "#0b101b";
  const CYCLE_ORDER = ["auto", "light", "dark"];
  let transitionTimer = null;

  function getSystemTheme() {
    try {
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    } catch {
      return "light";
    }
  }

  function normalizeMode(value) {
    return value === "auto" || value === "light" || value === "dark" ? value : null;
  }

  function getSavedMode() {
    try {
      return normalizeMode(localStorage.getItem(STORAGE_KEY));
    } catch {
      return null;
    }
  }

  function getThemeMode() {
    return getSavedMode() || "auto";
  }

  function resolveTheme(mode) {
    return mode === "light" || mode === "dark" ? mode : getSystemTheme();
  }

  function getTheme() {
    return resolveTheme(getThemeMode());
  }

  function getNextMode(currentMode) {
    const idx = CYCLE_ORDER.indexOf(currentMode);
    return CYCLE_ORDER[(idx + 1) % CYCLE_ORDER.length];
  }

  function updateHeadMeta(effectiveTheme) {
    const isDark = effectiveTheme === "dark";
    const themeColor = document.getElementById("theme-color-meta");
    if (themeColor) {
      themeColor.setAttribute("content", isDark ? DARK_META_COLOR : LIGHT_META_COLOR);
    }
    const appleStatus = document.getElementById("apple-status-bar-meta");
    if (appleStatus) {
      appleStatus.setAttribute("content", isDark ? "black-translucent" : "default");
    }
    const appleIcon = document.getElementById("theme-apple-icon");
    if (appleIcon) {
      appleIcon.setAttribute(
        "href",
        isDark ? "/icons/apple-touch-icon-dark.png" : "/icons/apple-touch-icon.png"
      );
    }
    const pngIcon = document.getElementById("theme-favicon-png");
    if (pngIcon) {
      pngIcon.setAttribute("href", isDark ? "/icons/icon-dark-192.png" : "/icons/icon-192.png");
    }
  }

  function syncToggleButtons(mode, effectiveTheme) {
    const nextMode = getNextMode(mode);
    const modeLabel =
      mode === "auto"
        ? `Auto (${effectiveTheme})`
        : mode === "dark"
          ? "Dark"
          : "Light";
    const nextLabel = nextMode.charAt(0).toUpperCase() + nextMode.slice(1);
    const label = `Theme: ${modeLabel} — switch to ${nextLabel}`;
    document.querySelectorAll(".theme-toggle").forEach((btn) => {
      btn.setAttribute("data-mode", mode);
      btn.setAttribute("aria-pressed", mode === "auto" ? "mixed" : String(mode === "dark"));
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
    });
  }

  function setThemeMode(mode, options) {
    const nextMode = normalizeMode(mode) || "auto";
    const effectiveTheme = resolveTheme(nextMode);
    const root = document.documentElement;
    const animate = options && options.animate === true;
    const persist = options && options.persist === true;
    const emit = options && options.emit === true;
    const prevEffective = root.getAttribute("data-theme");
    const reducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (animate && !reducedMotion && prevEffective && prevEffective !== effectiveTheme) {
      root.classList.add("theme-transitioning");
      if (transitionTimer) window.clearTimeout(transitionTimer);
      transitionTimer = window.setTimeout(() => {
        root.classList.remove("theme-transitioning");
        transitionTimer = null;
      }, 260);
    }

    root.setAttribute("data-theme-mode", nextMode);
    root.setAttribute("data-theme", effectiveTheme);

    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, nextMode);
      } catch {
        // ignore storage restrictions
      }
    }

    updateHeadMeta(effectiveTheme);
    syncToggleButtons(nextMode, effectiveTheme);

    if (emit) {
      try {
        window.dispatchEvent(
          new CustomEvent("hc:theme-mode-change", {
            detail: { mode: nextMode, theme: effectiveTheme }
          })
        );
      } catch {
        // ignore
      }
    }
    return nextMode;
  }

  function toggleTheme() {
    const nextMode = getNextMode(getThemeMode());
    return setThemeMode(nextMode, { animate: true, persist: true, emit: true });
  }

  // Apply immediately before CSS paints to prevent any flash on reload
  setThemeMode(getThemeMode(), { animate: false, persist: false, emit: false });

  // Sync button attributes & head meta once DOM is parsed
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      const mode = document.documentElement.getAttribute("data-theme-mode") || getThemeMode();
      const effective = resolveTheme(mode);
      syncToggleButtons(mode, effective);
      updateHeadMeta(effective);
    });
  }

  // Follow live OS preference changes whenever mode is "auto"
  try {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSchemeChange = () => {
      if (getThemeMode() === "auto") {
        setThemeMode("auto", { animate: true, persist: false, emit: false });
      }
    };
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onSchemeChange);
    } else if (typeof mq.addListener === "function") {
      mq.addListener(onSchemeChange);
    }
  } catch {
    // ignore
  }

  window.__stockManagerTheme = {
    STORAGE_KEY,
    getTheme,
    getThemeMode,
    getSavedMode,
    getSavedTheme: getSavedMode,
    setThemeMode,
    applyTheme: (theme, opts) => setThemeMode(theme, opts),
    toggleTheme,
    syncToggleButtons
  };
})();
