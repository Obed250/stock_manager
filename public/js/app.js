import { logOut, signInEmail, signInGoogle, subscribeAuth } from "./auth.js";
import { initCustomSelects } from "./custom-select.js";
import { initDashboard, renderDashboard } from "./dashboard.js?v=13";
import {
  saveUserThemePreference,
  subscribeCategories,
  subscribeProducts,
  subscribeTransactions,
  subscribeUserPreferences
} from "./db.js?v=13";
import { closeAllModals, hasUnsavedChanges, initModals } from "./modals.js?v=13";
import { initCardTilt, initSearchDissolveClear, renderListSkeletons, triggerErrorShake } from "./motion.js";
import {
  deriveConnectionState,
  getConnectionFeedback,
  SLOW_LOAD_MS,
  STALL_LOAD_MS
} from "./network.js?v=13";
import {
  initProducts,
  openProductModal,
  renderCategories,
  renderProductDetail,
  renderProducts,
  requestDeleteProduct,
  startEditProduct
} from "./products.js?v=13";
import {
  hydrateFromCache,
  onStateChange,
  resetStore,
  saveCache,
  setCategories,
  setLoading,
  setProducts,
  setTransactions,
  state
} from "./state.js?v=13";
import {
  closeFabMenu,
  initTransactions,
  openActionModal,
  renderTransactions,
  syncTransactionProductSelects
} from "./transactions.js?v=13";
import { $, getActiveTaskCount, getFriendlyError, notifyError, setSubmitting, showToast } from "./utils.js";

const SESSION_KEY = "stock_manager_session_start";
const LAST_VIEW_KEY = "stock_manager_last_view";
const SESSION_MAX_MS = 6 * 60 * 60 * 1000;
let sessionTimer = null;

function saveLastView(viewName, productId = null) {
  try {
    sessionStorage.setItem(LAST_VIEW_KEY, JSON.stringify({ viewName, productId }));
  } catch {
    // ignore
  }
}

