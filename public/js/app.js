import {
  logOut,
  signInEmail,
  signInGoogle,
  subscribeAuth
} from "./auth.js";
import {
  recordExpense,
  recordSale,
  recordStockIn,
  registerProduct,
  removeProduct,
  subscribeProducts,
  subscribeTransactions,
  updateProduct,
  updateProductImages
} from "./db.js";
import { startScanner, stopScanner } from "./scanner.js";
import { deleteProductImages, uploadProductImages } from "./storage.js";

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50, 100];

const state = {
  user: null,
  authMode: "signin",
  activeView: "dashboard",
  timeframeDays: 1,
  chartMetric: "sales",
  selectedProductId: null,
  selectedImageFile: null,
  removeExistingImage: false,
  productsPage: 1,
  productsPageSize: 10,
  recentTxPage: 1,
  recentTxPageSize: 10,
  txPage: 1,
  txPageSize: 10,
  txFilter: "all",
  products: [],
  transactions: [],
  unsubProducts: null,
  unsubTransactions: null,
  toastTimer: null
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatMoney(num) {
  const n = Number(num) || 0;
  return `${n.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })} RWF`;
}

function formatDateTime(ts) {
  if (!ts) return "Just now";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getTxTimestampMs(ts) {
  if (!ts) return Date.now();
  return typeof ts.toDate === "function" ? ts.toDate().getTime() : new Date(ts).getTime();
}

function formatTrendPill(el, current, previous, invertColor = false) {
  if (previous === 0 && current === 0) {
    el.textContent = "— 0%";
    el.className = "trend-pill neutral";
    return;
  }
  if (previous === 0) {
    el.textContent = current > 0 ? "▲ New" : "▼ New";
    el.className = `trend-pill ${invertColor ? "down" : "up"}`;
    return;
  }
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.abs(pct).toFixed(1).replace(/\.0$/, "");
  if (pct > 0.5) {
    el.textContent = `▲ ${rounded}%`;
    el.className = `trend-pill ${invertColor ? "down" : "up"}`;
  } else if (pct < -0.5) {
    el.textContent = `▼ ${rounded}%`;
    el.className = `trend-pill ${invertColor ? "up" : "down"}`;
  } else {
    el.textContent = "— 0%";
    el.className = "trend-pill neutral";
  }
}

function showToast(message, isError = false) {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = isError ? "toast error" : "toast";
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 3500);
}

// ---------- Navigation & View Switching ----------

function switchView(viewName) {
  state.activeView = viewName;
  const navTarget = viewName === "product-detail" ? "products" : viewName;
  document.querySelectorAll(".nav-tab, .bottom-nav-btn[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === navTarget);
  });
  document.querySelectorAll(".view").forEach((el) => {
    el.classList.toggle("active", el.id === `view-${viewName}`);
  });
  $("fab-add-product").classList.toggle("hidden", viewName !== "products");
  $("fab-home-wrap").classList.toggle("hidden", viewName !== "dashboard");
  closeFabMenu();
}

function closeFabMenu() {
  $("fab-action-menu").classList.add("hidden");
  $("fab-home-wrap").classList.remove("open");
  $("fab-home-actions").setAttribute("aria-expanded", "false");
}

function closeModal(modalId) {
  $(modalId).classList.add("hidden");
}

function syncModalPrice(prefix) {
  const productId = $(`${prefix}-product`).value;
  const product = state.products.find((p) => p.id === productId);
  if (!product) {
    $(`${prefix}-unit-price`).value = "";
    return;
  }
  $(`${prefix}-unit-price`).value =
    prefix === "sale" ? product.sellingPrice : product.costPrice;
}

function updateModalTotal(prefix) {
  const previewEl = $(`${prefix}-total-preview`);
  if (!previewEl) return;
  const qty = Number($(`${prefix}-qty`).value) || 0;
  const price = Number($(`${prefix}-unit-price`).value) || 0;
  previewEl.textContent = formatMoney(qty * price);
}

function openActionModal(type, preselectProductId = "") {
  closeFabMenu();
  if (type === "sale") {
    $("sale-qty").value = "1";
    $("sale-party").value = "";
    $("sale-note").value = "";
    $("sale-lookup").value = "";
    $("sale-lookup-hint").classList.add("hidden");
    if (preselectProductId) $("sale-product").value = preselectProductId;
    syncModalPrice("sale");
    updateModalTotal("sale");
    $("sale-modal").classList.remove("hidden");
    return;
  }
  if (type === "stock_in") {
    $("stockin-qty").value = "1";
    $("stockin-party").value = "";
    $("stockin-note").value = "";
    $("stockin-lookup").value = "";
    $("stockin-lookup-hint").classList.add("hidden");
    if (preselectProductId) $("stockin-product").value = preselectProductId;
    syncModalPrice("stockin");
    updateModalTotal("stockin");
    $("stockin-modal").classList.remove("hidden");
    return;
  }
  if (type === "expense") {
    $("expense-modal").classList.remove("hidden");
    $("expense-amount").focus();
  }
}

function openProductDetail(productId) {
  state.selectedProductId = productId;
  renderProductDetail();
  switchView("product-detail");
}

