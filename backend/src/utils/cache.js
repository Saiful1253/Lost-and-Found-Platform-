const store = new Map();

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
  return Promise.resolve(loader()).then((value) => {
    set(key, value, ttlMs);
    return value;
  });
}

module.exports = { get, set, del, clear, wrap };
