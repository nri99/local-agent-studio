// Sequential ids per prefix: nextId('ORD') -> 'ORD-0001'.
const counters = new Map();
export function nextId(prefix) {
  const n = (counters.get(prefix) || 0) + 1;
  counters.set(prefix, n);
  return prefix + '-' + String(n).padStart(4, '0');
}
export const resetIds = () => counters.clear();