function getLastView() {
  try {
    const raw = sessionStorage.getItem(LAST_VIEW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const allowed = new Set(["dashboard", "products", "transactions", "product-detail"]);
    if (!parsed || !allowed.has(parsed.viewName)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearLastView() {
  try {
    sessionStorage.removeItem(LAST_VIEW_KEY);
  } catch {
    // ignore
  }
}

const elements = {
  appLoader: $("app-loader"),
  appLoaderTitle: $("app-loader-title"),
  appLoaderMessage: $("app-loader-message"),
  appLoaderBadge: $("app-loader-badge"),
  appLoaderRetry: $("app-loader-retry"),
  appSyncBar: $("app-sync-bar"),
  syncStatus: $("sync-status"),
  networkBanner: $("network-banner"),
  networkBannerTitle: $("network-banner-title"),
  networkBannerMessage: $("network-banner-message"),
  networkRetryBtn: $("network-retry-btn"),
  authScreen: $("auth-screen"),
  appShell: $("app-shell"),
  userDisplay: $("user-display"),
  authForm: $("auth-form"),
  authEmail: $("auth-email"),
  authPassword: $("auth-password"),
  authError: $("auth-error"),
  authSubmitBtn: $("auth-submit-btn"),
  googleBtn: $("google-signin-btn"),
  signoutBtn: $("signout-btn"),
  fabAddProduct: $("fab-add-product"),
  fabHomeWrap: $("fab-home-wrap"),
  viewAllTxBtn: $("view-all-tx-btn"),
  backToProductsBtn: $("back-to-products-btn"),
  detailSellBtn: $("detail-sell-btn"),
  detailRestockBtn: $("detail-restock-btn"),
  detailEditBtn: $("detail-edit-btn"),
  detailDeleteBtn: $("detail-delete-btn"),
  detailAllTxBtn: $("detail-all-tx-btn"),
  txSearch: $("tx-search")
};

let unsubProducts = null;
let unsubTransactions = null;
let unsubCategories = null;
let unsubPreferences = null;
let authResolved = false;
let hasCachedData = false;
let productsSynced = false;
let transactionsSynced = false;
let categoriesSynced = false;
let syncError = false;
let loadStartedAt = Date.now();
let slowLoadTimer = null;
let stallLoadTimer = null;
let wasOffline = typeof navigator !== "undefined" && navigator.onLine === false;

function clearLoadTimers() {
  if (slowLoadTimer) {
    clearTimeout(slowLoadTimer);
    slowLoadTimer = null;
  }
  if (stallLoadTimer) {
    clearTimeout(stallLoadTimer);
    stallLoadTimer = null;
  }
}

function isWaitingForSync() {
  return (
    !authResolved ||
    (Boolean(state.user) && (!productsSynced || !transactionsSynced || !categoriesSynced))
  );
}

function shouldKeepBootSkeleton() {
  if (!authResolved) return true;
  if (!state.user) return false;
  return !hasCachedData && (!productsSynced || !transactionsSynced);
}

function armLoadTimers() {
  clearLoadTimers();
  loadStartedAt = Date.now();
  slowLoadTimer = setTimeout(() => {
    slowLoadTimer = null;
    refreshNetworkUI();
  }, SLOW_LOAD_MS);
  stallLoadTimer = setTimeout(() => {
    stallLoadTimer = null;
    refreshNetworkUI();
  }, STALL_LOAD_MS);
}

function refreshNetworkUI() {
  const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
  const loading = isWaitingForSync();
  if (!loading) {
    clearLoadTimers();
  }
  const elapsedMs = loading ? Date.now() - loadStartedAt : 0;
  const status = deriveConnectionState({
    online,
    isLoading: loading,
    elapsedMs,
    hasError: syncError
  });
  const stalled = loading && elapsedMs >= STALL_LOAD_MS;
  const feedback = getConnectionFeedback(status, {
    hasCachedData,
    phase: authResolved ? "sync" : "auth",
    stalled
  });

  const keepSkeleton = shouldKeepBootSkeleton();
  if (elements.appShell && !elements.appShell.classList.contains("hidden")) {
    elements.appShell.classList.toggle("is-boot-skeleton", keepSkeleton);
  }

  const showBootNotice = !authResolved && (status === "offline" || status === "slow" || status === "error");
  if (elements.appLoader) {
    elements.appLoader.classList.toggle("hidden", !showBootNotice);
    if (showBootNotice) {
      elements.appLoader.dataset.state = status === "slow" && stalled ? "stalled" : status;
      if (elements.appLoaderTitle) elements.appLoaderTitle.textContent = feedback.loaderTitle;
      if (elements.appLoaderMessage) elements.appLoaderMessage.textContent = feedback.loaderMessage;
      if (elements.appLoaderBadge) {
        elements.appLoaderBadge.textContent =
          status === "slow" ? "Slow Network" : status === "offline" ? "Offline" : "Connection Issue";
        elements.appLoaderBadge.classList.remove("hidden");
      }
      if (elements.appLoaderRetry) {
        elements.appLoaderRetry.classList.toggle("hidden", !feedback.showRetry);
      }
    }
  }

  if (elements.syncStatus) {
    elements.syncStatus.className = `sync-pill ${feedback.pillTone}`;
    elements.syncStatus.innerHTML = `<span class="dot"></span> ${feedback.pillLabel}`;
  }

  if (elements.appSyncBar) {
    const hasBgTask = getActiveTaskCount() > 0;
    const showTopBar = Boolean(state.user) && ((loading && online && !syncError) || hasBgTask);
    elements.appSyncBar.classList.toggle("hidden", !showTopBar);
  }

  if (elements.networkBanner) {
    const showBanner =
      authResolved && Boolean(state.user) && (status === "offline" || status === "slow" || status === "error");
    elements.networkBanner.classList.toggle("hidden", !showBanner);
    elements.networkBanner.classList.toggle("is-offline", status === "offline");
    elements.networkBanner.classList.toggle("is-slow", status === "slow");
    elements.networkBanner.classList.toggle("is-error", status === "error");
    if (showBanner) {
      if (elements.networkBannerTitle) elements.networkBannerTitle.textContent = feedback.bannerTitle;
      if (elements.networkBannerMessage) elements.networkBannerMessage.textContent = feedback.bannerMessage;
    }
  }
}

function clearSubscriptions() {
  if (unsubProducts) unsubProducts();
  if (unsubTransactions) unsubTransactions();
  if (unsubCategories) unsubCategories();
  if (unsubPreferences) unsubPreferences();
  unsubProducts = null;
  unsubTransactions = null;
  unsubCategories = null;
  unsubPreferences = null;
}

function attachSharedStoreListeners() {
  clearSubscriptions();
  productsSynced = false;
  transactionsSynced = false;
  categoriesSynced = false;
  syncError = false;
  armLoadTimers();
  refreshNetworkUI();

  const revealShellIfWaiting = () => {
    if (elements.appShell.classList.contains("hidden") && state.user) {
      elements.appShell.classList.remove("hidden");
      requestAnimationFrame(() => updateNavIndicators(false));
    }
  };

  unsubProducts = subscribeProducts(
    (items) => {
      productsSynced = true;
      syncError = false;
      setProducts(items);
      saveCache();
      revealShellIfWaiting();
      refreshNetworkUI();
    },
    (err) => {
      syncError = true;
      refreshNetworkUI();
      notifyError("Products listener error", err, "Unable to load products right now.");
    }
  );

  unsubTransactions = subscribeTransactions(
    (items) => {
      transactionsSynced = true;
      syncError = false;
      setTransactions(items);
      saveCache();
      revealShellIfWaiting();
      refreshNetworkUI();
    },
    (err) => {
      syncError = true;
      refreshNetworkUI();
      notifyError("Transactions listener error", err, "Unable to load transactions right now.");
    }
  );

  unsubCategories = subscribeCategories(
    (items) => {
      categoriesSynced = true;
      syncError = false;
      setCategories(items);
      saveCache();
      refreshNetworkUI();
    },
    (err) => {
      syncError = true;
      refreshNetworkUI();
      notifyError("Categories listener error", err, "Unable to load categories right now.");
    }
  );

  if (state.user && state.user.uid) {
    const uid = state.user.uid;
    unsubPreferences = subscribeUserPreferences(
      uid,
      (prefs) => {
        const api = window.__stockManagerTheme;
        if (!api || typeof api.setThemeMode !== "function") return;
        const remoteTheme = prefs && prefs.theme;
        if (remoteTheme === "auto" || remoteTheme === "light" || remoteTheme === "dark") {
          if (api.getThemeMode() !== remoteTheme) {
            api.setThemeMode(remoteTheme, { animate: true, persist: true, emit: false });
          }
          return;
        }
        const localSaved = api.getSavedMode && api.getSavedMode();
        if (localSaved === "light" || localSaved === "dark") {
          saveUserThemePreference(uid, localSaved).catch(() => {});
        }
      },
      () => {
        // ignore preference sync errors (e.g. offline or rules pending deploy)
      }
    );
  }
}

function handleNetworkRetry() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    refreshNetworkUI();
    showToast("You're still offline. Check your internet connection.", true);
    return;
  }
  if (!authResolved) {
    window.location.reload();
    return;
  }
  if (state.user) {
    attachSharedStoreListeners();
    showToast("Reconnecting and syncing your store…");
    return;
  }
  window.location.reload();
}

window.__stockManagerBooted = true;
window.__stockManagerRetry = handleNetworkRetry;
armLoadTimers();
refreshNetworkUI();

function updateNavIndicators(animate = false) {
  [".nav-tabs", ".mobile-bottom-nav"].forEach((selector) => {
    const container = document.querySelector(selector);
    if (!container) return;
    const activeBtn = container.querySelector(".active[data-view]");
    if (!activeBtn || activeBtn.offsetWidth === 0) return;

    let indicator = container.querySelector(".nav-indicator");
    if (!indicator) {
      indicator = document.createElement("span");
      indicator.className = "nav-indicator";
      indicator.setAttribute("aria-hidden", "true");
      container.prepend(indicator);
    }

    const x = activeBtn.offsetLeft;
    const w = activeBtn.offsetWidth;
    indicator.style.width = `${w}px`;
    indicator.style.setProperty("--ind-transform", `translateX(${x}px)`);
    indicator.style.transform = `translateX(${x}px)`;

    if (animate) {
      indicator.classList.remove("morphing");
      void indicator.offsetWidth;
      indicator.classList.add("morphing");
    }
  });
}

export function switchView(viewName) {
  const prevView = state.activeView;
  state.activeView = viewName;
  const navTarget = viewName === "product-detail" ? "products" : viewName;
  document.querySelectorAll(".nav-tab, .bottom-nav-btn[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === navTarget);
  });
  document.querySelectorAll(".view").forEach((el) => {
    el.classList.toggle("active", el.id === `view-${viewName}`);
  });
  elements.fabAddProduct.classList.toggle("hidden", viewName !== "products");
  elements.fabHomeWrap.classList.toggle("hidden", viewName !== "dashboard");
  closeFabMenu();
  saveLastView(viewName, viewName === "product-detail" ? state.selectedProductId : null);
  updateNavIndicators(prevView !== viewName);
  if (viewName === "dashboard" && state.user) {
    renderDashboard();
  }
}

onStateChange((scope) => {
  if (scope === "categories") {
    renderCategories();
    renderProducts();
    renderDashboard();
    renderProductDetail(switchView);
    return;
  }
  if (scope === "products" || scope === "loading" || scope === "reset") {
    renderCategories();
    renderProducts();
    syncTransactionProductSelects();
  }
  if (scope === "transactions" || scope === "loading" || scope === "reset") {
    renderTransactions();
  }
  renderDashboard();
  renderProductDetail(switchView);
});

function clearSessionTimer() {
  if (sessionTimer) {
    clearTimeout(sessionTimer);
    sessionTimer = null;
  }
}

function getSessionStart() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const ts = Number(raw);
    return Number.isFinite(ts) && ts > 0 ? ts : null;
  } catch {
    return null;
  }
}

