import {
  registerProduct,
  removeProduct,
  updateProduct,
  updateProductImages
} from "./db.js";
import { closeModal, openDeleteConfirm, openImageModal, openModal, openScannerModal } from "./modals.js?v=7";
import { paginateItems, renderPagination } from "./pagination.js";
import { state } from "./state.js";
import { deleteProductImages, uploadProductImages } from "./storage.js";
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
  setSubmitting,
  showToast
} from "./utils.js";

const PLACEHOLDER_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`;

const elements = {
  productsCount: $("products-count"),
  productsTbody: $("products-tbody"),
  productsPagination: $("products-pagination"),
  productSearch: $("product-search"),
  productSearchBtn: $("product-search-btn"),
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
  unit: $("prod-unit"),
  threshold: $("prod-threshold"),
  cost: $("prod-cost"),
  price: $("prod-price"),
  initialStock: $("prod-initial-stock"),
  initialStockWrap: $("prod-initial-stock-wrap"),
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

function revokePreviewUrl() {
  if (state.previewObjectUrl) {
    URL.revokeObjectURL(state.previewObjectUrl);
    state.previewObjectUrl = null;
  }
}

function setImagePreview(src) {
  if (src) {
    elements.imagePreview.innerHTML = `<img src="${escapeHtml(src)}" alt="Preview" />`;
    elements.imagePreview.classList.remove("empty");
    elements.imageClearBtn.classList.remove("hidden");
  } else {
    elements.imagePreview.innerHTML = PLACEHOLDER_ICON;
    elements.imagePreview.classList.add("empty");
    elements.imageClearBtn.classList.add("hidden");
  }
}

function renderThumbHtml(product) {
  const src = product?.thumbUrl || product?.imageUrl;
  if (src) {
    return `<div class="prod-thumb-box"><img src="${escapeHtml(src)}" alt="${escapeHtml(product.name)}" loading="lazy" /></div>`;
  }
  return `<div class="prod-thumb-box" aria-hidden="true">${PLACEHOLDER_ICON}</div>`;
}

function getStockStatusBadge(stock, threshold) {
  if (stock <= 0) return `<span class="badge badge-danger">Out of Stock</span>`;
  if (stock <= threshold) return `<span class="badge badge-warn">Low Stock</span>`;
  return `<span class="badge badge-ok">In Stock</span>`;
}

export function resetProductForm() {
  revokePreviewUrl();
  elements.form.reset();
  elements.editId.value = "";
  elements.unit.value = "pcs";
  elements.threshold.value = "";
  elements.initialStock.value = "";
  state.selectedImageFile = null;
  state.removeExistingImage = false;
  setImagePreview("");
  elements.moreDetails.open = false;
  elements.formTitle.textContent = "Add Product";
  elements.submitBtn.textContent = "Save Product";
  elements.initialStockWrap.classList.remove("hidden");
}

export function openProductModal(isEdit = false) {
  if (!isEdit) resetProductForm();
  openModal("product-modal");
  elements.name.focus();
}

export function startEditProduct(productId) {
  const p = state.products.find((item) => item.id === productId);
  if (!p) return;
  revokePreviewUrl();
  elements.editId.value = p.id;
  elements.name.value = p.name || "";
  elements.sku.value = p.sku || "";
  elements.category.value = p.category || "";
  elements.unit.value = normalizeUnit(p.unit);
  elements.threshold.value = Number(p.lowStockThreshold) > 0 ? p.lowStockThreshold : "";
  elements.cost.value = p.costPrice ?? 0;
  elements.price.value = p.sellingPrice ?? 0;
  state.selectedImageFile = null;
  state.removeExistingImage = false;
  elements.cameraInput.value = "";
  elements.imageInput.value = "";
  setImagePreview(p.thumbUrl || p.imageUrl || "");
  elements.moreDetails.open = Boolean(p.category || p.imageUrl);
  elements.formTitle.textContent = `Edit: ${p.name}`;
  elements.submitBtn.textContent = "Update Product";
  elements.initialStockWrap.classList.add("hidden");
  openProductModal(true);
}

export function renderProductDetail(switchViewFn) {
  if (!state.selectedProductId) return;
  const p = state.products.find((item) => item.id === state.selectedProductId);
  if (!p) {
    if (state.activeView === "product-detail" && switchViewFn) switchViewFn("products");
    return;
  }

  const stock = Number(p.currentStock) || 0;
  const threshold = Number(p.lowStockThreshold) || 0;
  const unit = normalizeUnit(p.unit);
  const meta = [p.sku ? `SKU: ${p.sku}` : "", p.category || "", `Unit: ${unit}`]
    .filter(Boolean)
    .join(" • ");

  elements.detailName.textContent = p.name;
  elements.detailMeta.textContent = meta;
  const detailImgSrc = p.imageUrl || p.thumbUrl;
  elements.detailImageWrap.classList.toggle("has-photo", Boolean(detailImgSrc));
  elements.detailImageWrap.title = detailImgSrc ? "Click to view full-size photo" : "";
  elements.detailImageWrap.dataset.fullSrc = detailImgSrc || "";
  elements.detailImageWrap.dataset.fullTitle = p.name || "Product Photo";
  elements.detailImageWrap.innerHTML = detailImgSrc
    ? `<img src="${escapeHtml(detailImgSrc)}" alt="${escapeHtml(p.name)}" loading="lazy" />`
    : PLACEHOLDER_ICON;
  elements.detailStock.textContent = `${stock} ${unit}`;
  elements.detailStatusWrap.innerHTML = getStockStatusBadge(stock, threshold);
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
  if (state.productsLoading) {
    elements.productsCount.textContent = "0";
    elements.productsTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Loading products...</td></tr>`;
    elements.productsPagination.classList.add("hidden");
    return;
  }

  const search = elements.productSearch.value.trim().slice(0, 100).toLowerCase();
  const filtered = state.products.filter((p) => {
    if (!search) return true;
    return (
      (p.name || "").toLowerCase().includes(search) ||
      (p.sku || "").toLowerCase().includes(search) ||
      (p.category || "").toLowerCase().includes(search)
    );
  });

  elements.productsCount.textContent = String(filtered.length);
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
      : "No matching products found.";
    elements.productsTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">${emptyMsg}</td></tr>`;
    return;
  }

  elements.productsTbody.innerHTML = paged.pageItems
    .map((p) => {
      const stock = Number(p.currentStock) || 0;
      const threshold = Number(p.lowStockThreshold) || 0;
      const unit = normalizeUnit(p.unit);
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
        <td class="num"><strong>${stock}</strong> ${escapeHtml(unit)}</td>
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

export function requestDeleteProduct(productId) {
  const product = state.products.find((item) => item.id === productId);
  if (!product) return;
  openDeleteConfirm(product, async () => {
    await removeProduct(product.id);
    if (state.user) {
      deleteProductImages(state.user.uid, product.id).catch((err) => {
        console.warn("Storage cleanup warning:", err);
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

  elements.scanSkuBtn.addEventListener("click", () => {
    openScannerModal((code) => {
      elements.sku.value = code.slice(0, 60);
      showToast(`Scanned SKU: ${code}`);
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

    await setSubmitting(elements.form, elements.submitBtn, async () => {
      try {
        const rawThreshold = elements.threshold.value.trim();
        const lowStockThreshold = rawThreshold === ""
          ? 3
          : parseNonNegativeNumber(rawThreshold, "Low stock alert");

        const payload = {
          name: requireNonEmptyString(elements.name.value, "Product Name", 120),
          sku: elements.sku.value.trim().slice(0, 60),
          category: elements.category.value.trim().slice(0, 60),
          unit: normalizeUnit(elements.unit.value),
          lowStockThreshold,
          costPrice: parseNonNegativeNumber(elements.cost.value, "Cost price"),
          sellingPrice: parseNonNegativeNumber(elements.price.value, "Selling price"),
          initialStock: editId ? 0 : parseNonNegativeNumber(elements.initialStock.value, "Initial stock")
        };

        let targetId = editId;
        if (editId) {
          await updateProduct(editId, payload);
          showToast("Product updated.");
        } else {
          targetId = await registerProduct(uid, payload);
          showToast("Product registered.");
        }
        resetProductForm();
        closeModal("product-modal");

        if (imageFile) {
          uploadProductImages(uid, targetId, imageFile)
            .then(({ imageUrl, thumbUrl }) => updateProductImages(targetId, imageUrl, thumbUrl))
            .then(() => showToast("Product photo uploaded."))
            .catch((err) => notifyError("Image upload error", err, "Product saved, but photo upload failed."));
        } else if (editId && shouldRemoveImage) {
          deleteProductImages(uid, targetId)
            .then(() => updateProductImages(targetId, null, null))
            .catch((err) => notifyError("Image cleanup error", err, "Could not remove old product photo."));
        }
      } catch (err) {
        notifyError("Save product error", err, "Could not save product. Please try again.");
      }
    });
  });
}
