import { paginateItems, renderPagination } from "./pagination.js";
import { state } from "./state.js";
import {
  $,
  capitalize,
  escapeHtml,
  formatDateTime,
  formatMoney,
  formatPayment,
  getTxTimestampMs
} from "./utils.js";

const TIMEFRAME_LABELS = {
  1: "last 24 hours",
  3: "last 3 days",
  7: "last 7 days",
  30: "last 30 days",
  365: "last 12 months"
};

const elements = {
  overviewSubtitle: $("overview-subtitle"),
  kpiSales: $("kpi-sales"),
  kpiSalesSub: $("kpi-sales-sub"),
  trendSales: $("trend-sales"),
  kpiExpenses: $("kpi-expenses"),
  kpiExpensesSub: $("kpi-expenses-sub"),
  trendExpenses: $("trend-expenses"),
  kpiProfit: $("kpi-profit"),
  kpiProfitSub: $("kpi-profit-sub"),
  trendProfit: $("trend-profit"),
  kpiLowStock: $("kpi-low-stock"),
  kpiInventoryVal: $("kpi-inventory-val"),
  trendStock: $("trend-stock"),
  stockHealthFill: $("stock-health-fill"),
  lowStockBadge: $("low-stock-badge"),
  lowStockList: $("low-stock-list"),
  recentTxList: $("recent-tx-list"),
  recentTxPagination: $("recent-tx-pagination"),
  sparkSales: $("spark-sales"),
  sparkExpenses: $("spark-expenses"),
  sparkProfit: $("spark-profit"),
  timeframeBar: document.querySelector(".timeframe-bar")
};

const sparkWidthCache = new Map();
const sparkSigCache = new Map();