function setSessionStart(ts = Date.now()) {
  try {
    localStorage.setItem(SESSION_KEY, String(ts));
  } catch {
    // ignore storage quota errors
  }
}

function clearSessionStart() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

function enforceSessionLimit() {
  clearSessionTimer();
  let start = getSessionStart();
  if (!start) {
    start = Date.now();
    setSessionStart(start);
  }
  const elapsed = Date.now() - start;
  const remaining = SESSION_MAX_MS - elapsed;
  if (remaining <= 0) {
    clearSessionStart();
    showToast("Your 6-hour session expired. Please sign in again.", true);
    logOut();
    return false;
  }
  sessionTimer = setTimeout(() => {
    clearSessionStart();
    showToast("Your 6-hour session expired. Please sign in again.", true);
    logOut();
  }, remaining);
  return true;
}

subscribeAuth((user) => {
  authResolved = true;
  clearSubscriptions();
  clearSessionTimer();
  state.user = user;

  if (!user) {
    hasCachedData = false;
    productsSynced = false;
    transactionsSynced = false;
    categoriesSynced = false;
    syncError = false;
    clearLoadTimers();
    clearSessionStart();
    clearLastView();
    closeAllModals();
    closeFabMenu();
    resetStore();
    elements.authPassword.value = "";
    elements.authScreen.classList.remove("hidden");
    elements.appShell.classList.add("hidden");
    elements.appShell.classList.remove("is-boot-skeleton");
    refreshNetworkUI();
    return;
  }

  if (!enforceSessionLimit()) {
    state.user = null;
    refreshNetworkUI();
    return;
  }

  elements.authPassword.value = "";
  elements.authScreen.classList.add("hidden");
  elements.userDisplay.textContent = user.email || user.displayName || "Signed in";
  hasCachedData = hydrateFromCache();
  elements.appShell.classList.remove("hidden");
  if (!hasCachedData) {
    setLoading(true, true, true);
  }
  const saved = getLastView();
  if (saved) {
    if (saved.viewName === "product-detail" && saved.productId) {
      state.selectedProductId = saved.productId;
      renderProductDetail(switchView);
    }
    switchView(saved.viewName);
  } else {
    requestAnimationFrame(() => updateNavIndicators(false));
  }

  attachSharedStoreListeners();
});

