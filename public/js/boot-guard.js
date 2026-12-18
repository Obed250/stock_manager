/* Pre-module boot watchdog & instant view-matched skeleton shell activator. */
(function initBootGuard() {
  const SLOW_MS = 4500;
  const STALL_MS = 12000;
  const SESSION_KEY = "stock_manager_session_start";
  const LAST_VIEW_KEY = "stock_manager_last_view";
  const SESSION_MAX_MS = 6 * 60 * 60 * 1000;

  const appShell = document.getElementById("app-shell");
  const authScreen = document.getElementById("auth-screen");
  const loader = document.getElementById("app-loader");
  const titleEl = document.getElementById("app-loader-title");
  const msgEl = document.getElementById("app-loader-message");
  const badgeEl = document.getElementById("app-loader-badge");
  const retryBtn = document.getElementById("app-loader-retry");

  // Restore exact last view inside the REAL #app-shell with in-place skeleton masks on refresh
  function hasActiveLocalSession() {
    try {
      const start = Number(localStorage.getItem(SESSION_KEY));
      return Number.isFinite(start) && start > 0 && Date.now() - start < SESSION_MAX_MS;
    } catch {
      return false;
    }
  }

  function getSavedViewName() {
    try {
      const raw = sessionStorage.getItem(LAST_VIEW_KEY);
      if (!raw) return "dashboard";
      const parsed = JSON.parse(raw);
      const allowed = ["dashboard", "products", "transactions", "product-detail"];
      return parsed && allowed.indexOf(parsed.viewName) !== -1 ? parsed.viewName : "dashboard";
    } catch {
      return "dashboard";
    }
  }

  if (hasActiveLocalSession() && appShell) {
    const viewName = getSavedViewName();
    const navTarget = viewName === "product-detail" ? "products" : viewName;
    document.querySelectorAll(".view").forEach((el) => {
      el.classList.toggle("active", el.id === `view-${viewName}`);
    });
    document.querySelectorAll(".nav-tab, .bottom-nav-btn[data-view]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === navTarget);
    });
    const fabAdd = document.getElementById("fab-add-product");
    const fabHome = document.getElementById("fab-home-wrap");
    if (fabAdd) fabAdd.classList.toggle("hidden", viewName !== "products");
    if (fabHome) fabHome.classList.toggle("hidden", viewName !== "dashboard");

    appShell.classList.remove("hidden");
    appShell.classList.add("is-boot-skeleton");
    if (authScreen) authScreen.classList.add("hidden");
  } else if (authScreen) {
    authScreen.classList.remove("hidden");
  }

  function setBootState(mode) {
    if (!loader || window.__stockManagerBooted) return;
    loader.dataset.state = mode;
    if (mode === "offline") {
      loader.classList.remove("hidden");
      if (titleEl) titleEl.textContent = "You're Offline";
      if (msgEl) {
        msgEl.textContent =
          "No internet connection detected. Connect to the internet and tap Retry to load Stock Manager.";
      }
      if (badgeEl) {
        badgeEl.textContent = "Offline";
        badgeEl.classList.remove("hidden");
      }
      if (retryBtn) retryBtn.classList.remove("hidden");
      return;
    }
    if (mode === "slow") {
      loader.classList.remove("hidden");
      if (titleEl) titleEl.textContent = "Taking Longer Than Usual";
      if (msgEl) {
        msgEl.textContent =
          "Still restoring your session — your internet connection seems slow right now.";
      }
      if (badgeEl) {
        badgeEl.textContent = "Slow Network";
        badgeEl.classList.remove("hidden");
      }
      if (retryBtn) retryBtn.classList.remove("hidden");
      return;
    }
    if (mode === "stalled") {
      loader.classList.remove("hidden");
      if (titleEl) titleEl.textContent = "Connection Very Slow";
      if (msgEl) {
        msgEl.textContent =
          "Your internet connection appears very slow or unreachable. Check your signal or tap Retry.";
      }
      if (badgeEl) {
        badgeEl.textContent = "Slow Network";
        badgeEl.classList.remove("hidden");
      }
      if (retryBtn) retryBtn.classList.remove("hidden");
      return;
    }
    loader.classList.add("hidden");
    if (badgeEl) badgeEl.classList.add("hidden");
    if (retryBtn) retryBtn.classList.add("hidden");
  }

  if (retryBtn) {
    retryBtn.addEventListener("click", () => {
      if (typeof window.__stockManagerRetry === "function") {
        window.__stockManagerRetry();
      } else {
        window.location.reload();
      }
    });
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    setBootState("offline");
  }

  window.addEventListener("offline", () => {
    setBootState("offline");
  });

  window.addEventListener("online", () => {
    if (!window.__stockManagerBooted) {
      setBootState("loading");
      window.location.reload();
    }
  });

  window.setTimeout(() => {
    if (!window.__stockManagerBooted) {
      setBootState(navigator.onLine === false ? "offline" : "slow");
    }
  }, SLOW_MS);

  window.setTimeout(() => {
    if (!window.__stockManagerBooted) {
      setBootState(navigator.onLine === false ? "offline" : "stalled");
    }
  }, STALL_MS);
})();
