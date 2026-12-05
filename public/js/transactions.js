import { recordExpense, recordSale, recordStockIn } from "./db.js";
import { closeModal, openModal, openScannerModal } from "./modals.js?v=6";
import { paginateItems, renderPagination } from "./pagination.js";
import { state } from "./state.js";
import {
  $,
  capitalize,
  escapeHtml,
  formatDateTime,
  formatMoney,
  formatPayment,
  normalizeUnit,
  notifyError,
  parseNonNegativeNumber,
  parsePositiveNumber,
  requireNonEmptyString,
  setSubmitting,
  showToast
} from "./utils.js";

const elements = {
  fabHomeWrap: $("fab-home-wrap"),
  fabHomeBtn: $("fab-home-actions"),
  fabActionMenu: $("fab-action-menu"),
  txTbody: $("tx-tbody"),
  txPagination: $("tx-pagination"),
  txSearch: $("tx-search"),
  txSearchBtn: $("tx-search-btn"),
  filterPillsWrap: document.querySelector(".filter-pills"),
  saleForm: $("sale-form"),
  saleSubmit: $("sale-submit-btn"),
  saleProduct: $("sale-product"),
  saleQty: $("sale-qty"),
  saleUnitPrice: $("sale-unit-price"),
  salePayment: $("sale-payment"),
  saleParty: $("sale-party"),
  saleNote: $("sale-note"),
  saleLookup: $("sale-lookup"),
  saleLookupHint: $("sale-lookup-hint"),
  scanSaleBtn: $("scan-sale-btn"),
  stockinForm: $("stockin-form"),
  stockinSubmit: $("stockin-submit-btn"),
  stockinProduct: $("stockin-product"),
  stockinQty: $("stockin-qty"),
  stockinUnitPrice: $("stockin-unit-price"),
  stockinPayment: $("stockin-payment"),
  stockinParty: $("stockin-party"),
  stockinNote: $("stockin-note"),
  stockinLookup: $("stockin-lookup"),
  stockinLookupHint: $("stockin-lookup-hint"),
  stockinTotalPreview: $("stockin-total-preview"),
  scanStockinBtn: $("scan-stockin-btn"),
  expenseForm: $("expense-form"),
  expenseSubmit: $("expense-submit-btn"),
  expenseCategory: $("expense-category"),
  expenseOther: $("expense-other"),
  expenseAmount: $("expense-amount"),
  expensePayment: $("expense-payment"),
  expenseParty: $("expense-party"),
  expenseNote: $("expense-note")
};

function getStockModalElements(prefix) {
  if (prefix === "sale") {
    return {
      modalId: "sale-modal",
      form: elements.saleForm,
      submit: elements.saleSubmit,
      product: elements.saleProduct,
      qty: elements.saleQty,
      unitPrice: elements.saleUnitPrice,
      payment: elements.salePayment,
      party: elements.saleParty,
      note: elements.saleNote,
      lookup: elements.saleLookup,
      lookupHint: elements.saleLookupHint,
      totalPreview: null,
      scanBtn: elements.scanSaleBtn
    };
  }
  return {
    modalId: "stockin-modal",
    form: elements.stockinForm,
    submit: elements.stockinSubmit,
    product: elements.stockinProduct,
    qty: elements.stockinQty,
    unitPrice: elements.stockinUnitPrice,
    payment: elements.stockinPayment,
    party: elements.stockinParty,
    note: elements.stockinNote,
    lookup: elements.stockinLookup,
    lookupHint: elements.stockinLookupHint,
    totalPreview: elements.stockinTotalPreview,
    scanBtn: elements.scanStockinBtn
  };
}

export function closeFabMenu() {
  elements.fabActionMenu.classList.add("hidden");
  elements.fabHomeWrap.classList.remove("open");
  elements.fabHomeBtn.setAttribute("aria-expanded", "false");
}