window.addEventListener("offline", () => {
  wasOffline = true;
  refreshNetworkUI();
});

window.addEventListener("online", () => {
  const recovered = wasOffline;
  wasOffline = false;
  syncError = false;
  if (!authResolved) {
    window.location.reload();
    return;
  }
  if (state.user && (!productsSynced || !transactionsSynced || !categoriesSynced || recovered)) {
    attachSharedStoreListeners();
    if (recovered && !shouldKeepLoaderVisible()) {
      showToast("Back online — syncing latest store data.");
    }
    return;
  }
  refreshNetworkUI();
});

document.addEventListener("hc:tasks-change", () => refreshNetworkUI());

if (elements.networkRetryBtn) {
  elements.networkRetryBtn.addEventListener("click", handleNetworkRetry);
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
  });
}

// Initialize feature modules
initCustomSelects();
initModals();
initDashboard();
initProducts();
initTransactions();
initCardTilt(".kpi-card");
initSearchDissolveClear();

// If boot-guard pre-activated the real shell on refresh, populate exact per-page skeletons right away
if (elements.appShell?.classList.contains("is-boot-skeleton")) {
  renderDashboard();
  renderProducts();
  renderTransactions();
  const detailHist = $("detail-history-list");
  if (detailHist) detailHist.innerHTML = renderListSkeletons(4);
  requestAnimationFrame(() => updateNavIndicators(false));
}

// Auth listeners
elements.authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  elements.authError.classList.add("hidden");
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    elements.authError.textContent = "You're currently offline. Connect to the internet to sign in.";
    elements.authError.classList.remove("hidden");
    return;
  }
  await setSubmitting(elements.authForm, elements.authSubmitBtn, async () => {
    try {
      setSessionStart(Date.now());
      await signInEmail(elements.authEmail.value.trim(), elements.authPassword.value);
      elements.authPassword.value = "";
    } catch (err) {
      clearSessionStart();
      elements.authError.textContent = getFriendlyError(
        err,
        "Sign-in failed. Please contact the admin for support."
      );
      elements.authError.classList.remove("hidden");
      triggerErrorShake(elements.authForm.closest(".auth-card"));
    }
  }, "Signing in…");
});