const PLACEHOLDER_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`;

function renderThumbHtml(product, className = "prod-thumb-box") {
  const src = product?.thumbUrl || product?.imageUrl;
  if (src) {
    return `<div class="${className}"><img src="${escapeHtml(src)}" alt="${escapeHtml(product.name)}" loading="lazy" /></div>`;
  }
  return `<div class="${className}" aria-hidden="true">${PLACEHOLDER_ICON}</div>`;
}

function getStockStatusBadge(stock, threshold) {
  if (stock <= 0) return `<span class="badge badge-danger">Out of Stock</span>`;
  if (stock <= threshold) return `<span class="badge badge-warn">Low Stock</span>`;
  return `<span class="badge badge-ok">In Stock</span>`;
}

function renderProductDetail() {
  if (!state.selectedProductId) return;
  const p = state.products.find((item) => item.id === state.selectedProductId);
  if (!p) {
    if (state.activeView === "product-detail") switchView("products");
    return;
  }

  const stock = Number(p.currentStock) || 0;
  const threshold = Number(p.lowStockThreshold) || 0;
  const meta = [p.sku ? `SKU: ${p.sku}` : "", p.category || "", `Unit: ${p.unit || "pcs"}`]
    .filter(Boolean)
    .join(" • ");

  $("detail-name").textContent = p.name;
  $("detail-meta").textContent = meta;
  const detailImgSrc = p.imageUrl || p.thumbUrl;
  $("detail-image-wrap").innerHTML = detailImgSrc
    ? `<img src="${escapeHtml(detailImgSrc)}" alt="${escapeHtml(p.name)}" loading="lazy" />`
    : PLACEHOLDER_ICON;
  $("detail-stock").textContent = `${stock} ${p.unit || "pcs"}`;
  $("detail-status-wrap").innerHTML = getStockStatusBadge(stock, threshold);
  $("detail-price").textContent = formatMoney(p.sellingPrice);
  $("detail-unit-sub").textContent = `per ${p.unit || "pcs"}`;
  $("detail-cost").textContent = formatMoney(p.costPrice);
  $("detail-threshold").textContent = `${threshold} ${p.unit || "pcs"}`;

  const history = state.transactions
    .filter((tx) => tx.productId === p.id)
    .slice(0, 5);

  const listEl = $("detail-history-list");
  if (history.length === 0) {
    listEl.innerHTML = `<p class="empty-state">No stock movements recorded for this product yet.</p>`;
  } else {
    listEl.innerHTML = history
      .map((tx) => {
        const isSale = tx.type === "sale";
        const badge = isSale
          ? `<span class="badge badge-ok">Sale (-${tx.quantity})</span>`
          : `<span class="badge badge-info">Stock In (+${tx.quantity})</span>`;
        const details = [
          `${tx.quantity} × ${formatMoney(tx.unitPrice)}`,
          formatPayment(tx.paymentMethod),
          tx.partyName || "",
          formatDateTime(tx.occurredAt)
        ]
          .filter(Boolean)
          .join(" • ");
        return `
        <div class="list-item">
          <div class="list-item-main">
            <span class="list-item-title">${badge}</span>
            <span class="list-item-sub">${escapeHtml(details)}</span>
          </div>
          <strong>${formatMoney(tx.totalAmount)}</strong>
        </div>`;
      })
      .join("");
  }
}

// Modal helpers handled by openActionModal / syncModalPrice / updateModalTotal

// ---------- Rendering ----------

const TIMEFRAME_LABELS = {
  1: "last 24 hours",
  3: "last 3 days",
  7: "last 7 days",
  30: "last 30 days",
  365: "last 12 months"
};

function summarizePeriod(txs) {
  let salesTotal = 0;
  let salesCount = 0;
  let cogsTotal = 0;
  let expensesTotal = 0;
  let expensesCount = 0;

  for (const tx of txs) {
    if (tx.type === "sale") {
      salesTotal += Number(tx.totalAmount) || 0;
      cogsTotal += (Number(tx.quantity) || 0) * (Number(tx.costPriceAtSale) || 0);
      salesCount += 1;
    } else if (tx.type === "expense") {
      expensesTotal += Number(tx.totalAmount) || 0;
      expensesCount += 1;
    }
  }

  const grossProfit = salesTotal - cogsTotal;
  const netProfit = grossProfit - expensesTotal;
  return { salesTotal, salesCount, expensesTotal, expensesCount, grossProfit, netProfit };
}

function renderDashboard() {
  const days = state.timeframeDays;
  const nowMs = Date.now();
  const windowMs = days * 24 * 60 * 60 * 1000;
  const currentStart = nowMs - windowMs;
  const prevStart = nowMs - windowMs * 2;

  const currentTxs = [];
  const prevTxs = [];

  for (const tx of state.transactions) {
    const t = getTxTimestampMs(tx.occurredAt);
    if (t >= currentStart) currentTxs.push(tx);
    else if (t >= prevStart) prevTxs.push(tx);
  }

  const cur = summarizePeriod(currentTxs);
  const prev = summarizePeriod(prevTxs);
  const periodLabel = TIMEFRAME_LABELS[days] || `last ${days} days`;

  $("overview-subtitle").textContent = `Performance for ${periodLabel} & current stock health`;

  $("kpi-sales").textContent = formatMoney(cur.salesTotal);
  $("kpi-sales-sub").textContent = `${cur.salesCount} sale${cur.salesCount === 1 ? "" : "s"} (${periodLabel})`;
  formatTrendPill($("trend-sales"), cur.salesTotal, prev.salesTotal, false);

  $("kpi-expenses").textContent = formatMoney(cur.expensesTotal);
  $("kpi-expenses-sub").textContent = `${cur.expensesCount} expense${cur.expensesCount === 1 ? "" : "s"} (${periodLabel})`;
  formatTrendPill($("trend-expenses"), cur.expensesTotal, prev.expensesTotal, true);

  const profitEl = $("kpi-profit");
  profitEl.textContent = formatMoney(cur.netProfit);
  profitEl.classList.toggle("positive", cur.netProfit > 0);
  profitEl.classList.toggle("negative", cur.netProfit < 0);
  $("kpi-profit-sub").textContent = `Gross profit: ${formatMoney(cur.grossProfit)}`;
  formatTrendPill($("trend-profit"), cur.netProfit, prev.netProfit, false);

  const lowStockItems = state.products
    .filter((p) => (Number(p.currentStock) || 0) <= (Number(p.lowStockThreshold) || 0))
    .sort((a, b) => (Number(a.currentStock) || 0) - (Number(b.currentStock) || 0));

  const inventoryValue = state.products.reduce(
    (sum, p) => sum + (Number(p.currentStock) || 0) * (Number(p.costPrice) || 0),
    0
  );

  $("kpi-low-stock").textContent = String(lowStockItems.length);
  $("kpi-inventory-val").textContent = `Stock cost value: ${formatMoney(inventoryValue)}`;
  const stockTrendEl = $("trend-stock");
  if (lowStockItems.length > 0) {
    stockTrendEl.textContent = "Attention";
    stockTrendEl.className = "trend-pill down";
  } else {
    stockTrendEl.textContent = "Healthy";
    stockTrendEl.className = "trend-pill up";
  }
  const totalProducts = state.products.length;
  const healthyPct = totalProducts === 0
    ? 100
    : Math.max(0, Math.round(((totalProducts - lowStockItems.length) / totalProducts) * 100));
  const healthFill = $("stock-health-fill");
  healthFill.style.width = `${healthyPct}%`;
  healthFill.style.background = lowStockItems.length > 0 ? "var(--warn)" : "var(--success)";

  $("low-stock-badge").textContent = String(lowStockItems.length);

  renderCardSparkline("spark-sales", "sales", nowMs, windowMs, "#2563eb");
  renderCardSparkline("spark-expenses", "expenses", nowMs, windowMs, "#f59e0b");
  renderCardSparkline("spark-profit", "profit", nowMs, windowMs, "#15803d");

  const lowStockList = $("low-stock-list");
  if (lowStockItems.length === 0) {
    lowStockList.innerHTML = `<p class="empty-state">All products are well stocked.</p>`;
  } else {
    lowStockList.innerHTML = lowStockItems
      .map(
        (p) => `
      <div class="list-item clickable-item" data-product-id="${escapeHtml(p.id)}">
        <div class="list-item-main">
          <span class="list-item-title">${escapeHtml(p.name)}</span>
          <span class="list-item-sub">Stock: <strong>${p.currentStock} ${escapeHtml(p.unit)}</strong> (Alert at ${p.lowStockThreshold})</span>
        </div>
        <button type="button" class="btn btn-outline btn-xs" data-restock-id="${escapeHtml(p.id)}">Restock</button>
      </div>`
      )
      .join("");
  }

  const recentList = $("recent-tx-list");
  state.recentTxPage = renderPagination({
    containerEl: $("recent-tx-pagination"),
    currentPage: state.recentTxPage,
    pageSize: state.recentTxPageSize,
    totalItems: state.transactions.length,
    onPageChange: (nextPage) => {
      state.recentTxPage = nextPage;
      renderDashboard();
    },
    onPageSizeChange: (nextSize) => {
      state.recentTxPageSize = nextSize;
      state.recentTxPage = 1;
      renderDashboard();
    }
  });

  const recent = state.transactions.slice(
    (state.recentTxPage - 1) * state.recentTxPageSize,
    state.recentTxPage * state.recentTxPageSize
  );
  if (recent.length === 0) {
    recentList.innerHTML = `<p class="empty-state">No transactions recorded yet.</p>`;
  } else {
    recentList.innerHTML = recent
      .map((tx) => {
        const label =
          tx.type === "expense"
            ? `Expense: ${capitalize(tx.expenseCategory || "other")}`
            : `${tx.type === "sale" ? "Sale" : "Stock In"}: ${tx.productName || "Product"}`;
        const sub =
          tx.type === "expense"
            ? `${formatPayment(tx.paymentMethod)}${tx.partyName ? ` • ${tx.partyName}` : ""}`
            : `${tx.quantity} × ${formatMoney(tx.unitPrice)} • ${formatPayment(tx.paymentMethod)}`;
        return `
        <div class="list-item">
          <div class="list-item-main">
            <span class="list-item-title">${escapeHtml(label)}</span>
            <span class="list-item-sub">${escapeHtml(sub)} • ${formatDateTime(tx.occurredAt)}</span>
          </div>
          <strong>${formatMoney(tx.totalAmount)}</strong>
        </div>`;
      })
      .join("");
  }
}

function buildSmoothPath(points) {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function renderCardSparkline(containerId, metric, nowMs, windowMs, color) {
  const el = $(containerId);
  const days = state.timeframeDays;
  const bucketCount = days === 1 ? 6 : days === 3 ? 3 : days === 7 ? 7 : days === 30 ? 6 : 12;
  const bucketMs = windowMs / bucketCount;
  const currentStart = nowMs - windowMs;
  const prevStart = nowMs - windowMs * 2;

  const curBuckets = new Array(bucketCount).fill(0);
  const prevBuckets = new Array(bucketCount).fill(0);

  for (const tx of state.transactions) {
    const t = getTxTimestampMs(tx.occurredAt);
    const val = getTxMetricValue(tx, metric);
    if (t >= currentStart && t <= nowMs + 60000) {
      const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((t - currentStart) / bucketMs)));
      curBuckets[idx] += val;
    } else if (t >= prevStart && t < currentStart) {
      const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((t - prevStart) / bucketMs)));
      prevBuckets[idx] += val;
    }
  }

  const allVals = [...curBuckets, ...prevBuckets];
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(...allVals, 1);
  const range = maxVal - minVal || 1;

  const W = Math.max(220, Math.round(el.clientWidth || 260));
  const H = 64;
  const padX = 6;
  const padY = 8;
  const chartW = W - padX * 2;
  const chartH = H - padY * 2;

  const mapPts = (arr) =>
    arr.map((v, i) => ({
      x: padX + (bucketCount === 1 ? chartW / 2 : (i / (bucketCount - 1)) * chartW),
      y: padY + chartH - ((v - minVal) / range) * chartH,
      v
    }));

  const curPts = mapPts(curBuckets);
  const prevPts = mapPts(prevBuckets);
  const curPath = buildSmoothPath(curPts);
  const prevPath = buildSmoothPath(prevPts);
  const areaPath = `${curPath} L ${curPts[curPts.length - 1].x.toFixed(1)} ${(padY + chartH).toFixed(1)} L ${curPts[0].x.toFixed(1)} ${(padY + chartH).toFixed(1)} Z`;
  const gradId = `grad-${containerId}`;
  const baseY = (padY + chartH).toFixed(1);
  const midY = (padY + chartH / 2).toFixed(1);

  const dots = curPts
    .map((pt, i) => {
      const isLast = i === curPts.length - 1;
      return `<circle class="spark-dot" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isLast ? 2.8 : 2}" fill="${isLast ? color : "#ffffff"}" stroke="${color}" stroke-width="1.4"><title>${formatMoney(pt.v)}</title></circle>`;
    })
    .join("");

  el.innerHTML = `
  <svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <defs>
      <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.16" />
        <stop offset="100%" stop-color="${color}" stop-opacity="0.01" />
      </linearGradient>
    </defs>
    <line x1="${padX}" y1="${midY}" x2="${W - padX}" y2="${midY}" stroke="#e2e8f0" stroke-width="0.75" stroke-dasharray="2 3" />
    <line x1="${padX}" y1="${baseY}" x2="${W - padX}" y2="${baseY}" stroke="#e2e8f0" stroke-width="0.75" />
    <path class="spark-area" d="${areaPath}" fill="url(#${gradId})" />
    <path class="spark-line-prev" d="${prevPath}" fill="none" stroke="#94a3b8" stroke-width="1.15" stroke-dasharray="2.5 3" stroke-linecap="round" />
    <path class="spark-line-cur" pathLength="100" d="${curPath}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" />
    ${dots}
  </svg>`;
}

