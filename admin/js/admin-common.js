/* Shared helpers for admin pages (api.js must be loaded first) */

/* Mobile hamburger: off-canvas sidebar (only on pages with sidebar + topbar) */
(function initAdminNav() {
  const layout = document.querySelector('.layout');
  const sidebar = document.querySelector('.sidebar');
  const topbar = document.querySelector('.topbar');
  if (!layout || !sidebar || !topbar) return;

  sidebar.id = 'adminSidebar';
  const btn = document.createElement('button');
  btn.className = 'nav-toggle';
  btn.type = 'button';
  btn.id = 'adminNavToggle';
  btn.setAttribute('aria-label', 'Open menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'adminSidebar');
  btn.innerHTML = '<span></span><span></span><span></span>';
  topbar.prepend(btn);

  const backdrop = document.createElement('div');
  backdrop.className = 'sidebar-backdrop';
  backdrop.hidden = true;
  document.body.appendChild(backdrop);

  const isOpen = () => layout.classList.contains('nav-open');
  function setOpen(open) {
    if (open === isOpen()) return;
    layout.classList.toggle('nav-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    backdrop.hidden = !open;
    document.body.classList.toggle('sidebar-locked', open);
    if (open) {
      const first = sidebar.querySelector('a, button');
      if (first) first.focus();
    } else {
      btn.focus();
    }
  }

  btn.addEventListener('click', () => setOpen(!isOpen()));
  backdrop.addEventListener('click', () => setOpen(false));
  sidebar.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('a, button') && window.innerWidth <= 900) setOpen(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  window.addEventListener('resize', () => { if (window.innerWidth > 900) setOpen(false); });
})();

function requireAdminAuth() {
  const user = getAdminUser();
  if (!user || user.role !== 'admin' || !getAdminToken()) {
    setApiStatus('Login required', true);
    window.location.href = './index.html';
    return null;
  }
  const nameEl = document.getElementById('adminName');
  if (nameEl) nameEl.textContent = user.full_name || 'Admin';
  renderTopbarAvatar(user);
  syncAdminProfile();
  return user;
}

let _profileSynced = false;
function syncAdminProfile() {
  if (_profileSynced || typeof apiRequest !== 'function') return;
  _profileSynced = true;
  apiRequest('/users/profile').then((res) => {
    const profile = res && res.data;
    if (!profile) return;
    const current = getAdminUser() || {};
    const merged = { ...current, ...profile };
    saveAdminAuth(getAdminToken(), merged);
    const nameEl = document.getElementById('adminName');
    if (nameEl) nameEl.textContent = merged.full_name || 'Admin';
    renderTopbarAvatar(merged);
  }).catch(() => {});
}

function renderTopbarAvatar(user) {
  const topbarRight = document.querySelector('.topbar-right');
  if (!topbarRight) return;
  let avatarEl = document.getElementById('topbarAvatar');
  if (!avatarEl) {
    avatarEl = document.createElement('a');
    avatarEl.id = 'topbarAvatar';
    avatarEl.href = './settings.html';
    avatarEl.title = 'Profile Settings';
    avatarEl.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:50%;overflow:hidden;border:2px solid #cbd5e1;background:#e2e8f0;color:#1e293b;font-weight:700;font-size:0.85rem;text-decoration:none;flex-shrink:0;';
    topbarRight.appendChild(avatarEl);
  }
  if (user && user.avatar_url) {
    const src = user.avatar_url.startsWith('/uploads') ? `http://localhost:5000${user.avatar_url}` : user.avatar_url;
    avatarEl.innerHTML = `<img src="${esc(src)}" alt="Profile" style="width:100%;height:100%;object-fit:cover;display:block;" />`;
  } else {
    const initials = (user && user.full_name ? user.full_name : 'A').trim().charAt(0).toUpperCase();
    avatarEl.textContent = initials;
  }
}
function esc(v) { return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function fmtDate(v) { return v ? new Date(v).toLocaleString() : '-'; }
function fmtDateOnly(v) { return v ? new Date(v).toLocaleDateString() : '-'; }
function pill(status) {
  const s = String(status || '').toLowerCase();
  const cls = ['pending','disputed','rejected','open','cancelled','expired','withdrawn'].includes(s) ? 'pill-warn'
    : ['verified','approved','active','resolved','closed'].includes(s) ? 'pill-ok' : '';
  return `<span class="pill ${cls}">${esc(s || '-')}</span>`;
}
function detailText(v) { if (!v) return '-'; const t = String(v); return t.length > 70 ? esc(t.slice(0,70)) + '…' : esc(t); }
function userCell(name, email, role) {
  const r = role ? `<span class="muted small">${esc(role)}</span>` : '';
  return `<div class="cell-main">${esc(name || '-')}</div><div class="muted small">${esc(email || '-')}</div>${r}`;
}
function setApiStatus(text, isError) {
  const el = document.getElementById('apiStatus');
  if (!el) return;
  el.textContent = text;
  el.className = 'status-pill' + (isError ? ' status-error' : '');
}

window.addEventListener('unhandledrejection', (e) => {
  const msg = (e && e.reason && e.reason.message) ? e.reason.message : 'Unexpected error';
  if (msg === 'Redirecting to login') return;
  try { setApiStatus('API Error', true); showToast(msg, true); } catch (_) {}
});
window.addEventListener('error', (e) => {
  const msg = (e && e.message) ? e.message : 'Script error';
  const fromOurScript = e && e.filename && (e.filename.includes('/js/') || e.filename.includes('\\js\\'));
  if (fromOurScript) {
    try { setApiStatus('API Error', true); showToast(msg, true); } catch (_) {}
  }
  console.error('Admin panel error:', e.error || e.message, e.filename || '');
});

// logout click fallback
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('[data-logout], .logout-btn') : null;
  if (btn) { e.preventDefault(); adminLogout(); }
});
