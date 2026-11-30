export const PAGE_SIZE_OPTIONS = [5, 10, 20, 50, 100];

export function paginateItems(items, currentPage, pageSize) {
  const safeSize = PAGE_SIZE_OPTIONS.includes(Number(pageSize)) ? Number(pageSize) : 10;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.min(Math.max(1, Number(currentPage) || 1), totalPages);
  const startIdx = (safePage - 1) * safeSize;
  return {
    safePage,
    safeSize,
    totalItems,
    totalPages,
    start: totalItems === 0 ? 0 : startIdx + 1,
    end: Math.min(safePage * safeSize, totalItems),
    pageItems: items.slice(startIdx, startIdx + safeSize)
  };
}

export function renderPagination({
  containerEl,
  currentPage,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange
}) {
  if (!containerEl) return 1;
  if (totalItems === 0) {
    containerEl.classList.add("hidden");
    containerEl.innerHTML = "";
    return 1;
  }

  const safeSize = PAGE_SIZE_OPTIONS.includes(Number(pageSize)) ? Number(pageSize) : 10;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.min(Math.max(1, Number(currentPage) || 1), totalPages);
  const start = (safePage - 1) * safeSize + 1;
  const end = Math.min(safePage * safeSize, totalItems);

  const optionsHtml = PAGE_SIZE_OPTIONS.map(
    (size) => `<option value="${size}" ${size === safeSize ? "selected" : ""}>${size} / page</option>`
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