function renderPagination({ containerEl, currentPage, pageSize, totalItems, onPageChange, onPageSizeChange }) {
  if (totalItems === 0) {
    containerEl.classList.add("hidden");
    containerEl.innerHTML = "";
    return 1;
  }

  const totalPages = Math.ceil(totalItems / pageSize);
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, totalItems);

  const optionsHtml = PAGE_SIZE_OPTIONS.map(
    (size) => `<option value="${size}" ${size === pageSize ? "selected" : ""}>${size} / page</option>`
  ).join("");

  containerEl.classList.remove("hidden");
  containerEl.innerHTML = `
    <div class="pagination-meta">
      <span>Showing ${start}–${end} of ${totalItems}</span>
      <select class="page-size-select" aria-label="Items per page">${optionsHtml}</select>
    </div>
    <div class="pagination-controls">
      <button type="button" class="btn btn-outline btn-xs" data-page-dir="prev" ${safePage <= 1 ? "disabled" : ""}>Prev</button>
      <span class="pagination-info">Page ${safePage} of ${totalPages}</span>
      <button type="button" class="btn btn-outline btn-xs" data-page-dir="next" ${safePage >= totalPages ? "disabled" : ""}>Next</button>
    </div>`;

  containerEl.querySelector(".page-size-select").addEventListener("change", (e) => {
    onPageSizeChange(Number(e.target.value) || 10);
  });
  containerEl.querySelector('[data-page-dir="prev"]').addEventListener("click", () => {
    if (safePage > 1) onPageChange(safePage - 1);
  });
  containerEl.querySelector('[data-page-dir="next"]').addEventListener("click", () => {
    if (safePage < totalPages) onPageChange(safePage + 1);
  });

  return safePage;
}

