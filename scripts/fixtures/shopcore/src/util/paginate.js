// paginate(list, page, size) -> { page, pages, total, items } with page clamped to the valid range.
export function paginate(list, page = 1, size = 10) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { page: p, pages, total: list.length, items: list.slice((p - 1) * size, p * size) };
}
