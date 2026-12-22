const API_BASE = 'http://localhost:5000/api/v1';
let adminLiveStarted = false;
let adminLiveController = null;
const ADMIN_CACHE_PREFIX = 'lostlink_admin_page_cache_v2:';
const ADMIN_CACHE_REFRESH_AFTER_MS = 24 * 60 * 60 * 1000; // refresh only on real data change / manual refresh
const adminCacheRefreshes = new Map();

function getAdminToken() {
  return localStorage.getItem('lostlink_admin_token');
}

function getAdminUser() {
  const raw = localStorage.getItem('lostlink_admin_user');
  return raw ? JSON.parse(raw) : null;
}

function saveAdminAuth(token, user) {
  localStorage.setItem('lostlink_admin_token', token);
  localStorage.setItem('lostlink_admin_user', JSON.stringify(user));
}

function adminLogout() {
  if (adminLiveController) adminLiveController.abort();
  clearAdminPageCache();
  try {
    localStorage.removeItem('lostlink_admin_token');
    localStorage.removeItem('lostlink_admin_user');
  } catch (_) {}
  window.location.replace('./index.html');
}

function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.style.background = isError ? '#dc2626' : '#0f172a';
  toast.style.display = 'block';
  setTimeout(() => {
    toast.style.display = 'none';
  }, 3000);
}

function adminPageCacheKey(endpoint) {
  const path = endpoint.split('?')[0];
  if ((!path.startsWith('/admin/') || path === '/admin/live-locations') &&
      path !== '/users/profile') return null;
  const user = getAdminUser();
  return user ? `${ADMIN_CACHE_PREFIX}${user.id}:${endpoint}` : null;
}

function readAdminPageCache(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const cached = JSON.parse(raw);
    if (!cached || typeof cached.savedAt !== 'number' || !cached.data) return null;
    const age = Date.now() - cached.savedAt;
    cached.stale = age >= ADMIN_CACHE_REFRESH_AFTER_MS;
    // Very old entries are unusable; drop them.
    if (age > 24 * 60 * 60 * 1000) { localStorage.removeItem(key); return null; }
    return cached;
  } catch (error) {
    console.warn('Could not read cached Admin page data:', error.message);
    return null;
  }
}

function writeAdminPageCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch (error) {
    console.warn('Could not cache Admin page data:', error.message);
  }
}

function markAdminPageCacheStale() {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith(ADMIN_CACHE_PREFIX)) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          const cached = JSON.parse(raw);
          if (cached && typeof cached === 'object') { cached.savedAt = 0; localStorage.setItem(key, JSON.stringify(cached)); }
        } catch (_) { localStorage.removeItem(key); }
      }
    }
  } catch (error) {
    console.warn('Could not mark cached Admin page data stale:', error.message);
  }
}

function clearAdminPageCache() {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith(ADMIN_CACHE_PREFIX)) localStorage.removeItem(key);
    }
  } catch (error) {
    console.warn('Could not clear cached Admin page data:', error.message);
  }
}

async function fetchApi(endpoint, options) {
  const token = getAdminToken();
  const headers = { ...(options.headers || {}) };

  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res;
  const method = String((options && options.method) || 'GET').toUpperCase();
  const controller = new AbortController();
  // Bound requests so admin UI never hangs; cached data stays visible on timeout.
  const timer = setTimeout(() => controller.abort(), method === 'GET' ? 5000 : 15000);
  try {
    res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers, signal: controller.signal });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(method === 'GET' ? 'Loading is taking longer than expected. Showing saved data if available.' : 'API request timed out. Check backend server.');
    throw new Error('Cannot connect to API server. Make sure backend is running on http://localhost:5000');
  } finally {
    if (timer) clearTimeout(timer);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !endpoint.includes('/auth/login')) {
      adminLogout();
    }
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
}

