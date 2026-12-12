/* LostLink panel — shared API client.
 * Talks to the Express backend on :5000 and keeps the session in localStorage. */
(function (global) {
  'use strict';

  var panel = global.LL_PANEL || {};
  var API_ORIGIN = 'http://localhost:5000';
  var API_BASE = API_ORIGIN + '/api/v1';
  var TOKEN_KEY = panel.tokenKey || 'lostlink_finder_token';
  var USER_KEY = panel.userKey || 'lostlink_finder_user';

  function safeParse(value, fallback) {
    try { return value ? JSON.parse(value) : fallback; } catch (error) { return fallback; }
  }

  function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }

  function getUser() { return safeParse(localStorage.getItem(USER_KEY), null); }

  function getSession() {
    var token = getToken();
    var user = getUser();
    return token && user ? { token: token, user: user } : null;
  }

  function setSession(user, token) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function updateStoredUser(user) {
    if (!user) return;
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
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

  async function apiRequest(path, options) {
    options = options || {};
    var headers = Object.assign({}, options.headers || {});
    var body = options.body;

    if (body && !(body instanceof FormData) && typeof body !== 'string') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }

    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;

    var response;
    try {
      response = await fetch(API_BASE + path, {
        method: options.method || 'GET',
        headers: headers,
        body: body
      });
    } catch (networkError) {
      throw new Error('Cannot reach the LostLink API. Make sure the backend is running on port 5000.');
    }

    var payload = null;
    try { payload = await response.json(); } catch (error) { /* empty body */ }

    if (response.status === 401 && !options.allow401) {
      if (token) {
        clearSession();
        redirectToSignIn();
      }
      throw new Error((payload && payload.message) || 'Please sign in to continue.');
    }

    if (!response.ok) {
      throw new Error((payload && payload.message) || 'Request failed (' + response.status + ').');
    }

    return payload;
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
    apiRequest: apiRequest
  };
})(window);
