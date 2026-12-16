/* LostLink panel — shared header, footer, toast and small UI helpers. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var auth = global.LLAuth;
  var panel = global.LL_PANEL || {};

  function initials(name) {
    return String(name || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(function (part) { return part.charAt(0).toUpperCase(); })
      .join('');
  }

  function avatarHtml(user) {
    if (user && user.avatar_url) {
      return '<span class="avatar"><img src="' + api.escapeHtml(api.mediaUrl(user.avatar_url)) +
        '" alt="' + api.escapeHtml(user.full_name) + '"></span>';
    }
    return '<span class="avatar">' + api.escapeHtml(initials(user && user.full_name)) + '</span>';
  }

  function navHtml(session) {
    var items = [];
    var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();

    function add(href, label, extra) {
      var active = href.toLowerCase() === page ? ' class="active"' : '';
      items.push('<a href="' + href + '"' + active + (extra || '') + '>' + api.escapeHtml(label) + '</a>');
    }

    if (session) add(panel.dashboardPage, 'Dashboard');
    add('index.html', panel.role === 'finder' ? 'Browse found items' : 'Browse found items');
    if (session && session.user.role === panel.role) {
      add(panel.myPage, panel.myLabel);
      add(panel.postPage, panel.postLabel);
      add(panel.claimsPage || 'claims.html', panel.claimsLabel || 'Claims');
      add('chat.html', 'Chats', ' id="navChatsLink"');
    }
    return items.join('');
  }

  function actionsHtml(session) {
    if (!session) {
      return '<a class="btn btn-outline btn-sm" href="signin.html">Sign In</a>' +
        '<a class="btn btn-primary btn-sm" href="signup.html">Sign Up</a>';
    }

    var user = session.user;
    return '<a class="nav-icon" href="notifications.html" title="Notifications" aria-label="Notifications">' +
      '<span aria-hidden="true">&#128276;</span><span class="nav-badge hidden" id="navNotifBadge"></span></a>' +
      '<a class="nav-user" href="profile.html">' + avatarHtml(user) +
      '<span class="nav-user-name">' + api.escapeHtml(user.full_name) + '</span></a>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="logoutBtn">Sign out</button>';
  }

  function renderChrome() {
    var session = api.getSession();
    var header = document.getElementById('site-header');
    if (header) {
      header.className = 'topbar';
      header.innerHTML =
        '<div class="container topbar-inner">' +
          '<div class="brand-row">' +
            '<a class="brand" href="index.html">Lost<span>Link</span>' +
              '<span class="brand-tag">' + api.escapeHtml(panel.panelLabel || '') + '</span></a>' +
            '<button class="nav-toggle" id="navToggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="navPanel">' +
              '<span></span><span></span><span></span>' +
            '</button>' +
          '</div>' +
          '<div class="nav-panel" id="navPanel">' +
            '<nav class="main-nav" id="mainNav" aria-label="Main navigation">' + navHtml(session) + '</nav>' +
            '<div class="nav-actions" id="navActions">' + actionsHtml(session) + '</div>' +
          '</div>' +
        '</div>';

      var logoutBtn = document.getElementById('logoutBtn');
      if (logoutBtn) logoutBtn.addEventListener('click', auth.logout);

      var navToggle = document.getElementById('navToggle');
      var navPanel = document.getElementById('navPanel');
      if (navToggle && navPanel) {
        var backdrop = document.getElementById('navBackdrop');
        if (!backdrop) {
          backdrop = document.createElement('div');
          backdrop.id = 'navBackdrop';
          backdrop.className = 'nav-backdrop';
          backdrop.hidden = true;
          document.body.appendChild(backdrop);
        }

        var lastFocused = null;
        function setNav(open) {
          header.classList.toggle('nav-open', open);
          navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
          navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
          backdrop.hidden = !open;
          document.body.classList.toggle('nav-locked', open);
          if (open) {
            lastFocused = document.activeElement;
            var firstLink = navPanel.querySelector('a, button');
            if (firstLink) firstLink.focus();
          } else if (lastFocused === navToggle || navPanel.contains(lastFocused)) {
            navToggle.focus();
            lastFocused = null;
          }
        }
        function closeNav() {
          if (header.classList.contains('nav-open')) setNav(false);
        }

        navToggle.addEventListener('click', function () {
          setNav(!header.classList.contains('nav-open'));
        });
        backdrop.addEventListener('click', closeNav);
        navPanel.addEventListener('click', function (e) {
          if (e.target && e.target.closest('a, button') && window.innerWidth <= 900) closeNav();
        });
        document.addEventListener('keydown', function (e) {
          if (e.key === 'Escape') closeNav();
        });
        window.addEventListener('resize', function () {
          if (window.innerWidth > 900) closeNav();
        });
      }
    }

    var footer = document.getElementById('site-footer');
    if (footer) {
      footer.className = 'footer';
      footer.innerHTML =
        '<div class="container">' +
          '<span><strong>LostLink</strong> — helping lost things find their way home.</span>' +
          '<span>Lost &amp; Found Platform &copy; ' + new Date().getFullYear() + '</span>' +
        '</div>';
    }

    var toastEl = document.getElementById('toast');
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'toast';
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }

    refreshBadges(session);
  }

  async function refreshBadges(session) {
    if (!session || !session.user || session.user.role !== panel.role) return;
    try {
      var res = await api.apiRequest('/notifications');
      var unread = (res.data || []).filter(function (n) { return !n.is_read; }).length;
      var badge = document.getElementById('navNotifBadge');
      if (badge) {
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.classList.toggle('hidden', unread === 0);
      }
    } catch (e) { /* ignore badge failures */ }
  }

  function toast(message, isError, duration) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('toast-error', !!isError);
    el.style.display = 'block';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.style.display = 'none'; }, duration || 3200);
  }

  function setBusy(button, busyText, idleText) {
    if (!button) return function () {};
    var original = idleText || button.textContent;
    button.disabled = true;
    button.textContent = busyText || 'Please wait...';
    return function () {
      button.disabled = false;
      button.textContent = original;
    };
  }

  function emptyState(title, message) {
    return '<div class="empty"><strong>' + api.escapeHtml(title) + '</strong>' +
      api.escapeHtml(message || '') + '</div>';
  }

  renderChrome();

  global.LLUI = {
    toast: toast,
    setBusy: setBusy,
    emptyState: emptyState,
    initials: initials,
    avatarHtml: avatarHtml,
    renderChrome: renderChrome,
    refreshBadges: refreshBadges
  };
})(window);