function syncModalPrice(prefix) {
  const m = getStockModalElements(prefix);
  const product = state.products.find((p) => p.id === m.product.value);
  if (!product) {
    m.unitPrice.value = "";
    return;
  }
  m.unitPrice.value = prefix === "sale" ? product.sellingPrice : product.costPrice;
}

function updateModalTotal(prefix) {
  const m = getStockModalElements(prefix);
  if (!m.totalPreview) return;
  const qty = Number(m.qty.value) || 0;
  const price = Number(m.unitPrice.value) || 0;
  m.totalPreview.textContent = formatMoney(qty * price);
}

function resetStockModal(prefix, preselectProductId = "") {
  const m = getStockModalElements(prefix);
  m.qty.value = "1";
  m.party.value = "";
  m.note.value = "";
  m.lookup.value = "";
  m.lookupHint.classList.add("hidden");
  m.lookupHint.textContent = "";
  if (preselectProductId) {
    m.product.value = preselectProductId;
    const product = state.products.find((p) => p.id === preselectProductId);
    if (product) {
      m.lookup.value = product.sku || product.name;
      m.lookupHint.textContent = `Selected: ${product.name} (Stock: ${Number(product.currentStock) || 0} ${normalizeUnit(product.unit)})`;
      m.lookupHint.classList.remove("hidden");
    }
  }
  m.product.dispatchEvent(new Event("change", { bubbles: true }));
  syncModalPrice(prefix);
  updateModalTotal(prefix);
}

export function openActionModal(type, preselectProductId = "") {
  closeFabMenu();
  if (type === "sale") {
    resetStockModal("sale", preselectProductId);
    openModal("sale-modal");
    return;
  }
  if (type === "stock_in") {
    resetStockModal("stockin", preselectProductId);
    openModal("stockin-modal");
    return;
  }
  if (type === "expense") {
    openModal("expense-modal");
    elements.expenseAmount.focus();
  }
}

