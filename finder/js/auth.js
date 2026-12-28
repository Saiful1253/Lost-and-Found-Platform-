/* LostLink panel — session + role guards. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var panel = global.LL_PANEL || {};

  function safeNext(value) {
    if (!value) return '';
    // Only same-panel relative targets are allowed.
    if (/^(https?:)?\/\//i.test(value) || value.indexOf('..') !== -1) return '';
    // Reject schemes (javascript:, data:) and Windows-style separators.
    if (value.indexOf(':') !== -1 || value.indexOf('\\') !== -1) return '';
    return value.charAt(0) === '/' ? value.slice(1) : value;
  }

  function nextTarget() {
    var params = new URLSearchParams(location.search);
    return safeNext(params.get('next'));
  }

  var requiredRoles = null;

  function goSignIn(next) {
    try { document.documentElement.style.visibility = 'hidden'; } catch (_) {}
    location.replace('signin.html?next=' + encodeURIComponent(next || api.currentPage()));
  }

  function goSignUp(next) {
    location.href = 'signup.html?next=' + encodeURIComponent(next || api.currentPage());
  }

  /**
   * Ensure the current page has a valid session (and optionally the right role).
   * Returns the session or redirects and returns null.
   */
  function requireRole(roles) {
    requiredRoles = roles || [];
    var session = api.getSession();
    if (!session) { goSignIn(); return null; }

    if (roles && roles.length && roles.indexOf(session.user.role) === -1) {
      if (panel.role === 'finder' && session.user.role === 'item_owner') {
        location.replace((global.LL_PANELS.item_owner || 'http://localhost:5502') + '/index.html');
      } else if (panel.role === 'item_owner' && session.user.role === 'finder') {
        location.replace((global.LL_PANELS.finder || 'http://localhost:5501') + '/index.html');
      } else {
        location.replace('index.html');
      }
      return null;
    }

    return session;
  }

  global.addEventListener('pageshow', function () {
    if (requiredRoles !== null) {
      requireRole(requiredRoles);
    }
  });

  global.addEventListener('pagehide', function () {
    document.querySelectorAll('input[type="password"]').forEach(function (input) {
      input.value = '';
    });
  });

  global.addEventListener('storage', function (event) {
    if (requiredRoles === null) return;
    if (!event.key || event.key.indexOf('_token') !== -1 || event.key.indexOf('_user') !== -1) {
      if (!api.getSession()) goSignIn();
    }
  });

  function isLoggedIn() { return !!api.getSession(); }

  async function logout() {
    await api.clearSession();
    location.replace('index.html');
  }

  global.LLAuth = {
    safeNext: safeNext,
    nextTarget: nextTarget,
    goSignIn: goSignIn,
    goSignUp: goSignUp,
    requireRole: requireRole,
    isLoggedIn: isLoggedIn,
    logout: logout
  };
})(window);