function renderProducts() {
  const search = $("product-search").value.trim().toLowerCase();
  const filtered = state.products.filter((p) => {
    if (!search) return true;
    return (
      (p.name || "").toLowerCase().includes(search) ||
      (p.sku || "").toLowerCase().includes(search) ||
      (p.category || "").toLowerCase().includes(search)
    );
  });

  $("products-count").textContent = String(filtered.length);
  const tbody = $("products-tbody");
  state.productsPage = renderPagination({
    containerEl: $("products-pagination"),
    currentPage: state.productsPage,
    pageSize: state.productsPageSize,
    totalItems: filtered.length,
    onPageChange: (nextPage) => {
      state.productsPage = nextPage;
      renderProducts();
    },
    onPageSizeChange: (nextSize) => {
      state.productsPageSize = nextSize;
      state.productsPage = 1;
      renderProducts();
    }
  });

  const pageItems = filtered.slice(
    (state.productsPage - 1) * state.productsPageSize,
    state.productsPage * state.productsPageSize
  );

  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No matching products found.</td></tr>`;
  } else {
    tbody.innerHTML = pageItems
      .map((p) => {
        const stock = Number(p.currentStock) || 0;
        const threshold = Number(p.lowStockThreshold) || 0;
        const badge = getStockStatusBadge(stock, threshold);
        const meta = [p.sku, p.category].filter(Boolean).join(" • ");
        return `
        <tr class="clickable-row" data-product-id="${escapeHtml(p.id)}">
          <td>
            <div class="prod-cell">
              ${renderThumbHtml(p)}
              <div>
                <strong>${escapeHtml(p.name)}</strong>
                ${meta ? `<div class="list-item-sub">${escapeHtml(meta)}</div>` : ""}
              </div>
            </div>
          </td>
          <td class="num">${formatMoney(p.costPrice)}</td>
          <td class="num">${formatMoney(p.sellingPrice)}</td>
          <td class="num"><strong>${stock}</strong> ${escapeHtml(p.unit)}</td>
          <td>${badge}</td>
          <td class="actions-col">
            <div class="row-actions">
              <button type="button" class="btn btn-outline btn-xs" data-sell-id="${escapeHtml(p.id)}">Sell</button>
              <button type="button" class="btn btn-outline btn-xs" data-restock-id="${escapeHtml(p.id)}">+Stock</button>
              <button type="button" class="btn btn-ghost btn-xs icon-btn" data-edit-id="${escapeHtml(p.id)}" aria-label="Edit ${escapeHtml(p.name)}" title="Edit">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 20h9"></path>
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                </svg>
              </button>
              <button type="button" class="btn btn-ghost btn-xs icon-btn danger" data-delete-id="${escapeHtml(p.id)}" aria-label="Delete ${escapeHtml(p.name)}" title="Delete">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="3 6 5 6 21 6"></polyline>
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
                  <path d="M10 11v6"></path>
                  <path d="M14 11v6"></path>
                  <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
                </svg>
              </button>
            </div>
          </td>
        </tr>`;
      })
      .join("");
  }

  // Keep Sale and Stock In product dropdowns in sync
  ["sale", "stockin"].forEach((prefix) => {
    const select = $(`${prefix}-product`);
    const currentVal = select.value;
    if (state.products.length === 0) {
      select.innerHTML = `<option value="">-- Register a product first --</option>`;
    } else {
      select.innerHTML = state.products
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (Stock: ${p.currentStock} ${escapeHtml(p.unit)})</option>`
        )
        .join("");
      if (currentVal && state.products.some((p) => p.id === currentVal)) {
        select.value = currentVal;
      }
    }
    syncModalPrice(prefix);
    updateModalTotal(prefix);
  });
}

