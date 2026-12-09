/* Pre-module boot watchdog: gives instant offline / slow-network feedback even before Firebase SDK loads. */
(function initBootGuard() {
  const SLOW_MS = 4500;
  const STALL_MS = 12000;

  const loader = document.getElementById("app-loader");
  if (!loader) return;

  const titleEl = document.getElementById("app-loader-title");
  const msgEl = document.getElementById("app-loader-message");
  const badgeEl = document.getElementById("app-loader-badge");
  const retryBtn = document.getElementById("app-loader-retry");

  function setBootState(mode) {
    if (window.__stockManagerBooted || loader.classList.contains("hidden")) return;
    loader.dataset.state = mode;
    if (mode === "offline") {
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
      if (titleEl) titleEl.textContent = "Taking Longer Than Usual";
      if (msgEl) {
        msgEl.textContent =
          "Still loading Stock Manager — your internet connection seems slow right now.";
      }
      if (badgeEl) {
        badgeEl.textContent = "Slow Network";
        badgeEl.classList.remove("hidden");
      }
      if (retryBtn) retryBtn.classList.remove("hidden");
      return;
    }
    if (mode === "stalled") {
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
    if (titleEl) titleEl.textContent = "Stock Manager";
    if (msgEl) msgEl.textContent = "Loading your store…";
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
    if (!window.__stockManagerBooted && !loader.classList.contains("hidden")) {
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
