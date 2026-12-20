import {
  findDuplicateSkuProduct,
  isSellingPriceValid,
  normalizeCategoryName,
  summarizeCategories
} from "./analytics.js?v=13";
import { enhanceSelect } from "./custom-select.js";
import {
  createCategory,
  registerProduct,
  removeCategory,
  removeProduct,
  updateCategory,
  updateProduct,
  updateProductImages
} from "./db.js?v=13";
import { closeModal, openConfirmModal, openDeleteConfirm, openImageModal, openModal, openScannerModal } from "./modals.js?v=13";
import {
  bindImageFetchStates,
  markContentRevealed,
  popNumberChange,
  renderCategoryPillSkeletons,
  renderProductTableSkeletons
} from "./motion.js";
import { paginateItems, renderPagination } from "./pagination.js";
import { state } from "./state.js?v=13";
import { deleteProductImages, uploadProductImages } from "./storage.js?v=13";
import {
  $,
  escapeHtml,
  formatDateTime,
  formatMoney,
  formatPayment,
  normalizeUnit,
  notifyError,
  parseNonNegativeNumber,
  requireNonEmptyString,
  setButtonLoading,
  setSubmitting,
  showToast,
  startBackgroundTask
} from "./utils.js";

const PLACEHOLDER_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`;
const CREATE_CATEGORY_VALUE = "__create_new__";

const elements = {
  productsCount: $("products-count"),
  productsTbody: $("products-tbody"),
  productsPagination: $("products-pagination"),
  productSearch: $("product-search"),
  productSearchBtn: $("product-search-btn"),
  categoryFilterPills: $("category-filter-pills"),
  manageCategoriesBtn: $("manage-categories-btn"),
  categoryCreateForm: $("category-create-form"),
  categoryNewName: $("category-new-name"),
  categoryNewUnit: $("category-new-unit"),
  categoryNewThreshold: $("category-new-threshold"),
  categoryCreateBtn: $("category-create-btn"),
  categoryManageList: $("category-manage-list"),
  fabAddProduct: $("fab-add-product"),
  modal: $("product-modal"),
  form: $("product-form"),
  formTitle: $("product-form-title"),
  submitBtn: $("prod-submit-btn"),
  editId: $("prod-edit-id"),
  name: $("prod-name"),
  sku: $("prod-sku"),
  scanSkuBtn: $("scan-sku-btn"),
  category: $("prod-category"),
  newCategoryBtn: $("prod-new-category-btn"),
  inlineCategoryWrap: $("prod-inline-category-wrap"),
  inlineCategoryInput: $("prod-inline-category-input"),
  inlineCategoryUnit: $("prod-inline-category-unit"),
  inlineCategoryThreshold: $("prod-inline-category-threshold"),
  inlineCategorySave: $("prod-inline-category-save"),
  inlineCategoryCancel: $("prod-inline-category-cancel"),
  cost: $("prod-cost"),
  price: $("prod-price"),
  moreDetails: $("prod-more-details"),
  cameraBtn: $("prod-camera-btn"),
  uploadBtn: $("prod-upload-btn"),
  cameraInput: $("prod-camera-input"),
  imageInput: $("prod-image"),
  imagePreview: $("prod-image-preview"),
  imageClearBtn: $("prod-image-clear"),
  detailName: $("detail-name"),
  detailMeta: $("detail-meta"),
  detailImageWrap: $("detail-image-wrap"),
  detailStock: $("detail-stock"),
  detailStatusWrap: $("detail-status-wrap"),
  detailPrice: $("detail-price"),
  detailUnitSub: $("detail-unit-sub"),
  detailCost: $("detail-cost"),
  detailThreshold: $("detail-threshold"),
  detailHistoryList: $("detail-history-list")
};

let lastValidCategoryValue = "";
let editingCategoryKey = null;
const pendingImageProducts = new Map();

function setProductMediaBusy(productId, statusLabel) {
  if (!productId) return;
  if (statusLabel) {
    pendingImageProducts.set(productId, statusLabel);
  } else {
    pendingImageProducts.delete(productId);
  }
  renderProducts();
  if (state.selectedProductId === productId) {
    renderProductDetail();
  }
}

function revokePreviewUrl() {
  if (state.previewObjectUrl) {
    URL.revokeObjectURL(state.previewObjectUrl);
    state.previewObjectUrl = null;
  }
}

function setImagePreview(src) {
  elements.imagePreview.classList.remove("is-img-loading", "is-img-error");
  if (src) {
    elements.imagePreview.innerHTML = `<img src="${escapeHtml(src)}" alt="Preview" data-fetch-img />`;
    elements.imagePreview.classList.remove("empty");
    elements.imageClearBtn.classList.remove("hidden");
    bindImageFetchStates(elements.imagePreview, PLACEHOLDER_ICON);
  } else {
    elements.imagePreview.innerHTML = PLACEHOLDER_ICON;
    elements.imagePreview.classList.add("empty");
    elements.imageClearBtn.classList.add("hidden");
  }
}

function renderThumbHtml(product) {
  const src = product?.thumbUrl || product?.imageUrl;
  const busyLabel = product?.id ? pendingImageProducts.get(product.id) : "";
  const overlay = busyLabel
    ? `<span class="media-busy-overlay" aria-label="${escapeHtml(busyLabel)}"><span class="btn-spinner" aria-hidden="true"></span></span>`
    : "";
  const busyCls = busyLabel ? " is-media-busy" : "";
  if (src) {
    return `<div class="prod-thumb-box${busyCls}"><img src="${escapeHtml(src)}" alt="${escapeHtml(product.name)}" loading="lazy" data-fetch-img />${overlay}</div>`;
  }
  return `<div class="prod-thumb-box${busyCls}" aria-hidden="${busyLabel ? "false" : "true"}">${PLACEHOLDER_ICON}${overlay}</div>`;
}

function getCategoryStatusBadge(stockCount, threshold) {
  if (stockCount <= 0) return `<span class="badge badge-danger">Out of Stock</span>`;
  if (stockCount <= threshold) return `<span class="badge badge-warn">Low Stock</span>`;
  return `<span class="badge badge-ok">In Stock</span>`;
}

function getProductStatusBadge(itemStock, categoryStock, threshold) {
  if (itemStock <= 0) return `<span class="badge badge-danger">Sold</span>`;
  if (categoryStock <= threshold) return `<span class="badge badge-warn">Low Stock</span>`;
  return `<span class="badge badge-ok">In Stock</span>`;
}

function getCategorySummaries() {
  return summarizeCategories(state.products, state.categories);
}

function parseThresholdInput(rawValue, fallback = 3) {
  const trimmed = String(rawValue ?? "").trim();
  if (trimmed === "") return fallback;
  return parseNonNegativeNumber(trimmed, "Low stock alert");
}

function hideInlineCategoryCreator() {
  if (!elements.inlineCategoryWrap) return;
  elements.inlineCategoryWrap.classList.add("hidden");
  elements.inlineCategoryInput.value = "";
  if (elements.inlineCategoryUnit) {
    elements.inlineCategoryUnit.value = "pcs";
    enhanceSelect(elements.inlineCategoryUnit);
  }
  if (elements.inlineCategoryThreshold) {
    elements.inlineCategoryThreshold.value = "";
  }
}

function showInlineCategoryCreator() {
  if (!elements.inlineCategoryWrap) return;
  elements.inlineCategoryWrap.classList.remove("hidden");
  elements.inlineCategoryInput.value = "";
  if (elements.inlineCategoryUnit) {
    elements.inlineCategoryUnit.value = "pcs";
    enhanceSelect(elements.inlineCategoryUnit);
  }
  if (elements.inlineCategoryThreshold) {
    elements.inlineCategoryThreshold.value = "";
  }
  elements.inlineCategoryInput.focus();
}

export function syncCategorySelect(preferredValue = null) {
  if (!elements.category) return;
  const summaries = getCategorySummaries();
  const current =
    preferredValue !== null
      ? normalizeCategoryName(preferredValue)
      : elements.category.value === CREATE_CATEGORY_VALUE
        ? lastValidCategoryValue
        : normalizeCategoryName(elements.category.value);

  const options = [`<option value="">Select category *</option>`];
  let matchedValue = "";
  for (const cat of summaries) {
    const isMatch = current && cat.nameLower === current.toLowerCase();
    if (isMatch) matchedValue = cat.name;
    options.push(
      `<option value="${escapeHtml(cat.name)}">${escapeHtml(cat.name)} (${cat.inStockCount} ${escapeHtml(cat.unit)})</option>`
    );
  }
  if (current && !matchedValue) {
    matchedValue = current;
    options.push(`<option value="${escapeHtml(current)}">${escapeHtml(current)}</option>`);
  }
  options.push(`<option value="${CREATE_CATEGORY_VALUE}">+ Create new category…</option>`);

  elements.category.innerHTML = options.join("");
  elements.category.value = matchedValue;
  lastValidCategoryValue = matchedValue;
  enhanceSelect(elements.category);
}

function renderCategoryBar() {
  if (!elements.categoryFilterPills) return;
  const wasSkel = Boolean(elements.categoryFilterPills.querySelector(".hc-skel-cat-pill"));
  if (state.productsLoading) {
    elements.categoryFilterPills.innerHTML = renderCategoryPillSkeletons(4);
    return;
  }
  const summaries = getCategorySummaries();
  const uncategorizedCount = state.products.filter((p) => !normalizeCategoryName(p.category)).length;
  const totalInStock = state.products.filter((p) => (Number(p.currentStock) || 0) > 0).length;

  if (
    state.selectedCategory !== "all" &&
    state.selectedCategory !== "__uncategorized__" &&
    !summaries.some((c) => c.nameLower === state.selectedCategory)
  ) {
    state.selectedCategory = "all";
  }

  const pills = [
    `<button type="button" class="category-pill ${state.selectedCategory === "all" ? "active" : ""}" data-category-filter="all" role="tab" aria-selected="${state.selectedCategory === "all"}" title="${totalInStock} in stock across ${state.products.length} products">
      <span>All</span>
      <span class="category-pill-count">${totalInStock}</span>
    </button>`
  ];

  for (const cat of summaries) {
    const isActive = state.selectedCategory === cat.nameLower;
    pills.push(
      `<button type="button" class="category-pill ${isActive ? "active" : ""}" data-category-filter="${escapeHtml(cat.nameLower)}" role="tab" aria-selected="${isActive}" title="${escapeHtml(cat.name)}: ${cat.inStockCount} ${escapeHtml(cat.unit)} in stock (alert at ≤ ${cat.lowStockThreshold})">
        <span>${escapeHtml(cat.name)}</span>
        <span class="category-pill-count">${cat.inStockCount} ${escapeHtml(cat.unit)}</span>
      </button>`
    );
  }

  if (uncategorizedCount > 0) {
    const isActive = state.selectedCategory === "__uncategorized__";
    pills.push(
      `<button type="button" class="category-pill ${isActive ? "active" : ""}" data-category-filter="__uncategorized__" role="tab" aria-selected="${isActive}">
        <span>Uncategorized</span>
        <span class="category-pill-count">${uncategorizedCount}</span>
      </button>`
    );
  }

  elements.categoryFilterPills.innerHTML = pills.join("");
  markContentRevealed(elements.categoryFilterPills, wasSkel);
}

export function renderCategoryManager() {
  if (!elements.categoryManageList) return;
  const summaries = getCategorySummaries();
  if (summaries.length === 0) {
    elements.categoryManageList.innerHTML = `<p class="empty-state">No categories created yet. Add one above with its unit and low-stock alert.</p>`;
    return;
  }

  elements.categoryManageList.innerHTML = summaries
    .map((cat) => {
      const badge = getCategoryStatusBadge(cat.inStockCount, cat.lowStockThreshold);
      if (editingCategoryKey === cat.nameLower) {
        return `
        <div class="category-manage-row">
          <form class="category-rename-form" data-edit-cat-key="${escapeHtml(cat.nameLower)}" data-edit-cat-id="${escapeHtml(cat.id || "")}">
            <input type="text" name="name" class="plain-input" maxlength="60" required value="${escapeHtml(cat.name)}" placeholder="Category name *" aria-label="Category name" />
            <div class="field-row">
              <select name="unit" class="plain-input" aria-label="Category unit">
                <option value="pcs" ${cat.unit === "pcs" ? "selected" : ""}>Pieces (pcs)</option>
                <option value="kg" ${cat.unit === "kg" ? "selected" : ""}>Kilograms (kg)</option>
                <option value="L" ${cat.unit === "L" ? "selected" : ""}>Liters (L)</option>
              </select>
              <input type="number" name="threshold" class="plain-input" min="0" step="1" value="${cat.lowStockThreshold}" placeholder="Low alert" aria-label="Low stock alert" />
            </div>
            <div class="category-rename-actions">
              <button type="button" class="btn btn-ghost btn-xs" data-cancel-rename="true">Cancel</button>
              <button type="submit" class="btn btn-primary btn-xs">Save</button>
            </div>
          </form>
        </div>`;
      }
      return `
      <div class="category-manage-row">
        <div class="category-manage-info">
          <div class="category-manage-title-row">
            <span class="category-manage-name">${escapeHtml(cat.name)}</span>
            ${badge}
          </div>
          <span class="category-manage-meta"><strong>${cat.inStockCount} ${escapeHtml(cat.unit)}</strong> in stock • Alert ≤ ${cat.lowStockThreshold} ${escapeHtml(cat.unit)}</span>
        </div>
        <div class="category-manage-actions">
          <button type="button" class="btn btn-ghost btn-xs" data-start-rename="${escapeHtml(cat.nameLower)}">Edit</button>
          <button type="button" class="btn btn-ghost btn-xs icon-btn danger" data-delete-category-key="${escapeHtml(cat.nameLower)}" data-delete-category-id="${escapeHtml(cat.id || "")}" data-delete-category-name="${escapeHtml(cat.name)}" aria-label="Delete ${escapeHtml(cat.name)}" title="Delete">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
            </svg>
          </button>
        </div>
      </div>`;
    })
    .join("");
}

export function renderCategories() {
  renderCategoryBar();
  syncCategorySelect();
  renderCategoryManager();
}

async function createUniqueCategory({ name, unit = "pcs", lowStockThreshold = 3 }) {
  if (!state.user) return null;
  const cleanName = normalizeCategoryName(name);
  if (!cleanName) {
    throw new Error("Category name is required.");
  }
  const cleanUnit = normalizeUnit(unit);
  const existing = getCategorySummaries().find((c) => c.nameLower === cleanName.toLowerCase());
  if (existing) {
    if (!existing.id) {
      await createCategory(state.user.uid, {
        name: existing.name,
        unit: cleanUnit,
        lowStockThreshold
      });
    }
    return existing.name;
  }
  const created = await createCategory(state.user.uid, {
    name: cleanName,
    unit: cleanUnit,
    lowStockThreshold
  });
  return created.name;
}

export function resetProductForm(preferredCategory = null) {
  revokePreviewUrl();
  elements.form.reset();
  elements.editId.value = "";
  hideInlineCategoryCreator();
  const preselect =
    preferredCategory !== null
      ? preferredCategory
      : state.selectedCategory &&
          state.selectedCategory !== "all" &&
          state.selectedCategory !== "__uncategorized__"
        ? getCategorySummaries().find((c) => c.nameLower === state.selectedCategory)?.name || ""
        : "";
  syncCategorySelect(preselect);
  state.selectedImageFile = null;
  state.removeExistingImage = false;
  setImagePreview("");
  elements.moreDetails.open = false;
  elements.formTitle.textContent = "Add Product";
  elements.submitBtn.textContent = "Save Product";
}

export function openProductModal(isEdit = false, preferredCategory = null) {
  if (!isEdit) resetProductForm(preferredCategory);
  openModal("product-modal");
  if (!isEdit && getCategorySummaries().length === 0) {
    showInlineCategoryCreator();
  } else {
    elements.name.focus();
  }
}

export function startEditProduct(productId) {
  const p = state.products.find((item) => item.id === productId);
  if (!p) return;
  revokePreviewUrl();
  elements.editId.value = p.id;
  elements.name.value = p.name || "";
  elements.sku.value = p.sku || "";
  hideInlineCategoryCreator();
  syncCategorySelect(p.category || "");
  elements.cost.value = p.costPrice ?? 0;
  elements.price.value = p.sellingPrice ?? 0;
  state.selectedImageFile = null;
  state.removeExistingImage = false;
  elements.cameraInput.value = "";
  elements.imageInput.value = "";
  setImagePreview(p.thumbUrl || p.imageUrl || "");
  elements.moreDetails.open = Boolean(p.imageUrl);
  elements.formTitle.textContent = `Edit: ${p.name}`;
  elements.submitBtn.textContent = "Update Product";
  openProductModal(true);
}

export function renderProductDetail(switchViewFn) {
  if (!state.selectedProductId) return;
  const p = state.products.find((item) => item.id === state.selectedProductId);
  if (!p) {
    if (state.activeView === "product-detail" && switchViewFn) switchViewFn("products");
    return;
  }

  const itemStock = Number(p.currentStock) || 0;
  const catName = normalizeCategoryName(p.category);
  const catSummary = catName
    ? getCategorySummaries().find((c) => c.nameLower === catName.toLowerCase())
    : null;
  const categoryStock = catSummary ? catSummary.inStockCount : itemStock > 0 ? 1 : 0;
  const unit = catSummary ? catSummary.unit : normalizeUnit(p.unit);
  const threshold = catSummary ? catSummary.lowStockThreshold : Number(p.lowStockThreshold) || 3;
  const catMeta = catSummary
    ? `${catSummary.name} (${categoryStock} ${unit} in stock)`
    : catName;
  const meta = [p.sku ? `Code: ${p.sku}` : "", catMeta].filter(Boolean).join(" • ");

  elements.detailName.textContent = p.name;
  elements.detailMeta.textContent = meta;
  const detailImgSrc = p.imageUrl || p.thumbUrl;
  const detailBusyLabel = pendingImageProducts.get(p.id) || "";
  elements.detailImageWrap.classList.toggle("has-photo", Boolean(detailImgSrc) && !detailBusyLabel);
  elements.detailImageWrap.classList.toggle("is-media-busy", Boolean(detailBusyLabel));
  elements.detailImageWrap.title = detailBusyLabel || (detailImgSrc ? "Click to view full-size photo" : "");
  elements.detailImageWrap.dataset.fullSrc = detailImgSrc || "";
  elements.detailImageWrap.dataset.fullTitle = p.name || "Product Photo";
  const detailOverlay = detailBusyLabel
    ? `<span class="media-busy-overlay" role="status" aria-live="polite"><span class="btn-spinner" aria-hidden="true"></span><span>${escapeHtml(detailBusyLabel)}</span></span>`
    : "";
  elements.detailImageWrap.classList.remove("is-img-loading", "is-img-error");
  elements.detailImageWrap.innerHTML =
    (detailImgSrc
      ? `<img src="${escapeHtml(detailImgSrc)}" alt="${escapeHtml(p.name)}" loading="lazy" data-fetch-img />`
      : PLACEHOLDER_ICON) + detailOverlay;
  bindImageFetchStates(elements.detailImageWrap, PLACEHOLDER_ICON);
  elements.detailStock.textContent = `${categoryStock} ${unit}`;
  elements.detailStatusWrap.innerHTML = getProductStatusBadge(itemStock, categoryStock, threshold);
  elements.detailPrice.textContent = formatMoney(p.sellingPrice);
  elements.detailUnitSub.textContent = `per ${unit}`;
  elements.detailCost.textContent = formatMoney(p.costPrice);
  elements.detailThreshold.textContent = `${threshold} ${unit}`;

  const history = state.transactions
    .filter((tx) => tx.productId === p.id)
    .slice(0, 5);

  if (history.length === 0) {
    elements.detailHistoryList.innerHTML = `<p class="empty-state">No stock movements recorded for this product yet.</p>`;
  } else {
    elements.detailHistoryList.innerHTML = history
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

export function renderProducts() {
  renderCategoryBar();
  renderCategoryManager();

  const wasSkel = Boolean(elements.productsTbody.querySelector(".hc-skel-tr"));
  if (state.productsLoading) {
    elements.productsCount.textContent = "0";
    elements.productsTbody.innerHTML = renderProductTableSkeletons(5);
    elements.productsPagination.classList.add("hidden");
    return;
  }

  const categoryMap = new Map(getCategorySummaries().map((c) => [c.nameLower, c]));
  const search = elements.productSearch.value.trim().slice(0, 100).toLowerCase();
  const filtered = state.products.filter((p) => {
    const catLower = normalizeCategoryName(p.category).toLowerCase();
    if (state.selectedCategory === "__uncategorized__") {
      if (catLower) return false;
    } else if (state.selectedCategory !== "all" && catLower !== state.selectedCategory) {
      return false;
    }

    if (!search) return true;
    return (
      (p.name || "").toLowerCase().includes(search) ||
      (p.sku || "").toLowerCase().includes(search) ||
      catLower.includes(search)
    );
  });

  popNumberChange(elements.productsCount, String(filtered.length));
  const paged = paginateItems(filtered, state.productsPage, state.productsPageSize);
  state.productsPage = renderPagination({
    containerEl: elements.productsPagination,
    currentPage: paged.safePage,
    pageSize: state.productsPageSize,
    totalItems: paged.totalItems,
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

  if (paged.pageItems.length === 0) {
    const emptyMsg = state.products.length === 0
      ? "No products registered yet."
      : "No matching products found in this category.";
    elements.productsTbody.innerHTML = `<tr class="prod-empty-row"><td colspan="6" class="empty-cell">${emptyMsg}</td></tr>`;
    markContentRevealed(elements.productsTbody, wasSkel);
    return;
  }

  elements.productsTbody.innerHTML = paged.pageItems
    .map((p) => {
      const itemStock = Number(p.currentStock) || 0;
      const catName = normalizeCategoryName(p.category);
      const catSummary = catName ? categoryMap.get(catName.toLowerCase()) : null;
      const categoryStock = catSummary ? catSummary.inStockCount : itemStock > 0 ? 1 : 0;
      const unit = catSummary ? catSummary.unit : normalizeUnit(p.unit);
      const threshold = catSummary ? catSummary.lowStockThreshold : Number(p.lowStockThreshold) || 3;
      const badge = getProductStatusBadge(itemStock, categoryStock, threshold);
      const catHtml = catName ? `<span class="category-tag">${escapeHtml(catName)}</span>` : "";
      const skuHtml = p.sku ? `<span class="prod-sku-text">${escapeHtml(p.sku)}</span>` : "";
      const subParts = [catHtml, skuHtml].filter(Boolean).join(" ");
      return `
      <tr class="prod-row clickable-row" data-product-id="${escapeHtml(p.id)}">
        <td class="prod-cell-main">
          <div class="prod-cell">
            ${renderThumbHtml(p)}
            <div class="prod-cell-info">
              <strong>${escapeHtml(p.name)}</strong>
              ${subParts ? `<div class="list-item-sub prod-sub-meta">${subParts}</div>` : ""}
            </div>
          </div>
        </td>
        <td class="num prod-cell-cost" data-label="Cost">${formatMoney(p.costPrice)}</td>
        <td class="num prod-cell-price" data-label="Price">${formatMoney(p.sellingPrice)}</td>
        <td class="num prod-cell-stock" data-label="Stock"><strong>${categoryStock}</strong> ${escapeHtml(unit)}</td>
        <td class="prod-cell-status">${badge}</td>
        <td class="actions-col prod-cell-actions">
          <div class="row-actions">
            <button type="button" class="btn btn-outline btn-xs" data-sell-id="${escapeHtml(p.id)}">Sell</button>
            <button type="button" class="btn btn-outline btn-xs" data-restock-id="${escapeHtml(p.id)}">+Stock</button>
            <button type="button" class="btn btn-ghost btn-xs icon-btn" data-edit-id="${escapeHtml(p.id)}" aria-label="Edit ${escapeHtml(p.name)}" title="Edit">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
              </svg>
            </button>
            <button type="button" class="btn btn-ghost btn-xs icon-btn danger" data-delete-id="${escapeHtml(p.id)}" aria-label="Delete ${escapeHtml(p.name)}" title="Delete">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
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
  markContentRevealed(elements.productsTbody, wasSkel);
  bindImageFetchStates(elements.productsTbody, PLACEHOLDER_ICON);
}