function renderTransactions() {
  const search = $("tx-search").value.trim().toLowerCase();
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

  const tbody = $("tx-tbody");
  state.txPage = renderPagination({
    containerEl: $("tx-pagination"),
    currentPage: state.txPage,
    pageSize: state.txPageSize,
    totalItems: filtered.length,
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

  const pageItems = filtered.slice(
    (state.txPage - 1) * state.txPageSize,
    state.txPage * state.txPageSize
  );

  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No transactions match your filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = pageItems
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

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : "";
}

function formatPayment(method) {
  const map = {
    cash: "Cash",
    mobile_money: "Mobile Money",
    bank_transfer: "Bank Transfer",
    credit: "Credit"
  };
  return map[method] || method || "Cash";
}

// ---------- Product Form Helpers ----------

function setImagePreview(src) {
  const preview = $("prod-image-preview");
  const clearBtn = $("prod-image-clear");
  if (src) {
    preview.innerHTML = `<img src="${escapeHtml(src)}" alt="Preview" />`;
    preview.classList.remove("empty");
    clearBtn.classList.remove("hidden");
  } else {
    preview.innerHTML = PLACEHOLDER_ICON;
    preview.classList.add("empty");
    clearBtn.classList.add("hidden");
  }
}

function openProductModal(isEdit = false) {
  if (!isEdit) resetProductForm();
  $("product-modal").classList.remove("hidden");
  $("prod-name").focus();
}

function closeProductModal() {
  $("product-modal").classList.add("hidden");
}

function resetProductForm() {
  $("product-form").reset();
  $("prod-edit-id").value = "";
  $("prod-unit").value = "pcs";
  $("prod-threshold").value = "";
  $("prod-initial-stock").value = "";
  state.selectedImageFile = null;
  state.removeExistingImage = false;
  setImagePreview("");
  $("prod-more-details").open = false;
  $("product-form-title").textContent = "Add Product";
  $("prod-submit-btn").textContent = "Save Product";
  $("prod-initial-stock-wrap").classList.remove("hidden");
}

function startEditProduct(productId) {
  const p = state.products.find((item) => item.id === productId);
  if (!p) return;
  $("prod-edit-id").value = p.id;
  $("prod-name").value = p.name || "";
  $("prod-sku").value = p.sku || "";
  $("prod-category").value = p.category || "";
  $("prod-unit").value = p.unit || "pcs";
  $("prod-threshold").value = p.lowStockThreshold > 0 ? p.lowStockThreshold : "";
  $("prod-cost").value = p.costPrice ?? 0;
  $("prod-price").value = p.sellingPrice ?? 0;
  state.selectedImageFile = null;
  state.removeExistingImage = false;
  $("prod-image").value = "";
  setImagePreview(p.thumbUrl || p.imageUrl || "");
  $("prod-more-details").open = Boolean(p.category || p.imageUrl);
  $("product-form-title").textContent = `Edit: ${p.name}`;
  $("prod-submit-btn").textContent = "Update Product";
  $("prod-initial-stock-wrap").classList.add("hidden");
  openProductModal(true);
}

// ---------- Auth & Subscriptions ----------

function clearSubscriptions() {
  if (state.unsubProducts) state.unsubProducts();
  if (state.unsubTransactions) state.unsubTransactions();
  state.unsubProducts = null;
  state.unsubTransactions = null;
}

subscribeAuth((user) => {
  clearSubscriptions();
  state.user = user;

  if (!user) {
    $("auth-screen").classList.remove("hidden");
    $("app-shell").classList.add("hidden");
    state.products = [];
    state.transactions = [];
    return;
  }

  $("auth-screen").classList.add("hidden");
  $("app-shell").classList.remove("hidden");
  $("user-display").textContent = user.email || user.displayName || "Signed in";

  state.unsubProducts = subscribeProducts(
    user.uid,
    (items) => {
      state.products = items;
      renderProducts();
      renderDashboard();
      renderProductDetail();
    },
    (err) => {
      console.error("Products listener error:", err);
      showToast(getFriendlyError(err, "Unable to load products right now."), true);
    }
  );

  state.unsubTransactions = subscribeTransactions(
    user.uid,
    (items) => {
      state.transactions = items;
      renderTransactions();
      renderDashboard();
      renderProductDetail();
    },
    (err) => {
      console.error("Transactions listener error:", err);
      showToast(getFriendlyError(err, "Unable to load transactions right now."), true);
    }
  );
});

// ---------- Event Listeners ----------

const FIREBASE_ERROR_MAP = {
  // Auth
  "auth/user-not-found": "No such user was found. Please contact the admin for support.",
  "auth/invalid-credential": "No such user was found. Please contact the admin for support.",
  "auth/invalid-login-credentials": "No such user was found. Please contact the admin for support.",
  "auth/wrong-password": "No such user was found. Please contact the admin for support.",
  "auth/user-disabled": "This account has been disabled. Please contact the admin for support.",
  "auth/too-many-requests": "Too many failed attempts. Please wait a moment and try again.",
  "auth/popup-closed-by-user": "Sign-in was cancelled.",
  "auth/cancelled-popup-request": "Sign-in was cancelled.",
  "auth/popup-blocked": "Sign-in popup was blocked. Please allow popups and try again.",
  "auth/unauthorized-domain": "This domain is not authorized for sign-in. Please contact the admin.",
  "auth/network-request-failed": "Network error. Please check your internet connection.",
  "auth/admin-restricted-operation": "Account creation is disabled. Please contact the admin for support.",
  // Firestore
  "permission-denied": "You do not have permission to perform this action.",
  "unavailable": "Service temporarily unavailable. Please check your connection and try again.",
  "deadline-exceeded": "Request timed out. Please try again.",
  "not-found": "The requested item could not be found.",
  "already-exists": "This record already exists.",
  "resource-exhausted": "Service limit reached. Please try again later.",
  "failed-precondition": "Unable to complete this action right now. Please try again.",
  // Storage
  "storage/unauthorized": "You do not have permission to upload or remove product photos.",
  "storage/canceled": "Photo upload was cancelled.",
  "storage/retry-limit-exceeded": "Photo upload timed out. Please check your connection.",
  "storage/quota-exceeded": "Storage limit reached. Please contact the admin."
};

function getFriendlyError(err, fallback = "Something went wrong. Please try again.") {
  const code = err?.code || "";
  if (code && FIREBASE_ERROR_MAP[code]) {
    return FIREBASE_ERROR_MAP[code];
  }
  const msg = typeof err?.message === "string" ? err.message : "";
  if (!code && msg && !msg.startsWith("Firebase")) {
    return msg;
  }
  return fallback;
}

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const errEl = $("auth-error");
  errEl.classList.add("hidden");

  try {
    await signInEmail(email, password);
  } catch (err) {
    errEl.textContent = getFriendlyError(err, "Sign-in failed. Please contact the admin for support.");
    errEl.classList.remove("hidden");
  }
});