function refreshAdminPageCache(endpoint, options, key, cachedData) {
  if (adminCacheRefreshes.has(key)) return;
  const refresh = fetchApi(endpoint, options)
    .then((data) => {
      const changed = JSON.stringify(data) !== JSON.stringify(cachedData);
      if (changed) {
        writeAdminPageCache(key, data);
        emitAdminLiveEvent('ll:data-changed', { keepCacheFresh: true });
      } else {
        // Data same: just mark fresh so we don't keep retrying.
        writeAdminPageCache(key, data);
      }
    })
    .catch((error) => {
      console.warn(`Could not refresh cached Admin data for ${endpoint}:`, error.message);
      emitAdminLiveEvent('ll:admin-cache-error', { message: error.message, endpoint });
    })
    .finally(() => adminCacheRefreshes.delete(key));
  adminCacheRefreshes.set(key, refresh);
}
async function apiRequest(endpoint, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const cacheKey = method === 'GET' ? adminPageCacheKey(endpoint) : null;
  const cached = cacheKey ? readAdminPageCache(cacheKey) : null;
  if (cached) {
    if (cached.stale) refreshAdminPageCache(endpoint, options, cacheKey, cached.data);
    return cached.data;
  }

  try {
    const data = await fetchApi(endpoint, options);
    if (cacheKey) writeAdminPageCache(cacheKey, data);
    else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) clearAdminPageCache();
    return data;
  } catch (error) {
    // On timeout/network error, serve stale cache if any (keeps UI responsive).
    if (cacheKey) {
      const stale = readAdminPageCache(cacheKey);
      if (stale) {
        console.warn('Using stale admin cache after request failure:', error.message);
        refreshAdminPageCache(endpoint, options, cacheKey, stale.data);
        return stale.data;
      }
    }
    throw error;
  }
}

function emitAdminLiveEvent(name, detail) {
  // Real data change: mark stale so next load refetches once. No periodic refresh.
  if (name === 'll:data-changed' && !(detail && detail.keepCacheFresh)) markAdminPageCacheStale();
  window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
}

function peekAdminPageCache(endpoint) {
  const key = adminPageCacheKey(endpoint);
  if (!key) return null;
  const cached = readAdminPageCache(key);
  return cached ? cached.data : null;
}

function waitForAdminLiveRetry(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function runAdminLiveUpdates() {
  let retryDelay = 1000;
  while (getAdminToken()) {
    const controller = new AbortController();
    adminLiveController = controller;
    try {
      const response = await fetch(`${API_BASE}/events`, {
        headers: { Authorization: `Bearer ${getAdminToken()}`, Accept: 'text/event-stream' },
        signal: controller.signal
      });
      if (response.status === 401) {
        adminLogout();
        return;
      }
      if (!response.ok || !response.body) {
        throw new Error(`Live updates are unavailable (HTTP ${response.status}).`);
      }

      emitAdminLiveEvent('ll:realtime-status', { connected: true });
      retryDelay = 1000;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, '\n');
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const eventLine = frame.split('\n').find((line) => line.startsWith('event:'));
          if (eventLine) {
            const eventName = eventLine.slice(6).trim();
            if (eventName === 'data-changed') {
              emitAdminLiveEvent('ll:data-changed');
            } else if (eventName === 'live-location-changed') {
              emitAdminLiveEvent('ll:live-location-changed');
            }
          }
        }
      }
      emitAdminLiveEvent('ll:realtime-status', { connected: false });
    } catch (error) {
      if (controller.signal.aborted) break;
      emitAdminLiveEvent('ll:realtime-status', { connected: false, error: error.message });
    }

    if (getAdminToken()) {
      await waitForAdminLiveRetry(retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30000);
    }
  }
  adminLiveStarted = false;
  adminLiveController = null;
}

function startAdminLiveUpdates() {
  if (adminLiveStarted || !getAdminToken()) return;
  adminLiveStarted = true;
  runAdminLiveUpdates();
}

function onAdminDataChanged(callback) {
  let timer = null;
  const handler = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      Promise.resolve(callback()).catch((error) => console.error('Live data refresh failed:', error));
    }, 200);
  };
  window.addEventListener('ll:data-changed', handler);
  return () => {
    window.removeEventListener('ll:data-changed', handler);
    clearTimeout(timer);
  };
}

function onAdminLiveLocationsChanged(callback) {
  let timer = null;
  const handler = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      Promise.resolve(callback()).catch((error) => console.error('Live location refresh failed:', error));
    }, 200);
  };
  window.addEventListener('ll:live-location-changed', handler);
  return () => {
    window.removeEventListener('ll:live-location-changed', handler);
    clearTimeout(timer);
  };
}

startAdminLiveUpdates();