export function requestDeleteProduct(productId) {
  const product = state.products.find((item) => item.id === productId);
  if (!product) return;
  openDeleteConfirm(product, async () => {
    await removeProduct(product.id);
    if (product.imageUrl || product.thumbUrl) {
      const cleanupTask = startBackgroundTask("Removing old photo…", { detail: product.name });
      deleteProductImages(product.id, product.ownerId || null)
        .then(() => cleanupTask.complete("Old photo removed"))
        .catch((err) => {
          console.warn("Storage cleanup warning:", err);
          cleanupTask.fail("Photo cleanup failed");
        });
    }
    showToast("Product deleted.");
  });
}

export function initProducts() {
  elements.detailImageWrap.addEventListener("click", () => {
    const src = elements.detailImageWrap.dataset.fullSrc;
    if (src) openImageModal(src, elements.detailImageWrap.dataset.fullTitle);
  });

  elements.fabAddProduct.addEventListener("click", () => openProductModal(false));

  if (elements.categoryFilterPills) {
    elements.categoryFilterPills.addEventListener("click", (e) => {
      const pill = e.target.closest("[data-category-filter]");
      if (!pill) return;
      state.selectedCategory = pill.dataset.categoryFilter || "all";
      state.productsPage = 1;
      renderProducts();
    });
  }

  document.querySelectorAll(".category-manage-trigger").forEach((triggerBtn) => {
    triggerBtn.addEventListener("click", () => {
      editingCategoryKey = null;
      elements.categoryNewName.value = "";
      if (elements.categoryNewUnit) {
        elements.categoryNewUnit.value = "pcs";
        enhanceSelect(elements.categoryNewUnit);
      }
      if (elements.categoryNewThreshold) {
        elements.categoryNewThreshold.value = "";
      }
      renderCategoryManager();
      openModal("category-modal");
      elements.categoryNewName.focus();
    });
  });

  if (elements.categoryCreateForm) {
    elements.categoryCreateForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.user) return;
      await setSubmitting(elements.categoryCreateForm, elements.categoryCreateBtn, async () => {
        try {
          const cleanName = normalizeCategoryName(elements.categoryNewName.value);
          if (!cleanName) throw new Error("Category name is required.");
          const existing = getCategorySummaries().find((c) => c.nameLower === cleanName.toLowerCase());
          if (existing && existing.id) {
            throw new Error(`Category "${existing.name}" already exists.`);
          }
          const unit = normalizeUnit(elements.categoryNewUnit?.value);
          const lowStockThreshold = parseThresholdInput(elements.categoryNewThreshold?.value, 3);
          const createdName = await createUniqueCategory({
            name: cleanName,
            unit,
            lowStockThreshold
          });
          elements.categoryNewName.value = "";
          if (elements.categoryNewUnit) {
            elements.categoryNewUnit.value = "pcs";
            enhanceSelect(elements.categoryNewUnit);
          }
          if (elements.categoryNewThreshold) {
            elements.categoryNewThreshold.value = "";
          }
          showToast(`Category "${createdName}" added.`);
        } catch (err) {
          notifyError("Create category error", err, "Could not create category.");
        }
      }, "Adding category…");
    });
  }

  if (elements.categoryManageList) {
    elements.categoryManageList.addEventListener("click", (e) => {
      const startRenameBtn = e.target.closest("[data-start-rename]");
      if (startRenameBtn) {
        editingCategoryKey = startRenameBtn.dataset.startRename;
        renderCategoryManager();
        elements.categoryManageList.querySelector('.category-rename-form input[name="name"]')?.focus();
        return;
      }

      if (e.target.closest("[data-cancel-rename]")) {
        editingCategoryKey = null;
        renderCategoryManager();
        return;
      }

      const deleteBtn = e.target.closest("[data-delete-category-key]");
      if (deleteBtn) {
        const key = deleteBtn.dataset.deleteCategoryKey;
        const catId = deleteBtn.dataset.deleteCategoryId || null;
        const catName = deleteBtn.dataset.deleteCategoryName || "";
        const matchingIds = state.products
          .filter((p) => normalizeCategoryName(p.category).toLowerCase() === key)
          .map((p) => p.id);
        const message =
          matchingIds.length > 0
            ? `Delete "${catName}"? ${matchingIds.length} ${matchingIds.length === 1 ? "product" : "products"} will be moved to Uncategorized.`
            : `Delete category "${catName}"?`;
        openConfirmModal({
          title: "Delete Category",
          message,
          confirmLabel: "Delete",
          cancelLabel: "Cancel",
          loadingLabel: "Deleting category…",
          onConfirm: async () => {
            await removeCategory(catId, matchingIds);
            if (state.selectedCategory === key) {
              state.selectedCategory = "all";
            }
            showToast(`Category "${catName}" deleted.`);
          }
        });
      }
    });

    elements.categoryManageList.addEventListener("submit", async (e) => {
      const form = e.target.closest(".category-rename-form");
      if (!form || !state.user) return;
      e.preventDefault();
      const oldKey = form.dataset.editCatKey;
      const catId = form.dataset.editCatId || null;
      const nameInput = form.querySelector('input[name="name"]');
      const unitSelect = form.querySelector('select[name="unit"]');
      const thresholdInput = form.querySelector('input[name="threshold"]');
      const saveBtn = form.querySelector('button[type="submit"]');
      await setSubmitting(form, saveBtn, async () => {
        try {
          const newName = normalizeCategoryName(nameInput?.value);
          if (!newName) throw new Error("Category name is required.");
          const conflict = getCategorySummaries().find(
            (c) => c.nameLower === newName.toLowerCase() && c.nameLower !== oldKey
          );
          if (conflict) {
            throw new Error(`Category "${conflict.name}" already exists.`);
          }
          const unit = normalizeUnit(unitSelect?.value);
          const lowStockThreshold = parseThresholdInput(thresholdInput?.value, 3);
          const matchingIds = state.products
            .filter((p) => normalizeCategoryName(p.category).toLowerCase() === oldKey)
            .map((p) => p.id);
          await updateCategory(
            catId,
            { name: newName, unit, lowStockThreshold },
            matchingIds,
            state.user.uid
          );
          if (state.selectedCategory === oldKey) {
            state.selectedCategory = newName.toLowerCase();
          }
          editingCategoryKey = null;
          renderCategoryManager();
          showToast(`Updated category "${newName}".`);
        } catch (err) {
          notifyError("Update category error", err, "Could not update category.");
        }
      }, "Saving…");
    });
  }

  elements.category.addEventListener("change", () => {
    if (elements.category.value === CREATE_CATEGORY_VALUE) {
      elements.category.value = lastValidCategoryValue;
      enhanceSelect(elements.category);
      showInlineCategoryCreator();
      return;
    }
    lastValidCategoryValue = elements.category.value;
    hideInlineCategoryCreator();
  });

  if (elements.newCategoryBtn) {
    elements.newCategoryBtn.addEventListener("click", () => {
      if (elements.inlineCategoryWrap.classList.contains("hidden")) {
        showInlineCategoryCreator();
      } else {
        hideInlineCategoryCreator();
      }
    });
  }

  if (elements.inlineCategoryCancel) {
    elements.inlineCategoryCancel.addEventListener("click", () => {
      hideInlineCategoryCreator();
    });
  }

  const commitInlineCategory = async () => {
    if (!state.user) return;
    await setSubmitting(null, elements.inlineCategorySave, async () => {
      try {
        const createdName = await createUniqueCategory({
          name: elements.inlineCategoryInput.value,
          unit: normalizeUnit(elements.inlineCategoryUnit?.value),
          lowStockThreshold: parseThresholdInput(elements.inlineCategoryThreshold?.value, 3)
        });
        if (!createdName) return;
        hideInlineCategoryCreator();
        syncCategorySelect(createdName);
        showToast(`Category "${createdName}" selected.`);
        elements.name.focus();
      } catch (err) {
        notifyError("Create category error", err, "Could not create category.");
      }
    }, "Creating…");
  };

  if (elements.inlineCategorySave) {
    elements.inlineCategorySave.addEventListener("click", commitInlineCategory);
  }
  if (elements.inlineCategoryInput) {
    elements.inlineCategoryInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commitInlineCategory();
      }
    });
  }

  elements.scanSkuBtn.addEventListener("click", () => {
    openScannerModal((code) => {
      elements.sku.value = code.slice(0, 60);
      showToast(`Scanned code: ${code}`);
    });
  });

  function handleSelectedImage(file) {
    if (!file) return;
    revokePreviewUrl();
    state.selectedImageFile = file;
    state.removeExistingImage = false;
    state.previewObjectUrl = URL.createObjectURL(file);
    setImagePreview(state.previewObjectUrl);
  }

  elements.cameraBtn.addEventListener("click", () => elements.cameraInput.click());
  elements.uploadBtn.addEventListener("click", () => elements.imageInput.click());

  elements.cameraInput.addEventListener("change", (e) => handleSelectedImage(e.target.files?.[0]));
  elements.imageInput.addEventListener("change", (e) => handleSelectedImage(e.target.files?.[0]));

  elements.imageClearBtn.addEventListener("click", () => {
    revokePreviewUrl();
    state.selectedImageFile = null;
    state.removeExistingImage = true;
    elements.cameraInput.value = "";
    elements.imageInput.value = "";
    setImagePreview("");
  });

  elements.productSearch.addEventListener("input", () => {
    state.productsPage = 1;
    renderProducts();
  });

  elements.productSearchBtn.addEventListener("click", () => {
    state.productsPage = 1;
    renderProducts();
    elements.productSearch.focus();
  });

  elements.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) return;
    const editId = elements.editId.value;
    const imageFile = state.selectedImageFile;
    const shouldRemoveImage = state.removeExistingImage;
    const uid = state.user.uid;
    const existingProduct = editId ? state.products.find((item) => item.id === editId) : null;

    let savedOk = false;
    let savedTargetId = editId;
    let savedName = "";

    await setSubmitting(elements.form, elements.submitBtn, async () => {
      try {
        let selectedCategory = normalizeCategoryName(elements.category.value);
        if (!selectedCategory || selectedCategory === CREATE_CATEGORY_VALUE) {
          const inlineDraft = normalizeCategoryName(elements.inlineCategoryInput?.value);
          if (inlineDraft) {
            setButtonLoading(elements.submitBtn, true, "Creating category…");
            selectedCategory = await createUniqueCategory({
              name: inlineDraft,
              unit: normalizeUnit(elements.inlineCategoryUnit?.value),
              lowStockThreshold: parseThresholdInput(elements.inlineCategoryThreshold?.value, 3)
            });
            hideInlineCategoryCreator();
            setButtonLoading(
              elements.submitBtn,
              true,
              editId ? "Updating product…" : "Saving product…"
            );
          } else {
            showInlineCategoryCreator();
            throw new Error("Please select or create a category first.");
          }
        }

        const sku = requireNonEmptyString(elements.sku.value, "QR Code / Barcode", 60);
        const dup = findDuplicateSkuProduct(state.products, sku, editId || null);
        if (dup) {
          throw new Error(
            `Code "${sku}" is already assigned to "${dup.name}". Each product needs a unique QR/barcode.`
          );
        }

        const catSummary = getCategorySummaries().find(
          (c) => c.nameLower === selectedCategory.toLowerCase()
        );
        const unit = catSummary ? catSummary.unit : "pcs";
        const lowStockThreshold = catSummary ? catSummary.lowStockThreshold : 3;

        const costPrice = parseNonNegativeNumber(elements.cost.value, "Cost price");
        const sellingPrice = parseNonNegativeNumber(elements.price.value, "Selling price");
        if (!isSellingPriceValid(costPrice, sellingPrice)) {
          throw new Error(
            `Selling price (${formatMoney(sellingPrice)}) cannot be lower than cost price (${formatMoney(costPrice)}).`
          );
        }

        const payload = {
          name: requireNonEmptyString(elements.name.value, "Product Name", 120),
          sku,
          category: selectedCategory,
          unit,
          lowStockThreshold,
          costPrice,
          sellingPrice,
          initialStock: editId ? 0 : 1
        };

        savedName = payload.name;
        if (editId) {
          await updateProduct(editId, payload);
          showToast(imageFile ? "Product updated. Uploading photo…" : "Product updated.");
        } else {
          savedTargetId = await registerProduct(uid, payload);
          showToast(imageFile ? "Product saved. Uploading photo…" : "Product registered.");
        }
        savedOk = true;
      } catch (err) {
        notifyError("Save product error", err, "Could not save product. Please try again.");
      }
    }, editId ? "Updating product…" : "Saving product…");

    if (!savedOk) return;
    resetProductForm();
    closeModal("product-modal");

    if (imageFile) {
      const photoTask = startBackgroundTask("Compressing photo…", { detail: savedName });
      setProductMediaBusy(savedTargetId, "Uploading…");
      uploadProductImages(savedTargetId, imageFile, (stage) => photoTask.update(stage))
        .then(({ imageUrl, thumbUrl }) => updateProductImages(savedTargetId, imageUrl, thumbUrl))
        .then(() => {
          setProductMediaBusy(savedTargetId, "");
          photoTask.complete("Photo uploaded");
          showToast("Product photo uploaded.");
        })
        .catch((err) => {
          setProductMediaBusy(savedTargetId, "");
          photoTask.fail("Photo upload failed");
          notifyError("Image upload error", err, "Product saved, but photo upload failed.");
        });
    } else if (editId && shouldRemoveImage) {
      const removeTask = startBackgroundTask("Removing photo…", { detail: savedName });
      setProductMediaBusy(savedTargetId, "Removing…");
      deleteProductImages(savedTargetId, existingProduct?.ownerId || null)
        .then(() => updateProductImages(savedTargetId, null, null))
        .then(() => {
          setProductMediaBusy(savedTargetId, "");
          removeTask.complete("Photo removed");
          showToast("Product photo removed.");
        })
        .catch((err) => {
          setProductMediaBusy(savedTargetId, "");
          removeTask.fail("Photo removal failed");
          notifyError("Image cleanup error", err, "Could not remove old product photo.");
        });
    }
  });
}