export function syncTransactionProductSelects() {
  ["sale", "stockin"].forEach((prefix) => {
    const m = getStockModalElements(prefix);
    const currentVal = m.product.value;
    if (state.products.length === 0) {
      m.product.innerHTML = `<option value="">-- Register a product first --</option>`;
    } else {
      m.product.innerHTML = state.products
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (Stock: ${Number(p.currentStock) || 0} ${escapeHtml(normalizeUnit(p.unit))})</option>`
        )
        .join("");
      if (currentVal && state.products.some((p) => p.id === currentVal)) {
        m.product.value = currentVal;
      }
    }
    syncModalPrice(prefix);
    updateModalTotal(prefix);
  });
}

function findProductByCodeOrName(rawQuery) {
  const q = (rawQuery || "").trim().slice(0, 100).toLowerCase();
  if (!q) return null;
  const exactSku = state.products.find((p) => (p.sku || "").trim().toLowerCase() === q);
  if (exactSku) return exactSku;
  const exactName = state.products.find((p) => (p.name || "").trim().toLowerCase() === q);
  if (exactName) return exactName;
  return state.products.find(
    (p) =>
      (p.sku || "").toLowerCase().includes(q) ||
      (p.name || "").toLowerCase().includes(q)
  );
}

function applyProductLookup(prefix, rawQuery, fromScanner = false) {
  const m = getStockModalElements(prefix);
  const match = findProductByCodeOrName(rawQuery);
  if (!rawQuery.trim()) {
    m.lookupHint.classList.add("hidden");
    m.lookupHint.textContent = "";
    return;
  }
  m.lookupHint.classList.remove("hidden");
  if (match) {
    m.product.value = match.id;
    syncModalPrice(prefix);
    updateModalTotal(prefix);
    m.lookupHint.textContent = `Matched: ${match.name} (Stock: ${Number(match.currentStock) || 0} ${normalizeUnit(match.unit)})`;
    if (fromScanner) showToast(`Scanned: ${match.name}`);
  } else {
    m.lookupHint.textContent = `No product matched "${rawQuery.trim()}". Select from list or register it in Products.`;
    if (fromScanner) showToast(`Code "${rawQuery.trim()}" not found in products.`, true);
  }
}

function setupStockModal(prefix, { dbAction, priceLabel, successMessage, errorFallback }) {
  const m = getStockModalElements(prefix);

  m.product.addEventListener("change", () => {
    syncModalPrice(prefix);
    updateModalTotal(prefix);
  });

  [m.qty, m.unitPrice].forEach((el) => {
    el.addEventListener("input", () => updateModalTotal(prefix));
  });

  m.lookup.addEventListener("input", (e) => applyProductLookup(prefix, e.target.value, false));
  m.lookup.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyProductLookup(prefix, e.target.value, false);
    }
  });

  m.scanBtn.addEventListener("click", () => {
    openScannerModal((code) => {
      m.lookup.value = code;
      applyProductLookup(prefix, code, true);
    });
  });

  m.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) return;
    await setSubmitting(m.form, m.submit, async () => {
      try {
        const productId = requireNonEmptyString(m.product.value, "Product", 128);
        const quantity = parsePositiveNumber(m.qty.value, "Quantity");
        const unitPrice = parseNonNegativeNumber(m.unitPrice.value, priceLabel);
        await dbAction(state.user.uid, {
          productId,
          quantity,
          unitPrice,
          paymentMethod: m.payment.value,
          partyName: m.party.value.trim().slice(0, 120),
          note: m.note.value.trim().slice(0, 500)
        });
        showToast(successMessage);
        resetStockModal(prefix);
        closeModal(m.modalId);
      } catch (err) {
        notifyError(`${prefix} submit error`, err, errorFallback);
      }
    });
  });
}

function syncExpenseOtherField() {
  const isOther = elements.expenseCategory.value === "other";
  elements.expenseOther.classList.toggle("hidden", !isOther);
  elements.expenseOther.required = isOther;
  if (!isOther) elements.expenseOther.value = "";
}

export function renderTransactions() {
  if (state.transactionsLoading) {
    elements.txTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Loading transactions...</td></tr>`;
    elements.txPagination.classList.add("hidden");
    return;
  }

  const search = elements.txSearch.value.trim().slice(0, 100).toLowerCase();
  const filtered = state.transactions.filter((tx) => {
    if (state.txFilter !== "all" && tx.type !== state.txFilter) return false;
    if (!search) return true;
    return (
      (tx.productName || "").toLowerCase().includes(search) ||
      (tx.partyName || "").toLowerCase().includes(search) ||
      (tx.expenseCategory || "").toLowerCase().includes(search) ||
      (tx.note || "").toLowerCase().includes(search)
    );
  });

  const paged = paginateItems(filtered, state.txPage, state.txPageSize);
  state.txPage = renderPagination({
    containerEl: elements.txPagination,
    currentPage: paged.safePage,
    pageSize: state.txPageSize,
    totalItems: paged.totalItems,
    onPageChange: (nextPage) => {
      state.txPage = nextPage;
      renderTransactions();
    },
    onPageSizeChange: (nextSize) => {
      state.txPageSize = nextSize;
      state.txPage = 1;
      renderTransactions();
    }
  });

  if (paged.pageItems.length === 0) {
    const msg = state.transactions.length === 0
      ? "No transactions recorded yet."
      : "No transactions match your filter.";
    elements.txTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">${msg}</td></tr>`;
    return;
  }

  elements.txTbody.innerHTML = paged.pageItems
    .map((tx) => {
      let typeBadge = `<span class="badge badge-info">Stock In</span>`;
      if (tx.type === "sale") typeBadge = `<span class="badge badge-ok">Sale</span>`;
      if (tx.type === "expense") typeBadge = `<span class="badge badge-warn">Expense</span>`;

      const itemCol =
        tx.type === "expense"
          ? `<strong>${escapeHtml(capitalize(tx.expenseCategory || "other"))}</strong>`
          : `<strong>${escapeHtml(tx.productName || "Product")}</strong>`;

      const qtyCol = tx.type === "expense" ? "—" : `${tx.quantity} × ${formatMoney(tx.unitPrice)}`;
      const partyParts = [formatPayment(tx.paymentMethod), tx.partyName].filter(Boolean);

      return `
      <tr>
        <td>${formatDateTime(tx.occurredAt)}</td>
        <td>${typeBadge}</td>
        <td>
          ${itemCol}
          ${tx.note ? `<div class="list-item-sub">${escapeHtml(tx.note)}</div>` : ""}
        </td>
        <td class="num">${escapeHtml(qtyCol)}</td>
        <td>${escapeHtml(partyParts.join(" • "))}</td>
        <td class="num"><strong>${formatMoney(tx.totalAmount)}</strong></td>
      </tr>`;
    })
    .join("");
}

export function initTransactions() {
  elements.fabHomeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = elements.fabActionMenu.classList.toggle("hidden");
    elements.fabHomeWrap.classList.toggle("open", !isHidden);
    elements.fabHomeBtn.setAttribute("aria-expanded", String(!isHidden));
  });

  elements.fabActionMenu.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-quick-tx]");
    if (btn) openActionModal(btn.dataset.quickTx);
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#fab-home-wrap")) closeFabMenu();
  });

  setupStockModal("sale", {
    dbAction: recordSale,
    priceLabel: "Unit selling price",
    successMessage: "Sale recorded and stock updated.",
    errorFallback: "Could not record sale. Please try again."
  });

  setupStockModal("stockin", {
    dbAction: recordStockIn,
    priceLabel: "Unit cost price",
    successMessage: "Stock-in recorded and inventory updated.",
    errorFallback: "Could not record stock-in. Please try again."
  });

  elements.expenseCategory.addEventListener("change", syncExpenseOtherField);

  elements.expenseForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) return;
    await setSubmitting(elements.expenseForm, elements.expenseSubmit, async () => {
      try {
        const category = elements.expenseCategory.value;
        const totalAmount = parsePositiveNumber(elements.expenseAmount.value, "Expense amount");
        const reason = requireNonEmptyString(elements.expenseNote.value, "Expense reason", 500);
        const otherSpec = category === "other"
          ? requireNonEmptyString(elements.expenseOther.value, "Other expense specification", 100)
          : "";
        const combinedNote = category === "other" ? `${otherSpec} — ${reason}` : reason;

        await recordExpense(state.user.uid, {
          expenseCategory: category,
          totalAmount,
          paymentMethod: elements.expensePayment.value,
          partyName: elements.expenseParty.value.trim().slice(0, 120),
          note: combinedNote.slice(0, 500)
        });
        showToast("Expense recorded.");
        elements.expenseAmount.value = "";
        elements.expenseParty.value = "";
        elements.expenseNote.value = "";
        elements.expenseOther.value = "";
        elements.expenseCategory.value = "rent";
        syncExpenseOtherField();
        closeModal("expense-modal");
      } catch (err) {
        notifyError("Expense error", err, "Could not record expense. Please try again.");
      }
    });
  });

  elements.filterPillsWrap?.addEventListener("click", (e) => {
    const pill = e.target.closest(".filter-pill");
    if (!pill) return;
    state.txFilter = pill.dataset.txFilter;
    state.txPage = 1;
    elements.filterPillsWrap.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
    pill.classList.add("active");
    renderTransactions();
  });

  elements.txSearch.addEventListener("input", () => {
    state.txPage = 1;
    renderTransactions();
  });

  elements.txSearchBtn.addEventListener("click", () => {
    state.txPage = 1;
    renderTransactions();
    elements.txSearch.focus();
  });
}
