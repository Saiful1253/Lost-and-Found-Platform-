const store = new Map();
const inFlight = new Map();
const MAX_CACHE_ENTRIES = 500;

function get(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

function set(key, value, ttlMs = 30000) {
  if (store.size >= MAX_CACHE_ENTRIES && !store.has(key)) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }
  store.set(key, { value, expiresAt: Date.now() + Math.max(0, ttlMs) });
}

function del(key) {
  store.delete(key);
}

function clear(prefix) {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

function wrap(key, ttlMs, loader) {
  const cached = get(key);
  if (cached !== null) return Promise.resolve(cached);
  if (inFlight.has(key)) return inFlight.get(key);

  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      set(key, value, ttlMs);
      return value;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

module.exports = { get, set, del, clear, wrap };
