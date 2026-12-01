import { logOut, signInEmail, signInGoogle, subscribeAuth } from "./auth.js";
import { initCustomSelects } from "./custom-select.js";
import { initDashboard, renderDashboard } from "./dashboard.js";
import { subscribeProducts, subscribeTransactions } from "./db.js";
import { closeAllModals, initModals } from "./modals.js";
import {
  initProducts,
  renderProductDetail,
  renderProducts,
  requestDeleteProduct,
  startEditProduct
} from "./products.js";
import { onStateChange, resetStore, setLoading, setProducts, setTransactions, state } from "./state.js";
import {
  closeFabMenu,
  initTransactions,
  openActionModal,
  renderTransactions,
  syncTransactionProductSelects
} from "./transactions.js";
import { $, getFriendlyError, notifyError, setSubmitting } from "./utils.js";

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

export function switchView(viewName) {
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

subscribeAuth((user) => {
  clearSubscriptions();
  state.user = user;

  if (!user) {
    closeAllModals();
    closeFabMenu();
    resetStore();
    elements.authScreen.classList.remove("hidden");
    elements.appShell.classList.add("hidden");
    return;
  }

  elements.authScreen.classList.add("hidden");
  elements.appShell.classList.remove("hidden");
  elements.userDisplay.textContent = user.email || user.displayName || "Signed in";
  setLoading(true, true);

  unsubProducts = subscribeProducts(
    user.uid,
    (items) => setProducts(items),
    (err) => notifyError("Products listener error", err, "Unable to load products right now.")
  );

  unsubTransactions = subscribeTransactions(
    user.uid,
    (items) => setTransactions(items),
    (err) => notifyError("Transactions listener error", err, "Unable to load transactions right now.")
  );
});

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
      await signInEmail(elements.authEmail.value.trim(), elements.authPassword.value);
    } catch (err) {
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
      await signInGoogle();
    } catch (err) {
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

elements.detailAllTxBtn.addEventListener("click", () => {
  const p = state.products.find((item) => item.id === state.selectedProductId);
  switchView("transactions");
  if (p) {
    elements.txSearch.value = p.name;
    renderTransactions();
  }
});
