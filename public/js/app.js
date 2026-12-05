import { logOut, signInEmail, signInGoogle, subscribeAuth } from "./auth.js";
import { initCustomSelects } from "./custom-select.js";
import { initDashboard, renderDashboard } from "./dashboard.js";
import { subscribeProducts, subscribeTransactions } from "./db.js";
import { closeAllModals, hasUnsavedChanges, initModals } from "./modals.js?v=7";
import {
  initProducts,
  renderProductDetail,
  renderProducts,
  requestDeleteProduct,
  startEditProduct
} from "./products.js?v=7";
import {
  hydrateFromCache,
  onStateChange,
  resetStore,
  saveCache,
  setLoading,
  setProducts,
  setTransactions,
  state
} from "./state.js";
import {
  closeFabMenu,
  initTransactions,
  openActionModal,
  renderTransactions,
  syncTransactionProductSelects
} from "./transactions.js?v=7";
import { $, getFriendlyError, notifyError, setSubmitting, showToast } from "./utils.js";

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
  detailAllTxBtn: $("detail-all-tx-btn"),
  txSearch: $("tx-search")
};

let unsubProducts = null;
let unsubTransactions = null;

function clearSubscriptions() {
  if (unsubProducts) unsubProducts();
  if (unsubTransactions) unsubTransactions();
  unsubProducts = null;
  unsubTransactions = null;
}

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
  if (scope === "products" || scope === "loading" || scope === "reset") {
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
  clearSubscriptions();
  clearSessionTimer();
  state.user = user;

  if (!user) {
    clearSessionStart();
    clearLastView();
    closeAllModals();
    closeFabMenu();
    resetStore();
    elements.authPassword.value = "";
    elements.authScreen.classList.remove("hidden");
    elements.appShell.classList.add("hidden");
    return;
  }

  if (!enforceSessionLimit()) {
    state.user = null;
    return;
  }

  elements.authPassword.value = "";
  elements.authScreen.classList.add("hidden");
  elements.appShell.classList.remove("hidden");
  elements.userDisplay.textContent = user.email || user.displayName || "Signed in";
  const hasCache = hydrateFromCache(user.uid);
  if (!hasCache) {
    setLoading(true, true);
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

  unsubProducts = subscribeProducts(
    user.uid,
    (items) => {
      setProducts(items);
      saveCache(user.uid);
    },
    (err) => notifyError("Products listener error", err, "Unable to load products right now.")
  );

  unsubTransactions = subscribeTransactions(
    user.uid,
    (items) => {
      setTransactions(items);
      saveCache(user.uid);
    },
    (err) => notifyError("Transactions listener error", err, "Unable to load transactions right now.")
  );
});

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

// Auth listeners
elements.authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  elements.authError.classList.add("hidden");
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
    }
  });
});

elements.googleBtn.addEventListener("click", async () => {
  elements.authError.classList.add("hidden");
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
    }
  });
});

elements.signoutBtn.addEventListener("click", () => logOut());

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
  if (productRow && !e.target.closest("button")) {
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

window.addEventListener("resize", () => updateNavIndicators(false));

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
