// sortBy(list, 'name', '-price'): returns a sorted copy, comparing key by key; a leading '-' means descending.
export function sortBy(list, ...keys) {
  return [...list].sort((a, b) => {
    for (const k of keys) {
      const desc = k.startsWith('-');
      const f = desc ? k.slice(1) : k;
      const x = a[f], y = b[f];
      if (x === y) return 0;
      const c = x < y ? -1 : 1;
      return desc ? -c : c;
    }
    return 0;
  });
}
