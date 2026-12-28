/* LostLink panel - shared header, footer, toast and small UI helpers. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var auth = global.LLAuth;
  var panel = global.LL_PANEL || {};

  // Point cross-panel links at deployed Vercel origins (leave localhost dev intact).
  (function fixCrossPanelLinks() {
    var panels = global.LL_PANELS;
    if (!panels) return;
    var map = {
      'http://localhost:5500': panels.admin,
      'http://localhost:5501': panels.finder,
      'http://localhost:5502': panels.item_owner
    };
    document.querySelectorAll('a[href^="http://localhost:550"]').forEach(function (a) {
      for (var from in map) {
        if (a.getAttribute('href').indexOf(from) === 0 && map[from]) {
          a.setAttribute('href', a.getAttribute('href').replace(from, map[from]));
          break;
        }
      }
    });
  })();

  var THEME_KEY = 'lostlink_theme';

  function getSavedTheme() {
    try {
      var t = localStorage.getItem(THEME_KEY);
      if (t === 'dark' || t === 'light') return t;
    } catch (_) {}
    if (document.body && document.body.classList.contains('catalog-page')) return 'dark';
    return (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }

  function themeIconSvg(theme) {
    if (theme === 'dark') {
      return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="4"/>' +
        '<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>' +
      '</svg>';
    }
    return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>' +
    '</svg>';
  }

  function applyTheme(theme) {
    var next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
    var btn = document.getElementById('themeToggleBtn');
    if (btn) {
      btn.innerHTML = themeIconSvg(next);
      var label = next === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
  }

  applyTheme(getSavedTheme());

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

  function setupLocationSharing(session) {
    if (!session || session.user.role !== panel.role) return;
    var button = document.getElementById('locationShareToggle');
    var status = document.getElementById('locationShareStatus');
    if (!button || !status) return;

    function render(state, message) {
      var sharing = api.isLocationSharing();
      button.textContent = sharing ? 'Stop sharing' : 'Share location';
      button.disabled = state === 'stopping';
      button.setAttribute('aria-pressed', sharing ? 'true' : 'false');
      if (state === 'starting') {
        status.textContent = 'Waiting for GPS permission…';
      } else if (state === 'stopping') {
        status.textContent = 'Turning sharing off…';
      } else if (state === 'error') {
        status.textContent = message || 'Location sharing could not start.';
      } else if (sharing) {
        status.textContent = 'Live location is visible to admins only.';
      } else {
        status.textContent = 'Admin-only sharing starts at sign-in; turn off anytime.';
      }
    }

    button.addEventListener('click', async function () {
      try {
        if (api.isLocationSharing()) {
          await api.stopLocationSharing();
          toast('Location sharing turned off.');
        } else if (await api.startLocationSharing()) {
          toast('Location sharing is on. Only admins can see it.');
        }
      } catch (error) {
        toast(error.message, true);
      } finally {
        render();
      }
    });

    global.addEventListener('ll:location-sharing', function (event) {
      var detail = event.detail || {};
      render(detail.state, detail.message);
    });

    render();
    if (api.shouldAutoStartLocationSharing()) {
      api.startLocationSharing().catch(function (error) {
        render('error', error.message);
        toast(error.message, true);
      });
    }
  }

  function actionsHtml(session) {
    var themeBtn = '<button type="button" class="theme-toggle" id="themeToggleBtn" aria-label="Toggle theme" title="Toggle theme">' + themeIconSvg(getSavedTheme()) + '</button>';
    if (!session) {
      return themeBtn + '<a class="btn btn-outline btn-sm" href="signin.html">Sign In</a>' +
        '<a class="btn btn-primary btn-sm" href="signup.html">Sign Up</a>';
    }

    var user = session.user;
    return themeBtn + '<div class="location-share-control">' +
      '<button type="button" class="btn btn-outline btn-sm" id="locationShareToggle" aria-pressed="false">Share location</button>' +
      '<span id="locationShareStatus" aria-live="polite">Admin-only sharing starts at sign-in; turn off anytime.</span>' +
      '</div><a class="nav-icon" href="notifications.html" title="Notifications" aria-label="Notifications">' +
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

      var themeBtnEl = document.getElementById('themeToggleBtn');
      if (themeBtnEl) {
        applyTheme(getSavedTheme());
        themeBtnEl.addEventListener('click', function () {
          var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
          applyTheme(cur === 'dark' ? 'light' : 'dark');
        });
      }

      var logoutBtn = document.getElementById('logoutBtn');
      if (logoutBtn) logoutBtn.addEventListener('click', auth.logout);
      setupLocationSharing(session);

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
          '<span style="display:inline-flex;align-items:center;gap:6px;"><img src="favicon.svg" alt="LostLink" width="18" height="18" style="border-radius:4px;"><strong>LostLink</strong> &mdash; helping lost things find their way home.</span>' +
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

  function launcherBubbleSvg() {
    return '<svg width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden="true">' +
      '<path d="M16 4C9.37 4 4 8.7 4 14.5c0 2.66 1.14 5.08 3.02 6.92L5.6 26.8a1 1 0 0 0 1.4 1.15l5.15-2.46c1.22.33 2.52.51 3.85.51 6.63 0 12-4.7 12-10.5S22.63 4 16 4Z" fill="#fff"/>' +
      '<circle cx="11.2" cy="14.5" r="1.75" fill="#1d4ed8"/>' +
      '<circle cx="16" cy="14.5" r="1.75" fill="#1d4ed8"/>' +
      '<circle cx="20.8" cy="14.5" r="1.75" fill="#1d4ed8"/>' +
    '</svg>';
  }

  function sendPlaneSvg() {
    return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<path d="M21.4 3.2 2.9 10.6c-.9.36-.84 1.66.1 1.94l7.5 2.24 2.24 7.5c.28.94 1.58 1 1.94.1L22.1 3.9a.7.7 0 0 0-.7-.7Z" fill="#fff"/>' +
      '<path d="M10.5 14.8 21.2 4.1" stroke="#bfdbfe" stroke-width="1.6" stroke-linecap="round"/>' +
    '</svg>';
  }

  function miniRobotSvg() {
    return '<svg width="26" height="26" viewBox="0 0 40 40" fill="none" aria-hidden="true">' +
      '<defs><radialGradient id="llMiniShell" cx="35%" cy="25%" r="75%"><stop offset="0%" stop-color="#fff"/><stop offset="70%" stop-color="#e2e8f0"/><stop offset="100%" stop-color="#94a3b8"/></radialGradient></defs>' +
      '<rect x="4" y="13" width="5" height="12" rx="2.5" fill="#2563eb"/>' +
      '<rect x="31" y="13" width="5" height="12" rx="2.5" fill="#2563eb"/>' +
      '<path d="M10 15c0-6 4.5-9 10-9s10 3 10 9" stroke="#1d4ed8" stroke-width="2.5" stroke-linecap="round"/>' +
      '<rect x="7.5" y="9" width="25" height="21" rx="10" fill="url(#llMiniShell)"/>' +
      '<rect x="11" y="13.5" width="18" height="11" rx="5.5" fill="#0f172a"/>' +
      '<path d="M14.5 19.5c1-1.6 2.8-1.6 3.8 0" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M21.7 19.5c1-1.6 2.8-1.6 3.8 0" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/>' +
    '</svg>';
  }

  function peekingRobotSvg() {
    return '<svg viewBox="0 0 140 112" width="96" height="76" fill="none" aria-hidden="true">' +
      '<defs>' +
        '<radialGradient id="llPkShell" cx="32%" cy="24%" r="76%">' +
          '<stop offset="0%" stop-color="#ffffff"/>' +
          '<stop offset="58%" stop-color="#e8eefb"/>' +
          '<stop offset="100%" stop-color="#94a3b8"/>' +
        '</radialGradient>' +
        '<linearGradient id="llPkBlue" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0%" stop-color="#3b82f6"/>' +
          '<stop offset="100%" stop-color="#1e3a8a"/>' +
        '</linearGradient>' +
        '<linearGradient id="llPkVisor" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0%" stop-color="#020617"/>' +
          '<stop offset="100%" stop-color="#1e293b"/>' +
        '</linearGradient>' +
      '</defs>' +
      /* Excited blue accent lines */
      '<path d="M108 18l10-8M114 28l11-2" stroke="#2563eb" stroke-width="3.2" stroke-linecap="round"/>' +
      /* Headphone band */
      '<path d="M28 46c0-22 16-36 38-36s38 14 38 36" stroke="url(#llPkBlue)" stroke-width="6.5" stroke-linecap="round"/>' +
      /* Left & Right 3D Headphones */
      '<rect x="20" y="34" width="12" height="24" rx="6" fill="url(#llPkBlue)"/>' +
      '<rect x="22" y="39" width="4" height="14" rx="2" fill="#38bdf8"/>' +
      '<rect x="100" y="34" width="12" height="24" rx="6" fill="url(#llPkBlue)"/>' +
      '<rect x="106" y="39" width="4" height="14" rx="2" fill="#38bdf8"/>' +
      /* Robot 3D Head */
      '<rect x="29" y="16" width="74" height="53" rx="25" fill="url(#llPkShell)"/>' +
      '<path d="M40 23c10-4 28-4 40-1" stroke="#fff" stroke-opacity="0.85" stroke-width="3" stroke-linecap="round"/>' +
      /* Glossy Visor & Happy Eyes */
      '<rect x="38" y="27" width="56" height="32" rx="15" fill="url(#llPkVisor)"/>' +
      '<path d="M50 44c2.4-4.5 7.6-4.5 10 0" stroke="#38bdf8" stroke-width="3.6" stroke-linecap="round"/>' +
      '<path d="M72 44c2.4-4.5 7.6-4.5 10 0" stroke="#38bdf8" stroke-width="3.6" stroke-linecap="round"/>' +
      /* Torso & Chest Chat Badge */
      '<path d="M42 69h48l6 24H36l6-24Z" fill="url(#llPkShell)"/>' +
      '<circle cx="66" cy="81" r="10" fill="url(#llPkBlue)"/>' +
      '<circle cx="62.5" cy="81" r="1.4" fill="#fff"/>' +
      '<circle cx="66" cy="81" r="1.4" fill="#fff"/>' +
      '<circle cx="69.5" cy="81" r="1.4" fill="#fff"/>' +
      /* Left Hand pointing down */
      '<path d="M39 74c-10 3-15 11-12 17 2.5 5 11 4 19 1" stroke="url(#llPkShell)" stroke-width="11" stroke-linecap="round"/>' +
      '<circle cx="48" cy="92" r="6" fill="#fff" stroke="#cbd5e1" stroke-width="1.5"/>' +
      /* Right Hand gripping header edge */
      '<path d="M90 73c10 1 18 6 19 12" stroke="url(#llPkShell)" stroke-width="10" stroke-linecap="round"/>' +
      '<rect x="97" y="81" width="16" height="10" rx="5" fill="#fff" stroke="#cbd5e1" stroke-width="1.5"/>' +
    '</svg>';
  }

  function formatBotText(text) {
    var safe = api.escapeHtml(text || '');
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/(?:^|\n)[-*]\s+(.+)/g, function (_, item) {
      return '<li>' + item + '</li>';
    });
    safe = safe.replace(/(<li>.*<\/li>)/gs, '<ul>$1</ul>');
    return safe.replace(/\n/g, '<br>');
  }

  function initChatbot() {
    if (document.getElementById('llBotRoot')) return;
    if (!document.getElementById('llBotProdStyle')) {
      var st = document.createElement('style');
      st.id = 'llBotProdStyle';
      st.textContent =
        '.ll-bot-root{position:fixed;right:24px;bottom:24px;z-index:95;perspective:1200px}' +
        '.ll-bot-pill{position:absolute;right:68px;bottom:15px;background:linear-gradient(135deg,#2563eb 0%,#1d4ed8 100%);color:#fff;font-size:.75rem;font-weight:700;white-space:nowrap;padding:.4rem .78rem;border-radius:999px;box-shadow:0 10px 22px rgba(37,99,235,.35),inset 0 1px 1px rgba(255,255,255,.4);pointer-events:none;animation:llBotPillBob 3.2s ease-in-out infinite;transition:opacity .2s ease,transform .2s ease}' +
        '.ll-bot-pill::after{content:"";position:absolute;right:-5px;top:50%;width:10px;height:10px;background:#1d4ed8;transform:translateY(-50%) rotate(45deg);border-radius:2px}' +
        '.ll-bot-root.is-open .ll-bot-pill{opacity:0;transform:translateX(10px) scale(.9)}' +
        '.ll-bot-fab{position:relative;width:56px;height:56px;border-radius:50%;border:2px solid rgba(255,255,255,.72);background:radial-gradient(circle at 30% 24%,#60a5fa 0%,#2563eb 55%,#1e3a8a 100%);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 6px rgba(59,130,246,.16),0 14px 30px rgba(30,58,138,.42),inset 0 3px 6px rgba(255,255,255,.55);transition:transform .28s cubic-bezier(.22,1,.36,1),box-shadow .28s ease}' +
        '.ll-bot-fab:hover{transform:translateY(-4px) scale(1.06);box-shadow:0 0 0 9px rgba(59,130,246,.22),0 18px 36px rgba(37,99,235,.5),inset 0 3px 8px rgba(255,255,255,.7)}' +
        '.ll-bot-fab-ring{position:absolute;inset:-8px;border-radius:50%;border:2px solid rgba(96,165,250,.45);pointer-events:none;animation:llBotPulse 2.6s ease-out infinite}' +
        '.ll-bot-stage{position:fixed;right:20px;bottom:90px;width:330px;max-width:calc(100vw - 24px);transform-origin:bottom right;transform:rotateX(8deg) translateY(20px) scale(.92);opacity:0;pointer-events:none;transition:transform .3s cubic-bezier(.22,1,.36,1),opacity .22s ease}' +
        '.ll-bot-stage.is-open{opacity:1;pointer-events:auto;transform:rotateX(0deg) translateY(0) scale(1)}' +
        '.ll-bot-mascot{position:absolute;top:-62px;left:14px;width:96px;height:76px;z-index:3;pointer-events:none;filter:drop-shadow(0 12px 18px rgba(15,23,42,.24));animation:llBotMascotBob 3.6s ease-in-out infinite}' +
        '.ll-bot-panel{position:relative;right:auto;bottom:auto;width:100%;height:390px;max-height:calc(100vh - 170px);background:linear-gradient(180deg,#f8faff 0%,#ffffff 100%);border:1.5px solid rgba(255,255,255,.95);border-radius:20px;display:flex;flex-direction:column;overflow:hidden;opacity:1;pointer-events:inherit;transform:none;box-shadow:0 26px 60px rgba(15,23,42,.22),0 8px 20px rgba(37,99,235,.12),inset 0 1px 0 #fff}' +
        '.ll-bot-head{display:flex;align-items:center;justify-content:flex-end;gap:.65rem;padding:.65rem .9rem;min-height:46px;background:linear-gradient(135deg,#1e40af 0%,#2563eb 55%,#1d4ed8 100%);color:#fff;box-shadow:0 4px 14px rgba(30,64,175,.28),inset 0 1px 0 rgba(255,255,255,.25)}' +
        '.ll-bot-status{display:inline-flex;align-items:center;gap:.42rem;font-size:.84rem;font-weight:700;margin-right:.35rem}' +
        '.ll-bot-dot{width:9px;height:9px;border-radius:50%;background:#4ade80;box-shadow:0 0 10px #4ade80}' +
        '.ll-bot-head-actions{display:flex;align-items:center;gap:.3rem}' +
        '.ll-bot-icon-btn{width:28px;height:28px;border-radius:8px;border:none;background:rgba(255,255,255,.14);color:#fff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font-size:1rem;line-height:1}' +
        '.ll-bot-icon-btn:hover{background:rgba(255,255,255,.26)}' +
        '.ll-bot-messages{flex:1;overflow-y:auto;padding:.9rem .85rem .7rem;display:flex;flex-direction:column;gap:.65rem;background:radial-gradient(circle at 85% 10%,rgba(219,234,254,.6),transparent 50%),linear-gradient(180deg,#f1f5ff 0%,#f8fafc 45%,#fff 100%)}' +
        '.ll-bot-row{display:flex;align-items:flex-end;gap:.55rem}.ll-bot-row.user{justify-content:flex-end}' +
        '.ll-bot-mini-avatar{width:28px;height:28px;border-radius:50%;background:linear-gradient(145deg,#e0ecff,#bfdbfe);border:2px solid #fff;box-shadow:0 4px 10px rgba(37,99,235,.18);display:flex;align-items:center;justify-content:center;flex-shrink:0;overflow:hidden}' +
        '.ll-bot-msg{max-width:82%;padding:.58rem .82rem;border-radius:16px;font-size:.82rem;line-height:1.48;word-break:break-word}' +
        '.ll-bot-msg.user{background:linear-gradient(135deg,#3b82f6,#1d4ed8);color:#fff;border-bottom-right-radius:5px;box-shadow:0 8px 18px rgba(37,99,235,.26)}' +
        '.ll-bot-msg.assistant{background:#eef2ff;color:#0f172a;border:1px solid rgba(199,210,254,.75);border-bottom-left-radius:5px;box-shadow:0 4px 12px rgba(15,23,42,.05)}' +
        '.ll-bot-chips{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.15rem}' +
        '.ll-bot-chip{display:inline-flex;align-items:center;gap:.38rem;border:1px solid #dbeafe;background:#fff;color:#1e293b;font:inherit;font-size:.76rem;font-weight:600;padding:.42rem .78rem;border-radius:999px;cursor:pointer;box-shadow:0 3px 10px rgba(15,23,42,.06)}' +
        '.ll-bot-chip:hover{background:#eff6ff;border-color:#93c5fd;transform:translateY(-1px)}' +
        '.ll-bot-chip-ico{width:16px;height:16px;border-radius:50%;background:#2563eb;color:#fff;font-size:.62rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}' +
        '.ll-bot-form-wrap{padding:.65rem .85rem .85rem;background:transparent}' +
        '.ll-bot-form{display:flex;align-items:center;gap:.45rem;padding:.35rem .4rem .35rem .95rem;background:#fff;border:1px solid #e2e8f0;border-radius:999px;box-shadow:0 8px 24px rgba(15,23,42,.08)}' +
        '.ll-bot-input{flex:1;min-height:24px;max-height:76px;resize:none;border:none;background:transparent;font:inherit;font-size:.86rem;line-height:1.35;color:#000;padding:.25rem 0}' +
        '.ll-bot-input:focus{outline:none}' +
        '.ll-bot-send{width:34px;height:34px;border:none;border-radius:50%;background:radial-gradient(circle at 30% 25%,#60a5fa 0%,#2563eb 65%,#1d4ed8 100%);color:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;box-shadow:0 6px 14px rgba(37,99,235,.34)}' +
        '[data-theme="dark"] .ll-bot-panel{background:linear-gradient(180deg,#111827 0%,#0b1120 100%);border-color:#1e293b}' +
        '[data-theme="dark"] .ll-bot-messages{background:radial-gradient(circle at 85% 10%,rgba(37,99,235,.15),transparent 50%),#0b1120}' +
        '[data-theme="dark"] .ll-bot-msg.assistant{background:#1e293b;color:#f1f5f9;border-color:#334155}' +
        '[data-theme="dark"] .ll-bot-chip{background:#1e293b;color:#e2e8f0;border-color:#334155}' +
        '[data-theme="dark"] .ll-bot-chip:hover{background:#172554;border-color:#3b82f6}' +
        '[data-theme="dark"] .ll-bot-form{background:#111827;border-color:#334155}' +
        '[data-theme="dark"] .ll-bot-input{color:#f1f5f9;background:#0f172a}' +
        '[data-theme="dark"] .ll-bot-input::placeholder{color:#94a3b8;opacity:1}';
      document.head.appendChild(st);
    }
    var role = panel.role === 'item_owner' ? 'item_owner' : 'finder';
    var session = api.getSession && api.getSession();
    var accountKey = session && session.user ? String(session.user.id) : 'guest';
    var storageKey = 'lostlink_bot_' + role + '_' + accountKey;
    var sessionStorageKey = 'lostlink_bot_sid_' + role + '_' + accountKey;
    var activeSessionId = sessionStorage.getItem(sessionStorageKey) || null;
    var quickPrompts = role === 'finder'
      ? [
          { ico: 'i', label: 'How it Works', q: 'How does LostLink work for a Finder?' },
          { ico: '+', label: 'Post Found', q: 'How do I post a found item?' },
          { ico: '?', label: 'Claims', q: 'How do ownership claims work?' },
          { ico: '!', label: 'Safety', q: 'Is my location kept private until approved?' }
        ]
      : [
          { ico: 'i', label: 'How it Works', q: 'How does LostLink work for an Item Owner?' },
          { ico: '+', label: 'Report Lost', q: 'How do I report a lost item?' },
          { ico: '?', label: 'Claim Item', q: 'How do I claim a found item?' },
          { ico: '!', label: 'Chat', q: 'How do I chat with a finder?' }
        ];

    var history = [];
    try {
      var saved = sessionStorage.getItem(storageKey);
      if (saved) history = JSON.parse(saved) || [];
    } catch (_) { history = []; }

    var root = document.createElement('div');
    root.id = 'llBotRoot';
    root.className = 'll-bot-root';
    root.innerHTML =
      '<div class="ll-bot-stage" id="llBotStage">' +
        '<div class="ll-bot-mascot">' + peekingRobotSvg() + '</div>' +
        '<div class="ll-bot-panel" id="llBotPanel" role="dialog" aria-label="LostLink AI Assistant">' +
          '<div class="ll-bot-head">' +
            '<span class="ll-bot-status"><span class="ll-bot-dot"></span><span>Online</span></span>' +
            '<div class="ll-bot-head-actions">' +
              '<button type="button" class="ll-bot-icon-btn" id="llBotClear" title="Clear chat" aria-label="Clear chat">&#8635;</button>' +
              '<button type="button" class="ll-bot-icon-btn" id="llBotMin" title="Minimize" aria-label="Minimize">&minus;</button>' +
              '<button type="button" class="ll-bot-icon-btn" id="llBotClose" title="Close" aria-label="Close">&times;</button>' +
            '</div>' +
          '</div>' +
          '<div class="ll-bot-messages" id="llBotMessages"></div>' +
          '<div class="ll-bot-form-wrap">' +
            '<form class="ll-bot-form" id="llBotForm">' +
              '<textarea class="ll-bot-input" id="llBotInput" rows="1" placeholder="Type your message..."></textarea>' +
              '<button type="submit" class="ll-bot-send" id="llBotSend" aria-label="Send message">' + sendPlaneSvg() + '</button>' +
            '</form>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ll-bot-pill">Chat with us!</div>' +
      '<button type="button" class="ll-bot-fab" id="llBotFab" aria-label="Open LostLink AI Assistant" aria-expanded="false">' +
        '<span class="ll-bot-fab-ring"></span>' +
        launcherBubbleSvg() +
      '</button>';
    document.body.appendChild(root);

    var fab = document.getElementById('llBotFab');
    var stageEl = document.getElementById('llBotStage');
    var minBtn = document.getElementById('llBotMin');
    var closeBtn = document.getElementById('llBotClose');
    var clearBtn = document.getElementById('llBotClear');
    var messagesEl = document.getElementById('llBotMessages');
    var formEl = document.getElementById('llBotForm');
    var inputEl = document.getElementById('llBotInput');
    var sendBtn = document.getElementById('llBotSend');
    var busy = false;
    var activeAbort = null;
    var scrollRaf = 0;

    function saveHistory() {
      try { sessionStorage.setItem(storageKey, JSON.stringify(history.slice(-20))); } catch (_) {}
    }

    function scrollBottom() {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(function () {
        scrollRaf = 0;
        messagesEl.scrollTop = messagesEl.scrollHeight;
      });
    }

    function addBotRow(htmlContent) {
      var row = document.createElement('div');
      row.className = 'll-bot-row assistant';
      var av = document.createElement('div');
      av.className = 'll-bot-mini-avatar';
      av.innerHTML = miniRobotSvg();
      var bubble = document.createElement('div');
      bubble.className = 'll-bot-msg assistant';
      bubble.innerHTML = htmlContent;
      row.appendChild(av);
      row.appendChild(bubble);
      messagesEl.appendChild(row);
      return bubble;
    }

    function renderMessages() {
      messagesEl.innerHTML = '';
      if (!history.length) {
        addBotRow('<strong>Hello! &#128075;</strong><br>How can I help you today?');

        var chips = document.createElement('div');
        chips.className = 'll-bot-chips';
        quickPrompts.forEach(function (item) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'll-bot-chip';
          btn.innerHTML = '<span class="ll-bot-chip-ico">' + api.escapeHtml(item.ico) + '</span><span>' + api.escapeHtml(item.label) + '</span>';
          btn.addEventListener('click', function () { sendMessage(item.q); });
          chips.appendChild(btn);
        });
        messagesEl.appendChild(chips);
      } else {
        history.forEach(function (m) {
          if (m.role === 'user') {
            var row = document.createElement('div');
            row.className = 'll-bot-row user';
            var bubble = document.createElement('div');
            bubble.className = 'll-bot-msg user';
            bubble.textContent = m.content;
            row.appendChild(bubble);
            messagesEl.appendChild(row);
          } else {
            addBotRow(formatBotText(m.content));
          }
        });
      }
      scrollBottom();
    }

    function setOpen(open) {
      stageEl.classList.toggle('is-open', open);
      root.classList.toggle('is-open', open);
      fab.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) setTimeout(function () { inputEl.focus(); scrollBottom(); }, 90);
    }

    async function sendMessage(text) {
      var clean = String(text || '').trim();
      if (!clean || busy) return;
      busy = true;
      sendBtn.disabled = true;
      inputEl.value = '';
      inputEl.style.height = 'auto';

      history.push({ role: 'user', content: clean });
      saveHistory();
      renderMessages();

      var botEl = addBotRow('<div class="ll-bot-typing"><span></span><span></span><span></span></div>');
      scrollBottom();

      var fullReply = '';
      try {
        var headers = { 'Content-Type': 'application/json' };
        var tok = api.getToken && api.getToken();
        if (tok) headers['Authorization'] = 'Bearer ' + tok;
        activeAbort = new AbortController();
        var resp = await fetch(api.API_BASE + '/ai/chat', {
          method: 'POST',
          signal: activeAbort.signal,
          headers: headers,
          body: JSON.stringify({ role: role, session_id: activeSessionId, messages: history.slice(-14) })
        });

        if (!resp.ok || !resp.body) {
          var errData = await resp.json().catch(function () { return {}; });
          throw new Error(errData.message || 'Could not reach LostLink AI');
        }

        var reader = resp.body.getReader();
        var decoder = new TextDecoder('utf-8');
        var buf = '';

        while (true) {
          var step = await reader.read();
          if (step.done) break;
          buf += decoder.decode(step.value, { stream: true });
          var lines = buf.split('\n');
          buf = lines.pop() || '';
          for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line || line.indexOf('data:') !== 0) continue;
            var payload = line.slice(5).trim();
            if (payload === '[DONE]') break;
            try {
              var parsed = JSON.parse(payload);
              if (parsed.error) throw new Error(parsed.error);
              if (parsed.session_id) {
                activeSessionId = String(parsed.session_id);
                try { sessionStorage.setItem(sessionStorageKey, activeSessionId); } catch (_) {}
              }
              if (parsed.delta) {
                fullReply += parsed.delta;
                botEl.innerHTML = formatBotText(fullReply);
                scrollBottom();
              }
            } catch (e) {
              if (e && e.message && payload.indexOf('"error"') !== -1) throw e;
            }
          }
        }

        if (!fullReply) fullReply = 'Sorry, I did not receive a response. Please try again.';
        botEl.innerHTML = formatBotText(fullReply);
        history.push({ role: 'assistant', content: fullReply });
        saveHistory();
      } catch (err) {
        if (!err || err.name !== 'AbortError') {
          var msg = (err && err.message) ? err.message : 'Unable to connect to AI assistant.';
          botEl.innerHTML = '<span style="color:#dc2626">' + api.escapeHtml(msg) + '</span>';
        }
      } finally {
        activeAbort = null;
        busy = false;
        sendBtn.disabled = false;
        scrollBottom();
      }
    }

    fab.addEventListener('click', function () {
      setOpen(!stageEl.classList.contains('is-open'));
    });
    minBtn.addEventListener('click', function () { setOpen(false); });
    closeBtn.addEventListener('click', function () { setOpen(false); });
    clearBtn.addEventListener('click', function () {
      if (activeAbort) activeAbort.abort();
      if (activeSessionId) {
        var headers = { 'Content-Type': 'application/json' };
        var tok = api.getToken && api.getToken();
        if (tok) headers.Authorization = 'Bearer ' + tok;
        fetch(api.API_BASE + '/ai/session/end', {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({ session_id: activeSessionId })
        }).catch(function () {});
        activeSessionId = null;
        try { sessionStorage.removeItem(sessionStorageKey); } catch (_) {}
      }
      history = [];
      saveHistory();
      renderMessages();
    });
    formEl.addEventListener('submit', function (e) {
      e.preventDefault();
      sendMessage(inputEl.value);
    });
    inputEl.addEventListener('input', function () {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 76) + 'px';
    });
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage(inputEl.value);
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && stageEl.classList.contains('is-open')) {
        setOpen(false);
        fab.focus();
      }
    });

    renderMessages();
  }

  function initFlowerSnow() {
    var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    if (page !== 'index.html' && page !== '') return;
    if (global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (document.getElementById('llFlowerSnow')) return;

    var canvas = document.createElement('canvas');
    canvas.id = 'llFlowerSnow';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;';
    document.body.appendChild(canvas);

    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var w = 0, h = 0, dpr = 1;
    function resize() {
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      w = global.innerWidth;
      h = global.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    global.addEventListener('resize', resize);

    var count = w < 640 ? 22 : 38;
    var petals = [];
    for (var i = 0; i < count; i++) {
      petals.push(makePetal(true));
    }

    function makePetal(randomY) {
      return {
        x: Math.random() * w,
        y: randomY ? Math.random() * h : -20 - Math.random() * 40,
        r: 4.5 + Math.random() * 5.5,
        vy: 0.55 + Math.random() * 0.95,
        vx: (Math.random() - 0.5) * 0.4,
        swayPhase: Math.random() * Math.PI * 2,
        swaySpeed: 0.01 + Math.random() * 0.015,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.025,
        type: Math.random() > 0.35 ? 5 : 6,
        alpha: 0.45 + Math.random() * 0.4,
        tint: Math.floor(Math.random() * 3)
      };
    }

    function drawFlower(p, isDark) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.alpha;

      var lightColors = ['#93c5fd', '#bfdbfe', '#f9a8d4'];
      var darkColors = ['#e0f2fe', '#93c5fd', '#fbcfe8'];
      var fill = (isDark ? darkColors : lightColors)[p.tint];
      ctx.fillStyle = fill;

      var n = p.type;
      for (var k = 0; k < n; k++) {
        ctx.save();
        ctx.rotate((k * Math.PI * 2) / n);
        ctx.beginPath();
        ctx.ellipse(0, -p.r * 0.58, p.r * 0.36, p.r * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(0, 0, p.r * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#ffffff' : '#eff6ff';
      ctx.fill();
      ctx.restore();
    }

    function tick() {
      if (!document.hidden) {
        ctx.clearRect(0, 0, w, h);
        var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        for (var i = 0; i < petals.length; i++) {
          var p = petals[i];
          p.swayPhase += p.swaySpeed;
          p.x += p.vx + Math.sin(p.swayPhase) * 0.45;
          p.y += p.vy;
          p.rot += p.rotSpeed;

          if (p.y > h + 24 || p.x < -30 || p.x > w + 30) {
            petals[i] = makePetal(false);
          } else {
            drawFlower(p, isDark);
          }
        }
      }
      requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
  }

  api.onDataChanged(function () { refreshBadges(api.getSession()); });
  renderChrome();
  initChatbot();
  initFlowerSnow();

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
