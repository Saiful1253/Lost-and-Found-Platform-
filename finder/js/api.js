/* LostLink panel — shared API client.
 * Talks to the Express backend on :5000 and keeps the session in localStorage. */
(function (global) {
  'use strict';

  var panel = global.LL_PANEL || {};
  var isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var API_ORIGIN = isLocal ? 'http://localhost:5000' : (window.LL_API_ORIGIN || 'https://lostlink-api-eight.vercel.app');
  var API_BASE = (window.LL_API_BASE || (API_ORIGIN + '/api/v1')).replace(/\/$/, '');
  var API_REQUEST_TIMEOUT_MS = 20000;
  var API_CACHE_PREFIX = 'lostlink_api_cache_v1_' + (panel.role || 'finder') + '_';
  var API_CACHE_MAX_AGE_MS = 10 * 60 * 1000;
  var API_CACHE_MAX_ENTRIES = 60;
  var panelStoragePrefix = panel.role === 'item_owner' ? 'lostlink_owner' : 'lostlink_finder';
  var TOKEN_KEY = panel.tokenKey || panelStoragePrefix + '_token';
  var USER_KEY = panel.userKey || panelStoragePrefix + '_user';
  var LOCATION_STATE_KEY = panelStoragePrefix + '_location_sharing';
  var LOCATION_SESSION_KEY = panelStoragePrefix + '_location_share_session';
  var liveStarted = false;
  var liveAbortController = null;
  var sharingWatchId = null;
  var sharingTimer = null;
  var sharingGeneration = 0;
  var latestCoordinates = null;
  var sharingSessionId = null;
  var latestPositionAt = 0;
  var pendingLocationUpdate = Promise.resolve();
  var sharingStartCancel = null;
  var sharingStartPromise = null;
  var apiCacheRefreshes = Object.create(null);
  var apiCacheGenerations = Object.create(null);
  var cacheRefreshWarningShown = false;

  function safeParse(value, fallback) {
    try { return value ? JSON.parse(value) : fallback; } catch (error) { return fallback; }
  }

  function getToken() {
    var token = localStorage.getItem(TOKEN_KEY) || '';
    return token && getUser() ? token : '';
  }

  function getUser() {
    var user = safeParse(localStorage.getItem(USER_KEY), null);
    return user && (!panel.role || user.role === panel.role) ? user : null;
  }

  function cacheIdentity(user) {
    return user ? String(user.id) : 'guest';
  }

  function apiCacheKey(path, user) {
    return API_CACHE_PREFIX + encodeURIComponent(cacheIdentity(user)) + '_' + encodeURIComponent(path);
  }

  function cacheGeneration(identity) {
    return apiCacheGenerations[identity] || 0;
  }

  function clearApiCache(user) {
    var identity = cacheIdentity(user);
    var cachePrefix = API_CACHE_PREFIX + encodeURIComponent(identity) + '_';
    // Mark entries stale (keep for instant stale-while-revalidate) instead of deleting.
    apiCacheGenerations[identity] = cacheGeneration(identity) + 1;
    for (var index = localStorage.length - 1; index >= 0; index -= 1) {
      var key = localStorage.key(index);
      if (key && key.indexOf(cachePrefix) === 0) {
        var cached = safeParse(localStorage.getItem(key), null);
        if (cached && typeof cached === 'object') {
          cached.savedAt = 0;
          try { localStorage.setItem(key, JSON.stringify(cached)); } catch (e) { localStorage.removeItem(key); }
        } else {
          localStorage.removeItem(key);
        }
      }
    }
  }

  function readApiCache(key) {
    var stored = localStorage.getItem(key);
    if (!stored) return null;
    var cached = safeParse(stored, null);
    if (!cached || !Object.prototype.hasOwnProperty.call(cached, 'payload')) {
      localStorage.removeItem(key);
      return null;
    }
    var age = typeof cached.savedAt === 'number' ? Date.now() - cached.savedAt : -1;
    if (age < 0 || age > API_CACHE_MAX_AGE_MS) {
      // Stale: serve immediately but force a background refresh.
      cached.stale = true;
    }
    return cached;
  }

  function saveApiCache(key, payload, identity, generation) {
    if (cacheGeneration(identity) !== generation) return;
    try {
      localStorage.setItem(key, JSON.stringify({ payload: payload, savedAt: Date.now() }));
      pruneApiCache(identity);
    } catch (error) {
      global.console.warn('Could not save API response cache:', error.message);
    }
  }

  function pruneApiCache(identity) {
    var cachePrefix = API_CACHE_PREFIX + encodeURIComponent(identity) + '_';
    var entries = [];
    var now = Date.now();
    for (var index = localStorage.length - 1; index >= 0; index -= 1) {
      var key = localStorage.key(index);
      if (!key || key.indexOf(cachePrefix) !== 0) continue;
      var cached = safeParse(localStorage.getItem(key), null);
      if (!cached || typeof cached.savedAt !== 'number' || !Object.prototype.hasOwnProperty.call(cached, 'payload')) {
        localStorage.removeItem(key);
      } else {
        var age = now - cached.savedAt;
        // Keep stale (savedAt===0) entries so stale-while-revalidate works, but cap by count.
        entries.push({ key: key, savedAt: cached.savedAt, age: age });
      }
    }
    // Drop very old non-stale overflow, but prefer keeping freshest; remove oldest first.
    entries.sort(function (a, b) { return a.savedAt - b.savedAt; });
    while (entries.length > API_CACHE_MAX_ENTRIES) {
      localStorage.removeItem(entries.shift().key);
    }
  }

  function getSession() {
    var token = getToken();
    var user = getUser();
    return token && user ? { token: token, user: user } : null;
  }

  function setSession(user, token) {
    var previousUser = getUser();
    var previousToken = getToken();
    var wasSharing = isLocationSharing();
    stopLocationWatcher();
    if (previousUser && String(previousUser.id) !== String(user.id)) clearApiCache(previousUser);
    if (wasSharing && previousUser && String(previousUser.id) !== String(user.id)) {
      deleteLiveLocation(previousToken);
      localStorage.removeItem(LOCATION_SESSION_KEY);
    }
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    if (user && ['finder', 'item_owner'].indexOf(user.role) !== -1) {
      localStorage.setItem(LOCATION_STATE_KEY, String(user.id) + ':on');
    }
  }

  function updateStoredUser(user) {
    if (!user) return;
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    clearApiCache(user);
  }

  function clearSession() {
    var token = getToken();
    var user = getUser();
    stopLocationWatcher();
    clearApiCache(user);
    localStorage.removeItem(LOCATION_STATE_KEY);
    localStorage.removeItem(LOCATION_SESSION_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    if (liveAbortController) liveAbortController.abort();
    if (token && user && ['finder', 'item_owner'].indexOf(user.role) !== -1) {
      return deleteLiveLocation(token);
    }
    return Promise.resolve();
  }

  function mediaUrl(url) {
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    return API_ORIGIN + (url.charAt(0) === '/' ? url : '/' + url);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(value) {
    if (!value) return '—';
    var date = new Date(value);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function formatDateTime(value) {
    if (!value) return '—';
    var date = new Date(value);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function currentPage() {
    return (location.pathname.split('/').pop() || 'index.html') + location.search;
  }

  function redirectToSignIn() {
    if (/signin\.html$/.test(location.pathname)) return;
    location.href = 'signin.html?next=' + encodeURIComponent(currentPage());
  }

  async function requestFresh(path, options) {
    options = options || {};
    var headers = Object.assign({}, options.headers || {});
    var body = options.body;
    var method = String(options.method || 'GET').toUpperCase();

    if (body && !(body instanceof FormData) && typeof body !== 'string') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }

    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;

    var response;
    var timedOut = false;
    var requestController = new AbortController();
    // No hard abort timeout for normal GET reads: slow DB/cold start should not
    // erase already-rendered cached UI. Keep a guard for mutations/explicit abort.
    var shouldTimeout = method !== 'GET' || options.timeoutMs;
    var timeoutMs = options.timeoutMs || (method === 'GET' ? 60000 : API_REQUEST_TIMEOUT_MS);
    var requestTimer = shouldTimeout ? global.setTimeout(function () {
      timedOut = true;
      requestController.abort();
    }, timeoutMs) : null;
    var payload = null;
    try {
      response = await fetch(API_BASE + path, {
        method: method,
        headers: headers,
        body: body,
        signal: requestController.signal
      });
      try {
        payload = await response.json();
      } catch (error) {
        if (timedOut) throw error;
      }
    } catch (networkError) {
      if (timedOut) {
        throw new Error(method === 'GET'
          ? 'Loading is taking longer than expected. Showing saved data if available; check backend/database.'
          : 'The LostLink API did not respond in time. Check that the backend and database are running.');
      }
      throw new Error('Cannot reach the LostLink API. Make sure the backend is running on port 5000.');
    } finally {
      if (requestTimer) global.clearTimeout(requestTimer);
    }

    if (response.status === 401 && !options.allow401) {
      if (token) {
        clearSession();
        redirectToSignIn();
      }
      throw new Error((payload && payload.message) || 'Please sign in to continue.');
    }

    if (!response.ok) {
      var requestError = new Error((payload && payload.message) || 'Request failed (' + response.status + ').');
      requestError.status = response.status;
      throw requestError;
    }

    return payload;
  }

  function refreshApiCache(path, options, key, cached) {
    if (apiCacheRefreshes[key]) return;
    var identity = cacheIdentity(getUser());
    var generation = cacheGeneration(identity);
    var refreshPromise = requestFresh(path, options).then(function (payload) {
      if (cacheGeneration(identity) !== generation) return;
      var changed = JSON.stringify(payload) !== JSON.stringify(cached.payload);
      saveApiCache(key, payload, identity, generation);
      if (changed) emitLiveEvent('ll:data-changed', { source: 'api-cache-refresh' });
    }).catch(function (error) {
      if (error.status === 401 || error.status === 403) {
        localStorage.removeItem(key);
        emitLiveEvent('ll:data-changed', { source: 'api-cache-refresh' });
      }
      global.console.warn('Could not refresh cached API response:', error.message);
      if (!cacheRefreshWarningShown && global.LLUI && typeof global.LLUI.toast === 'function') {
        cacheRefreshWarningShown = true;
        global.LLUI.toast('Showing saved data; latest refresh failed. ' + error.message, true);
      }
    }).finally(function () {
      if (apiCacheRefreshes[key] === refreshPromise) delete apiCacheRefreshes[key];
    });
    apiCacheRefreshes[key] = refreshPromise;
  }

  function apiRequest(path, options) {
    options = options || {};
    var method = String(options.method || 'GET').toUpperCase();
    if (method === 'GET' && options.cache !== false) {
      var user = getUser();
      var identity = cacheIdentity(user);
      var key = apiCacheKey(path, user);
      var cached = readApiCache(key);
      if (cached) {
        refreshApiCache(path, options, key, cached);
        return Promise.resolve(cached.payload);
      }
      var generation = cacheGeneration(identity);
      return requestFresh(path, options).then(function (payload) {
        saveApiCache(key, payload, identity, generation);
        return payload;
      });
    }

    return requestFresh(path, options).then(function (payload) {
      if (method !== 'GET') clearApiCache(getUser());
      return payload;
    });
  }

  function emitLiveEvent(name, detail) {
    global.dispatchEvent(new global.CustomEvent(name, { detail: detail || {} }));
  }

  function locationStateFor(user) {
    return user && localStorage.getItem(LOCATION_STATE_KEY) === String(user.id) + ':on';
  }

  function isLocationSharing() {
    var user = getUser();
    return !!(getToken() && user && ['finder', 'item_owner'].indexOf(user.role) !== -1 && locationStateFor(user));
  }

  function shouldAutoStartLocationSharing() {
    var user = getUser();
    return !!(getToken() && user && ['finder', 'item_owner'].indexOf(user.role) !== -1 &&
      localStorage.getItem(LOCATION_STATE_KEY) !== String(user.id) + ':off');
  }

  function emitLocationStatus(state, message) {
    emitLiveEvent('ll:location-sharing', { state: state, message: message || '' });
  }

  function stopLocationWatcher() {
    sharingGeneration += 1;
    if (sharingStartCancel) {
      var cancel = sharingStartCancel;
      sharingStartCancel = null;
      cancel();
    }
    if (sharingWatchId !== null && global.navigator.geolocation) {
      global.navigator.geolocation.clearWatch(sharingWatchId);
    }
    if (sharingTimer) global.clearInterval(sharingTimer);
    sharingWatchId = null;
    sharingTimer = null;
    latestCoordinates = null;
    sharingSessionId = null;
    latestPositionAt = 0;
  }

  function deleteLiveLocation(token) {
    if (!token) return Promise.resolve();
    return global.fetch(API_BASE + '/users/live-location', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token },
      keepalive: true
    }).then(function (response) {
      if (!response.ok) throw new Error('Could not clear the shared location (HTTP ' + response.status + ').');
    }).catch(function (error) {
      global.console.error('Could not clear shared location:', error);
    });
  }

  function queueLocationUpdate(coordinates, generation) {
    var request = pendingLocationUpdate.then(function () {
      if (generation !== sharingGeneration || !isLocationSharing()) return;
      function sendUpdate() {
        return apiRequest('/users/live-location', {
          method: 'POST',
          body: Object.assign({}, coordinates, { share_session_id: sharingSessionId })
        });
      }
      return sendUpdate().catch(async function (error) {
        if (error.status !== 409 || generation !== sharingGeneration || !isLocationSharing()) throw error;
        var response = await apiRequest('/users/live-location/start', { method: 'POST' });
        if (generation !== sharingGeneration || !isLocationSharing()) throw error;
        sharingSessionId = response.data.share_session_id;
        localStorage.setItem(LOCATION_SESSION_KEY, String(getUser().id) + ':' + sharingSessionId);
        return sendUpdate();
      });
    });
    pendingLocationUpdate = request.catch(function (error) {
      if (generation === sharingGeneration) emitLocationStatus('error', error.message);
    });
    return request;
  }

  function startLocationSharing() {
    var user = getUser();
    if (!getToken() || !user || ['finder', 'item_owner'].indexOf(user.role) === -1) {
      return Promise.reject(new Error('Sign in as a Finder or Item Owner to share your location.'));
    }
    if (!global.navigator.geolocation) {
      return Promise.reject(new Error('This browser does not support location sharing.'));
    }
    if (sharingStartPromise) {
      if (isLocationSharing()) return sharingStartPromise;
      return sharingStartPromise.then(startLocationSharing, startLocationSharing);
    }
    if (sharingWatchId !== null) return Promise.resolve(true);

    localStorage.setItem(LOCATION_STATE_KEY, String(user.id) + ':on');
    var generation = ++sharingGeneration;
    var token = getToken();
    emitLocationStatus('starting', 'Requesting your location permission…');

    var savedSession = localStorage.getItem(LOCATION_SESSION_KEY) || '';
    var sessionParts = savedSession.split(':');
    var savedSessionId = sessionParts[0] === String(user.id) && /^[a-f0-9]{48}$/.test(sessionParts[1] || '')
      ? sessionParts[1]
      : null;
    var startRequest = savedSessionId
      ? Promise.resolve({ data: { share_session_id: savedSessionId } })
      : apiRequest('/users/live-location/start', { method: 'POST' });
    var startPromise = startRequest.then(function (response) {
      if (generation !== sharingGeneration || !isLocationSharing()) {
        return deleteLiveLocation(token).then(function () { return false; });
      }
      var sessionId = response && response.data && response.data.share_session_id;
      if (typeof sessionId !== 'string' || !/^[a-f0-9]{48}$/.test(sessionId)) {
        throw new Error('The server did not create a valid location-sharing session.');
      }
      sharingSessionId = sessionId;
      localStorage.setItem(LOCATION_SESSION_KEY, String(user.id) + ':' + sessionId);

      return new Promise(function (resolve, reject) {
        var resolved = false;
        var updateInProgress = false;
      var timeout = global.setTimeout(function () {
        fail(new Error('Could not get your location. Check browser permission and try again.'));
      }, 25000);

      function fail(error) {
        if (generation !== sharingGeneration) return;
        global.clearTimeout(timeout);
        sharingStartCancel = null;
        stopLocationWatcher();
        localStorage.setItem(LOCATION_STATE_KEY, String(user.id) + ':off');
        localStorage.removeItem(LOCATION_SESSION_KEY);
        emitLocationStatus('error', error.message);
        deleteLiveLocation(token);
        if (!resolved) {
          resolved = true;
          reject(error);
        }
      }

      sharingStartCancel = function () {
        global.clearTimeout(timeout);
        if (!resolved) {
          resolved = true;
          resolve(false);
        }
      };

      try {
        sharingWatchId = global.navigator.geolocation.watchPosition(function (position) {
          if (generation !== sharingGeneration) return;
          latestCoordinates = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude
          };
          latestPositionAt = Date.now();
          if (!resolved && !updateInProgress) {
            updateInProgress = true;
            queueLocationUpdate(latestCoordinates, generation).then(function () {
              if (generation !== sharingGeneration || resolved) return;
              global.clearTimeout(timeout);
              resolved = true;
              sharingStartCancel = null;
              emitLocationStatus('active', 'Admins can see your live location while it is on.');
              resolve(true);
            }).catch(fail);
          }
        }, function (error) {
          var message = error.code === 1
            ? 'Location permission was denied. Allow location access in your browser to share.'
            : 'Could not read your location. Check GPS and browser permissions.';
          fail(new Error(message));
        }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });

        sharingTimer = global.setInterval(function () {
          if (latestCoordinates && Date.now() - latestPositionAt <= 60000 && generation === sharingGeneration) {
            queueLocationUpdate(latestCoordinates, generation).catch(function () {});
          }
        }, 30000);
      } catch (error) {
        fail(error);
      }
      });
    }).catch(function (error) {
      if (generation === sharingGeneration && isLocationSharing()) {
        localStorage.setItem(LOCATION_STATE_KEY, String(user.id) + ':off');
        stopLocationWatcher();
        emitLocationStatus('error', error.message);
        deleteLiveLocation(token);
      }
      throw error;
    });
    var trackedStart = startPromise.finally(function () {
      if (sharingStartPromise === trackedStart) sharingStartPromise = null;
    });
    sharingStartPromise = trackedStart;
    return trackedStart;
  }

  async function stopLocationSharing() {
    var user = getUser();
    var token = getToken();
    var wasSharing = isLocationSharing() || sharingWatchId !== null;
    if (user) localStorage.setItem(LOCATION_STATE_KEY, String(user.id) + ':off');
    localStorage.removeItem(LOCATION_SESSION_KEY);
    stopLocationWatcher();
    if (wasSharing) emitLocationStatus('stopping', 'Turning off location sharing…');
    if (wasSharing && token) {
      await apiRequest('/users/live-location', { method: 'DELETE' });
    }
    emitLocationStatus('off', 'Location sharing is off.');
  }

  global.addEventListener('storage', function (event) {
    if (event.key === LOCATION_STATE_KEY && !isLocationSharing() && sharingWatchId !== null) {
      stopLocationWatcher();
      emitLocationStatus('off', 'Location sharing was stopped in another tab.');
    }
  });

  function wait(milliseconds) {
    return new Promise(function (resolve) { global.setTimeout(resolve, milliseconds); });
  }

  async function runLiveUpdates() {
    var retryDelay = 1000;
    var hasConnected = false;
    while (getToken() || (document.getElementById('catalogGrid') && !getToken())) {
      var controller = new AbortController();
      liveAbortController = controller;
      try {
        var token = getToken();
        var headers = { Accept: 'text/event-stream' };
        if (token) headers.Authorization = 'Bearer ' + token;
        var eventPath = token ? '/events' : '/events/public';
        var response = await fetch(API_BASE + eventPath, {
          headers: headers,
          signal: controller.signal
        });
        if (response.status === 401) {
          clearSession();
          redirectToSignIn();
          return;
        }
        if (!response.ok || !response.body) {
          throw new Error('Live updates are unavailable (HTTP ' + response.status + ').');
        }

        if (hasConnected) emitLiveEvent('ll:data-changed');
        hasConnected = true;
        emitLiveEvent('ll:realtime-status', { connected: true });
        retryDelay = 1000;
        var reader = response.body.getReader();
        var decoder = new TextDecoder();
        var buffer = '';
        while (true) {
          var chunk = await reader.read();
          if (chunk.done) break;
          buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, '\n');
          var boundary;
          while ((boundary = buffer.indexOf('\n\n')) >= 0) {
            var frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            var eventName = 'message';
            frame.split('\n').forEach(function (line) {
              if (line.indexOf('event:') === 0) eventName = line.slice(6).trim();
            });
            if (eventName === 'data-changed') emitLiveEvent('ll:data-changed');
          }
        }
        emitLiveEvent('ll:realtime-status', { connected: false });
      } catch (error) {
        if (controller.signal.aborted) break;
        emitLiveEvent('ll:realtime-status', { connected: false, error: error.message });
      }

      if (getToken()) {
        await wait(retryDelay);
        retryDelay = Math.min(retryDelay * 2, 30000);
      }
    }
    liveStarted = false;
    liveAbortController = null;
  }

  function startLiveUpdates() {
    if (liveStarted || (!getToken() && !document.getElementById('catalogGrid'))) return;
    liveStarted = true;
    runLiveUpdates();
  }

  function onDataChanged(callback) {
    var timer = null;
    var handler = function () {
      global.clearTimeout(timer);
      timer = global.setTimeout(function () {
        Promise.resolve(callback()).catch(function (error) {
          global.console.error('Live data refresh failed:', error);
        });
      }, 200);
    };
    global.addEventListener('ll:data-changed', handler);
    return function () {
      global.removeEventListener('ll:data-changed', handler);
      global.clearTimeout(timer);
    };
  }

  function getCachedPayload(path) {
    var key = apiCacheKey(path, getUser());
    var cached = readApiCache(key);
    return cached ? cached.payload : null;
  }

  global.LLApi = {
    API_ORIGIN: API_ORIGIN,
    API_BASE: API_BASE,
    TOKEN_KEY: TOKEN_KEY,
    USER_KEY: USER_KEY,
    getToken: getToken,
    getUser: getUser,
    getSession: getSession,
    setSession: setSession,
    updateStoredUser: updateStoredUser,
    clearSession: clearSession,
    mediaUrl: mediaUrl,
    escapeHtml: escapeHtml,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    currentPage: currentPage,
    redirectToSignIn: redirectToSignIn,
    apiRequest: apiRequest,
    getCachedPayload: getCachedPayload,
    isLocationSharing: isLocationSharing,
    shouldAutoStartLocationSharing: shouldAutoStartLocationSharing,
    startLocationSharing: startLocationSharing,
    stopLocationSharing: stopLocationSharing,
    startLiveUpdates: startLiveUpdates,
    onDataChanged: onDataChanged
  };
  startLiveUpdates();
})(window);