$("google-signin-btn").addEventListener("click", async () => {
  const errEl = $("auth-error");
  errEl.classList.add("hidden");
  try {
    await signInGoogle();
  } catch (err) {
    errEl.textContent = getFriendlyError(err, "Google sign-in failed. Please contact the admin for support.");
    errEl.classList.remove("hidden");
  }
});

$("signout-btn").addEventListener("click", () => logOut());

document.querySelectorAll(".nav-tab, .bottom-nav-btn[data-view]").forEach((tab) => {
  tab.addEventListener("click", () => switchView(tab.dataset.view));
});

function getTxMetricValue(tx, metric) {
  if (metric === "sales") return tx.type === "sale" ? Number(tx.totalAmount) || 0 : 0;
  if (metric === "expenses") return tx.type === "expense" ? Number(tx.totalAmount) || 0 : 0;
  if (tx.type === "sale") {
    const rev = Number(tx.totalAmount) || 0;
    const cogs = (Number(tx.quantity) || 0) * (Number(tx.costPriceAtSale) || 0);
    return rev - cogs;
  }
  if (tx.type === "expense") return -(Number(tx.totalAmount) || 0);
  return 0;
}

document.querySelectorAll(".tf-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.timeframeDays = Number(btn.dataset.tf) || 1;
    document.querySelectorAll(".tf-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderDashboard();
  });
});

$("fab-add-product").addEventListener("click", () => openProductModal(false));
$("close-product-modal").addEventListener("click", closeProductModal);
$("product-modal").addEventListener("click", (e) => {
  if (e.target === $("product-modal")) closeProductModal();
});

$("fab-home-actions").addEventListener("click", (e) => {
  e.stopPropagation();
  const menu = $("fab-action-menu");
  const isHidden = menu.classList.toggle("hidden");
  $("fab-home-wrap").classList.toggle("open", !isHidden);
  $("fab-home-actions").setAttribute("aria-expanded", String(!isHidden));
});

document.addEventListener("click", (e) => {
  if (!e.target.closest("#fab-home-wrap")) {
    closeFabMenu();
  }
});

document.querySelectorAll("[data-close-modal]").forEach((btn) => {
  btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
});

["sale-modal", "stockin-modal", "expense-modal", "confirm-modal"].forEach((modalId) => {
  $(modalId).addEventListener("click", (e) => {
    if (e.target === $(modalId)) closeModal(modalId);
  });
});

let pendingDeleteId = null;

function openDeleteConfirm(product) {
  pendingDeleteId = product.id;
  $("confirm-message").textContent = `Delete "${product.name}"? Existing transaction history will remain.`;
  $("confirm-modal").classList.remove("hidden");
}

$("confirm-cancel-btn").addEventListener("click", () => {
  pendingDeleteId = null;
  closeModal("confirm-modal");
});

$("confirm-ok-btn").addEventListener("click", async () => {
  if (!pendingDeleteId) return;
  const id = pendingDeleteId;
  pendingDeleteId = null;
  const btn = $("confirm-ok-btn");
  btn.disabled = true;
  try {
    await removeProduct(id);
    if (state.user) {
      deleteProductImages(state.user.uid, id).catch(() => {});
    }
    closeModal("confirm-modal");
    showToast("Product deleted.");
  } catch (err) {
    console.error("Delete product error:", err);
    showToast(getFriendlyError(err, "Could not delete product. Please try again."), true);
  } finally {
    btn.disabled = false;
  }
});

$("back-to-products-btn").addEventListener("click", () => switchView("products"));