export function summarizePeriod(txs) {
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

export function getTxMetricValue(tx, metric) {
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

export function computeLowStockItems(products) {
  return products
    .filter((p) => (Number(p.currentStock) || 0) <= (Number(p.lowStockThreshold) || 0))
    .sort((a, b) => (Number(a.currentStock) || 0) - (Number(b.currentStock) || 0));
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

function renderCardSparkline(el, metric, nowMs, windowMs, color) {
  if (!el) return;
  const measured = sparkWidthCache.get(el.id) || el.clientWidth;
  if (!measured || measured <= 0) return;

  const W = Math.max(180, Math.round(measured));
  const H = 64;
  const padX = 6;
  const padY = 8;
  const chartW = W - padX * 2;
  const chartH = H - padY * 2;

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

  const mapPts = (arr) =>
    arr.map((v, i) => ({
      x: padX + (bucketCount === 1 ? chartW / 2 : (i / (bucketCount - 1)) * chartW),
      y: padY + chartH - ((v - minVal) / range) * chartH,
      v
    }));

  const curPts = mapPts(curBuckets);
  const prevPts = mapPts(prevBuckets);
  const sig = `${W}|${days}|${curBuckets.join(",")}|${prevBuckets.join(",")}`;
  if (sparkSigCache.get(el.id) === sig && el.firstElementChild) {
    return;
  }
  sparkSigCache.set(el.id, sig);

  const curPath = buildSmoothPath(curPts);
  const prevPath = buildSmoothPath(prevPts);
  const areaPath = `${curPath} L ${curPts[curPts.length - 1].x.toFixed(1)} ${(padY + chartH).toFixed(1)} L ${curPts[0].x.toFixed(1)} ${(padY + chartH).toFixed(1)} Z`;
  const gradId = `grad-${el.id}`;
  const baseY = (padY + chartH).toFixed(1);
  const midY = (padY + chartH / 2).toFixed(1);

  const dots = curPts
    .map((pt, i) => {
      const isLast = i === curPts.length - 1;
      const isActive = pt.v !== 0;
      const r = isActive ? 3.2 : isLast ? 2.4 : 1.8;
      return `<circle class="spark-dot" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${r}" fill="${isActive || isLast ? color : "#ffffff"}" stroke="${color}" stroke-width="1.4"><title>${escapeHtml(formatMoney(pt.v))}</title></circle>`;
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

export function renderSparklines() {
  const nowMs = Date.now();
  const windowMs = state.timeframeDays * 24 * 60 * 60 * 1000;
  renderCardSparkline(elements.sparkSales, "sales", nowMs, windowMs, "#f97316");
  renderCardSparkline(elements.sparkExpenses, "expenses", nowMs, windowMs, "#64748b");
  renderCardSparkline(elements.sparkProfit, "profit", nowMs, windowMs, "#15803d");
}

export function renderDashboard() {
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

  elements.overviewSubtitle.textContent = `Performance for ${periodLabel} & current stock health`;

  elements.kpiSales.textContent = formatMoney(cur.salesTotal);
  elements.kpiSalesSub.textContent = `${cur.salesCount} sale${cur.salesCount === 1 ? "" : "s"} (${periodLabel})`;
  formatTrendPill(elements.trendSales, cur.salesTotal, prev.salesTotal, false);

  elements.kpiExpenses.textContent = formatMoney(cur.expensesTotal);
  elements.kpiExpensesSub.textContent = `${cur.expensesCount} expense${cur.expensesCount === 1 ? "" : "s"} (${periodLabel})`;
  formatTrendPill(elements.trendExpenses, cur.expensesTotal, prev.expensesTotal, true);

  elements.kpiProfit.textContent = formatMoney(cur.netProfit);
  elements.kpiProfit.classList.toggle("positive", cur.netProfit > 0);
  elements.kpiProfit.classList.toggle("negative", cur.netProfit < 0);
  elements.kpiProfitSub.textContent = `Gross ${formatMoney(cur.grossProfit)} − Exp ${formatMoney(cur.expensesTotal)}`;
  formatTrendPill(elements.trendProfit, cur.netProfit, prev.netProfit, false);

  const lowStockItems = computeLowStockItems(state.products);
  const inventoryValue = state.products.reduce(
    (sum, p) => sum + (Number(p.currentStock) || 0) * (Number(p.costPrice) || 0),
    0
  );

  elements.kpiLowStock.textContent = String(lowStockItems.length);
  elements.kpiInventoryVal.textContent = `On-hand stock value: ${formatMoney(inventoryValue)}`;
  if (lowStockItems.length > 0) {
    elements.trendStock.textContent = "Attention";
    elements.trendStock.className = "trend-pill down";
  } else {
    elements.trendStock.textContent = "Healthy";
    elements.trendStock.className = "trend-pill up";
  }

  const totalProducts = state.products.length;
  const healthyPct = totalProducts === 0
    ? 100
    : Math.max(0, Math.round(((totalProducts - lowStockItems.length) / totalProducts) * 100));
  elements.stockHealthFill.style.width = `${healthyPct}%`;
  elements.stockHealthFill.style.background = lowStockItems.length > 0 ? "var(--warn)" : "var(--success)";
  elements.lowStockBadge.textContent = String(lowStockItems.length);

  if (state.productsLoading) {
    elements.lowStockList.innerHTML = `<p class="empty-state">Loading stock levels...</p>`;
  } else if (lowStockItems.length === 0) {
    elements.lowStockList.innerHTML = `<p class="empty-state">All products are well stocked.</p>`;
  } else {
    elements.lowStockList.innerHTML = lowStockItems
      .map(
        (p) => `
      <div class="list-item clickable-item" data-product-id="${escapeHtml(p.id)}">
        <div class="list-item-main">
          <span class="list-item-title">${escapeHtml(p.name)}</span>
          <span class="list-item-sub">Stock: <strong>${Number(p.currentStock) || 0} ${escapeHtml(p.unit || "pcs")}</strong> (Alert at ${Number(p.lowStockThreshold) || 0})</span>
        </div>
        <button type="button" class="btn btn-accent-soft btn-xs" data-restock-id="${escapeHtml(p.id)}">+ Restock</button>
      </div>`
      )
      .join("");
  }

  if (state.transactionsLoading) {
    elements.recentTxList.innerHTML = `<p class="empty-state">Loading recent transactions...</p>`;
    elements.recentTxPagination.classList.add("hidden");
  } else {
    const paged = paginateItems(state.transactions, state.recentTxPage, state.recentTxPageSize);
    state.recentTxPage = renderPagination({
      containerEl: elements.recentTxPagination,
      currentPage: paged.safePage,
      pageSize: state.recentTxPageSize,
      totalItems: paged.totalItems,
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

    if (paged.pageItems.length === 0) {
      elements.recentTxList.innerHTML = `<p class="empty-state">No transactions recorded yet.</p>`;
    } else {
      elements.recentTxList.innerHTML = paged.pageItems
        .map((tx) => {
          let typeBadge = `<span class="badge badge-info">Stock In</span>`;
          if (tx.type === "sale") typeBadge = `<span class="badge badge-ok">Sale</span>`;
          if (tx.type === "expense") typeBadge = `<span class="badge badge-warn">Expense</span>`;

          const label =
            tx.type === "expense"
              ? capitalize(tx.expenseCategory || "other")
              : tx.productName || "Product";
          const sub =
            tx.type === "expense"
              ? `${formatPayment(tx.paymentMethod)}${tx.partyName ? ` • ${tx.partyName}` : ""}`
              : `${tx.quantity} × ${formatMoney(tx.unitPrice)} • ${formatPayment(tx.paymentMethod)}`;
          return `
          <div class="list-item">
            <div class="list-item-main">
              <span class="list-item-title recent-tx-title">${typeBadge} <span>${escapeHtml(label)}</span></span>
              <span class="list-item-sub">${escapeHtml(sub)} • ${formatDateTime(tx.occurredAt)}</span>
            </div>
            <strong>${formatMoney(tx.totalAmount)}</strong>
          </div>`;
        })
        .join("");
    }
  }

  renderSparklines();
}

export function initDashboard() {
  elements.timeframeBar?.addEventListener("click", (e) => {
    const btn = e.target.closest(".tf-btn");
    if (!btn) return;
    state.timeframeDays = Number(btn.dataset.tf) || 1;
    elements.timeframeBar.querySelectorAll(".tf-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderDashboard();
  });

  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        if (w > 0 && sparkWidthCache.get(entry.target.id) !== w) {
          sparkWidthCache.set(entry.target.id, w);
          changed = true;
        }
      }
      if (changed && state.activeView === "dashboard" && state.user) {
        renderSparklines();
      }
    });
    [elements.sparkSales, elements.sparkExpenses, elements.sparkProfit].forEach((el) => {
      if (el) observer.observe(el);
    });
  }
}
