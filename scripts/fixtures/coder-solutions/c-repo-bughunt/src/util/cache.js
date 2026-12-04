// memoize(fn): caches fn's result per argument list (objects compared by content); m.clear() empties the cache.
export function memoize(fn, keyFn = (...args) => JSON.stringify(args)) {
  const cache = new Map();
  const m = (...args) => {
    const k = keyFn(...args);
    if (!cache.has(k)) cache.set(k, fn(...args));
    return cache.get(k);
  };
  m.clear = () => cache.clear();
  return m;
}