elements.googleBtn.addEventListener("click", async () => {
  elements.authError.classList.add("hidden");
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    elements.authError.textContent = "You're currently offline. Connect to the internet to sign in.";
    elements.authError.classList.remove("hidden");
    return;
  }
  await setSubmitting(null, elements.googleBtn, async () => {
    try {
      setSessionStart(Date.now());
      await signInGoogle();
    } catch (err) {
      clearSessionStart();
      elements.authError.textContent = getFriendlyError(
        err,
        "Google sign-in failed. Please contact the admin for support."
      );
      elements.authError.classList.remove("hidden");
      triggerErrorShake(elements.authForm.closest(".auth-card"));
    }
  }, "Connecting to Google…");
});

elements.signoutBtn.addEventListener("click", () => {
  setSubmitting(null, elements.signoutBtn, () => logOut(), "Signing out…");
});

// Delegated navigation & product row actions
document.addEventListener("click", (e) => {
  const navBtn = e.target.closest(".nav-tab[data-view], .bottom-nav-btn[data-view]");
  if (navBtn) {
    switchView(navBtn.dataset.view);
    return;
  }

  const sellBtn = e.target.closest("[data-sell-id]");
  if (sellBtn) {
    openActionModal("sale", sellBtn.dataset.sellId);
    return;
  }

  const restockBtn = e.target.closest("[data-restock-id]");
  if (restockBtn) {
    openActionModal("stock_in", restockBtn.dataset.restockId);
    return;
  }

  const addCategoryBtn = e.target.closest("[data-add-category]");
  if (addCategoryBtn) {
    openProductModal(false, addCategoryBtn.dataset.addCategory || "");
    return;
  }

  const editBtn = e.target.closest("[data-edit-id]");
  if (editBtn) {
    startEditProduct(editBtn.dataset.editId);
    return;
  }

  const delBtn = e.target.closest("[data-delete-id]");
  if (delBtn) {
    requestDeleteProduct(delBtn.dataset.deleteId);
    return;
  }

  const productRow = e.target.closest("[data-product-id]");
  if (productRow && !e.target.closest("button, .actions-col, .row-actions")) {
    state.selectedProductId = productRow.dataset.productId;
    renderProductDetail(switchView);
    switchView("product-detail");
  }
});

elements.viewAllTxBtn.addEventListener("click", () => switchView("transactions"));
elements.backToProductsBtn.addEventListener("click", () => switchView("products"));

elements.detailSellBtn.addEventListener("click", () => {
  if (state.selectedProductId) openActionModal("sale", state.selectedProductId);
});

elements.detailRestockBtn.addEventListener("click", () => {
  if (state.selectedProductId) openActionModal("stock_in", state.selectedProductId);
});

elements.detailEditBtn.addEventListener("click", () => {
  if (state.selectedProductId) startEditProduct(state.selectedProductId);
});

if (elements.detailDeleteBtn) {
  elements.detailDeleteBtn.addEventListener("click", () => {
    if (state.selectedProductId) requestDeleteProduct(state.selectedProductId);
  });
}

window.addEventListener("resize", () => updateNavIndicators(false));

document.addEventListener("click", (e) => {
  const toggleBtn = e.target.closest(".theme-toggle");
  if (!toggleBtn) return;
  if (window.__stockManagerTheme && typeof window.__stockManagerTheme.toggleTheme === "function") {
    window.__stockManagerTheme.toggleTheme();
  }
});

window.addEventListener("hc:theme-mode-change", (e) => {
  const mode = e && e.detail && e.detail.mode;
  if (!state.user || !state.user.uid) return;
  if (mode !== "auto" && mode !== "light" && mode !== "dark") return;
  saveUserThemePreference(state.user.uid, mode).catch(() => {
    // silently ignore offline/permission failures; local preference remains saved
  });
});

window.addEventListener("beforeunload", (e) => {
  if (hasUnsavedChanges()) {
    e.preventDefault();
    e.returnValue = "";
  }
});

elements.detailAllTxBtn.addEventListener("click", () => {
  const p = state.products.find((item) => item.id === state.selectedProductId);
  switchView("transactions");
  if (p) {
    elements.txSearch.value = p.name;
    renderTransactions();
  }
});
