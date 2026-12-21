const API_BASE = 'http://localhost:5000/api/v1';
let adminLiveStarted = false;
let adminLiveController = null;
const ADMIN_CACHE_PREFIX = 'lostlink_admin_page_cache_v2:';
const ADMIN_CACHE_REFRESH_AFTER_MS = 5000;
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
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const cached = JSON.parse(raw);
    if (!cached || typeof cached.savedAt !== 'number' || !cached.data) return null;
    cached.stale = (Date.now() - cached.savedAt) >= ADMIN_CACHE_REFRESH_AFTER_MS;
    return cached;
  } catch (error) {
    console.warn('Could not read cached Admin page data:', error.message);
    return null;
  }
}

function writeAdminPageCache(key, data) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch (error) {
    console.warn('Could not cache Admin page data:', error.message);
  }
}

function clearAdminPageCache() {
  // Mark stale (keep for instant stale-while-revalidate) instead of deleting.
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index);
      if (key && key.startsWith(ADMIN_CACHE_PREFIX)) {
        const raw = sessionStorage.getItem(key);
        if (!raw) continue;
        try {
          const cached = JSON.parse(raw);
          if (cached && typeof cached === 'object') { cached.savedAt = 0; sessionStorage.setItem(key, JSON.stringify(cached)); }
          else sessionStorage.removeItem(key);
        } catch (_) { sessionStorage.removeItem(key); }
      }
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
  // Keep mutations bounded; don't hard-abort normal GETs so cached UI stays usable.
  const timer = method === 'GET' ? null : setTimeout(() => controller.abort(), 15000);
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
        emitAdminLiveEvent('ll:data-changed');
      }
      writeAdminPageCache(key, data);
    })
    .catch((error) => {
      console.error(`Could not refresh cached Admin data for ${endpoint}:`, error);
      emitAdminLiveEvent('ll:admin-cache-error', { message: error.message });
    })
    .finally(() => adminCacheRefreshes.delete(key));
  adminCacheRefreshes.set(key, refresh);
}

async function apiRequest(endpoint, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const cacheKey = method === 'GET' ? adminPageCacheKey(endpoint) : null;
  if (cacheKey) {
    const cached = readAdminPageCache(cacheKey);
    if (cached) {
      if (cached.stale) {
        refreshAdminPageCache(endpoint, options, cacheKey, cached.data);
      }
      return cached.data;
    }
  }

  const data = await fetchApi(endpoint, options);
  if (cacheKey) writeAdminPageCache(cacheKey, data);
  else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) clearAdminPageCache();
  return data;
}

function emitAdminLiveEvent(name, detail) {
  if (name === 'll:data-changed') clearAdminPageCache();
  window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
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