$("detail-sell-btn").addEventListener("click", () => {
  if (!state.selectedProductId) return;
  openActionModal("sale", state.selectedProductId);
});

$("detail-restock-btn").addEventListener("click", () => {
  if (!state.selectedProductId) return;
  openActionModal("stock_in", state.selectedProductId);
});

$("detail-edit-btn").addEventListener("click", () => {
  if (state.selectedProductId) startEditProduct(state.selectedProductId);
});

$("detail-all-tx-btn").addEventListener("click", () => {
  const p = state.products.find((item) => item.id === state.selectedProductId);
  switchView("transactions");
  if (p) {
    $("tx-search").value = p.name;
    renderTransactions();
  }
});

document.querySelectorAll("[data-quick-tx]").forEach((btn) => {
  btn.addEventListener("click", () => {
    openActionModal(btn.dataset.quickTx);
  });
});

$("view-all-tx-btn").addEventListener("click", () => switchView("transactions"));

$("prod-image").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  state.selectedImageFile = file;
  state.removeExistingImage = false;
  const objUrl = URL.createObjectURL(file);
  setImagePreview(objUrl);
});

$("prod-image-clear").addEventListener("click", () => {
  state.selectedImageFile = null;
  state.removeExistingImage = true;
  $("prod-image").value = "";
  setImagePreview("");
});

// Product Form
$("product-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const editId = $("prod-edit-id").value;
  const imageFile = state.selectedImageFile;
  const shouldRemoveImage = state.removeExistingImage;
  const uid = state.user.uid;
  const payload = {
    name: $("prod-name").value,
    sku: $("prod-sku").value,
    category: $("prod-category").value,
    unit: $("prod-unit").value,
    lowStockThreshold: $("prod-threshold").value,
    costPrice: $("prod-cost").value,
    sellingPrice: $("prod-price").value,
    initialStock: $("prod-initial-stock").value
  };

  try {
    $("prod-submit-btn").disabled = true;
    let targetId = editId;
    if (editId) {
      await updateProduct(editId, payload);
      showToast("Product updated.");
    } else {
      targetId = await registerProduct(uid, payload);
      showToast("Product registered.");
    }
    resetProductForm();
    closeProductModal();

    // Compress & upload photo quietly in background, or delete old photo if removed
    if (imageFile) {
      uploadProductImages(uid, targetId, imageFile)
        .then(({ imageUrl, thumbUrl }) => updateProductImages(targetId, imageUrl, thumbUrl))
        .then(() => showToast("Product photo uploaded."))
        .catch((err) => {
          console.error("Image upload error:", err);
          showToast(getFriendlyError(err, "Product saved, but photo upload failed."), true);
        });
    } else if (editId && shouldRemoveImage) {
      deleteProductImages(uid, targetId)
        .then(() => updateProductImages(targetId, null, null))
        .catch((err) => console.warn("Image cleanup warning:", err));
    }
  } catch (err) {
    console.error("Save product error:", err);
    showToast(getFriendlyError(err, "Could not save product. Please try again."), true);
  } finally {
    $("prod-submit-btn").disabled = false;
  }
});

$("product-search").addEventListener("input", () => {
  state.productsPage = 1;
  renderProducts();
});
$("product-search-btn").addEventListener("click", () => {
  state.productsPage = 1;
  renderProducts();
  $("product-search").focus();
});

// Product & Low-stock delegated actions
document.addEventListener("click", async (e) => {
  const sellBtn = e.target.closest("[data-sell-id]");
  if (sellBtn) {
    openTxModal("sale", sellBtn.dataset.sellId);
    return;
  }

  const restockBtn = e.target.closest("[data-restock-id]");
  if (restockBtn) {
    openTxModal("stock_in", restockBtn.dataset.restockId);
    return;
  }

  const editBtn = e.target.closest("[data-edit-id]");
  if (editBtn) {
    startEditProduct(editBtn.dataset.editId);
    return;
  }

  const delBtn = e.target.closest("[data-delete-id]");
  if (delBtn) {
    const id = delBtn.dataset.deleteId;
    const p = state.products.find((item) => item.id === id);
    if (!p) return;
    openDeleteConfirm(p);
    return;
  }

  const productRow = e.target.closest("[data-product-id]");
  if (productRow && !e.target.closest("button")) {
    openProductDetail(productRow.dataset.productId);
  }
});

// Separate Sale, Stock In & Expense Modal Forms
["sale", "stockin"].forEach((prefix) => {
  $(`${prefix}-product`).addEventListener("change", () => {
    syncModalPrice(prefix);
    updateModalTotal(prefix);
  });

  [`${prefix}-qty`, `${prefix}-unit-price`].forEach((id) => {
    $(id).addEventListener("input", () => updateModalTotal(prefix));
  });

  $(`${prefix}-lookup`).addEventListener("input", (e) => {
    applyProductLookup(prefix, e.target.value, false);
  });

  $(`${prefix}-lookup`).addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyProductLookup(prefix, e.target.value, false);
    }
  });
});

$("sale-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const btn = $("sale-submit-btn");
  btn.disabled = true;
  try {
    await recordSale(state.user.uid, {
      productId: $("sale-product").value,
      quantity: $("sale-qty").value,
      unitPrice: $("sale-unit-price").value,
      paymentMethod: $("sale-payment").value,
      partyName: $("sale-party").value,
      note: $("sale-note").value
    });
    showToast("Sale recorded and stock updated.");
    $("sale-qty").value = "1";
    $("sale-party").value = "";
    $("sale-note").value = "";
    $("sale-lookup").value = "";
    $("sale-lookup-hint").classList.add("hidden");
    updateModalTotal("sale");
    closeModal("sale-modal");
  } catch (err) {
    console.error("Sale error:", err);
    showToast(getFriendlyError(err, "Could not record sale. Please try again."), true);
  } finally {
    btn.disabled = false;
  }
});

