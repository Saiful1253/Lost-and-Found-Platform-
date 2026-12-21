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

  function goSignIn(next) {
    location.href = 'signin.html?next=' + encodeURIComponent(next || api.currentPage());
  }

  function goSignUp(next) {
    location.href = 'signup.html?next=' + encodeURIComponent(next || api.currentPage());
  }

  /**
   * Ensure the current page has a valid session (and optionally the right role).
   * Returns the session or redirects and returns null.
   */
  function requireRole(roles) {
    var session = api.getSession();
    if (!session) { goSignIn(); return null; }

    if (roles && roles.length && roles.indexOf(session.user.role) === -1) {
      if (panel.role === 'finder' && session.user.role === 'item_owner') {
        location.href = 'http://localhost:5502/index.html';
      } else if (panel.role === 'item_owner' && session.user.role === 'finder') {
        location.href = 'http://localhost:5501/index.html';
      } else {
        location.href = 'index.html';
      }
      return null;
    }

    return session;
  }

  function isLoggedIn() { return !!api.getSession(); }

  async function logout() {
    await api.clearSession();
    location.href = 'index.html';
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