$("stockin-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const btn = $("stockin-submit-btn");
  btn.disabled = true;
  try {
    await recordStockIn(state.user.uid, {
      productId: $("stockin-product").value,
      quantity: $("stockin-qty").value,
      unitPrice: $("stockin-unit-price").value,
      paymentMethod: $("stockin-payment").value,
      partyName: $("stockin-party").value,
      note: $("stockin-note").value
    });
    showToast("Stock-in recorded and inventory updated.");
    $("stockin-qty").value = "1";
    $("stockin-party").value = "";
    $("stockin-note").value = "";
    $("stockin-lookup").value = "";
    $("stockin-lookup-hint").classList.add("hidden");
    updateModalTotal("stockin");
    closeModal("stockin-modal");
  } catch (err) {
    console.error("Stock-in error:", err);
    showToast(getFriendlyError(err, "Could not record stock-in. Please try again."), true);
  } finally {
    btn.disabled = false;
  }
});

function syncExpenseOtherField() {
  const isOther = $("expense-category").value === "other";
  $("expense-other").classList.toggle("hidden", !isOther);
  $("expense-other").required = isOther;
  if (!isOther) $("expense-other").value = "";
}

$("expense-category").addEventListener("change", syncExpenseOtherField);

$("expense-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;
  const category = $("expense-category").value;
  const otherSpec = $("expense-other").value.trim();
  const reason = $("expense-note").value.trim();

  if (category === "other" && !otherSpec) {
    showToast("Please specify what the other expense was.", true);
    $("expense-other").focus();
    return;
  }
  if (!reason) {
    showToast("Expense reason is required.", true);
    $("expense-note").focus();
    return;
  }

  const combinedNote = category === "other" ? `${otherSpec} — ${reason}` : reason;
  const btn = $("expense-submit-btn");
  btn.disabled = true;
  try {
    await recordExpense(state.user.uid, {
      expenseCategory: category,
      totalAmount: $("expense-amount").value,
      paymentMethod: $("expense-payment").value,
      partyName: $("expense-party").value,
      note: combinedNote
    });
    showToast("Expense recorded.");
    $("expense-amount").value = "";
    $("expense-party").value = "";
    $("expense-note").value = "";
    $("expense-other").value = "";
    $("expense-category").value = "rent";
    syncExpenseOtherField();
    closeModal("expense-modal");
  } catch (err) {
    console.error("Expense error:", err);
    showToast(getFriendlyError(err, "Could not record expense. Please try again."), true);
  } finally {
    btn.disabled = false;
  }
});

// Dual Entry: Manual Name/SKU Lookup + Optional Barcode/QR Scanner
function findProductByCodeOrName(rawQuery) {
  const q = (rawQuery || "").trim().toLowerCase();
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
  const match = findProductByCodeOrName(rawQuery);
  const hint = $(`${prefix}-lookup-hint`);
  if (!rawQuery.trim()) {
    hint.classList.add("hidden");
    hint.textContent = "";
    return;
  }
  hint.classList.remove("hidden");
  if (match) {
    $(`${prefix}-product`).value = match.id;
    syncModalPrice(prefix);
    updateModalTotal(prefix);
    hint.textContent = `Matched: ${match.name} (Stock: ${match.currentStock} ${match.unit})`;
    if (fromScanner) {
      showToast(`Scanned: ${match.name}`);
    }
  } else {
    hint.textContent = `No product matched "${rawQuery.trim()}". Select from list or register it in Products.`;
    if (fromScanner) {
      showToast(`Code "${rawQuery.trim()}" not found in products.`, true);
    }
  }
}

let activeScannerCallback = null;

function openScannerModal(onCode) {
  const modal = $("scanner-modal");
  const errEl = $("scanner-error");
  activeScannerCallback = onCode;
  errEl.classList.add("hidden");
  errEl.textContent = "";
  $("scanner-manual-input").value = "";
  modal.classList.remove("hidden");

  startScanner({
    readerId: "scanner-reader",
    onDetected: (code) => {
      const cb = activeScannerCallback;
      closeScannerModal();
      if (cb) cb(code);
    },
    onError: (msg) => {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
      $("scanner-manual-input").focus();
    }
  });
}

function closeScannerModal() {
  activeScannerCallback = null;
  stopScanner();
  $("scanner-modal").classList.add("hidden");
}

$("scanner-manual-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = $("scanner-manual-input").value.trim();
  if (!code) return;
  const cb = activeScannerCallback;
  closeScannerModal();
  if (cb) cb(code);
});

$("scan-sku-btn").addEventListener("click", () => {
  openScannerModal((code) => {
    $("prod-sku").value = code;
    showToast(`Scanned SKU: ${code}`);
  });
});

$("scan-sale-btn").addEventListener("click", () => {
  openScannerModal((code) => {
    $("sale-lookup").value = code;
    applyProductLookup("sale", code, true);
  });
});

$("scan-stockin-btn").addEventListener("click", () => {
  openScannerModal((code) => {
    $("stockin-lookup").value = code;
    applyProductLookup("stockin", code, true);
  });
});

$("close-scanner-btn").addEventListener("click", closeScannerModal);
$("scanner-modal").addEventListener("click", (e) => {
  if (e.target === $("scanner-modal")) closeScannerModal();
});

// Transaction History Filters
document.querySelectorAll(".filter-pill").forEach((pill) => {
  pill.addEventListener("click", () => {
    state.txFilter = pill.dataset.txFilter;
    state.txPage = 1;
    document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
    pill.classList.add("active");
    renderTransactions();
  });
});

$("tx-search").addEventListener("input", () => {
  state.txPage = 1;
  renderTransactions();
});
$("tx-search-btn").addEventListener("click", () => {
  state.txPage = 1;
  renderTransactions();
  $("tx-search").focus();
});

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (state.activeView === "dashboard" && state.user) renderDashboard();
  }, 150);
});
