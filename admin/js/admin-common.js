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

let _adminAuthRequired = false;

function hasValidAdminSession() {
  const user = getAdminUser();
  return !!(user && user.role === 'admin' && getAdminToken());
}

function redirectToAdminLogin() {
  try { document.documentElement.style.visibility = 'hidden'; } catch (_) {}
  window.location.replace('./index.html');
}

function clearAdminPasswordInputs() {
  document.querySelectorAll('input[type="password"]').forEach((input) => {
    input.value = '';
  });
}

window.addEventListener('pageshow', () => {
  if (_adminAuthRequired && !hasValidAdminSession()) {
    redirectToAdminLogin();
  }
});

window.addEventListener('pagehide', clearAdminPasswordInputs);

window.addEventListener('storage', (event) => {
  if (!_adminAuthRequired) return;
  if (event.key === 'lostlink_admin_token' || event.key === 'lostlink_admin_user' || event.key === null) {
    if (!hasValidAdminSession()) redirectToAdminLogin();
  }
});

function requireAdminAuth() {
  _adminAuthRequired = true;
  const user = getAdminUser();
  if (!user || user.role !== 'admin' || !getAdminToken()) {
    setApiStatus('Login required', true);
    redirectToAdminLogin();
    return null;
  }
  const nameEl = document.getElementById('adminName');
  if (nameEl) nameEl.textContent = user.full_name || 'Admin';
  renderTopbarAvatar(user);
  syncAdminProfile();
  return user;
}

let _adminPrefetched = true; // disabled: avoid background polling/loading on navigation
function scheduleAdminPrefetch() { /* no-op: load on demand/cache */ }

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
    const src = user.avatar_url.startsWith('/uploads') ? `${API_ORIGIN}${user.avatar_url}` : user.avatar_url;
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

let claimProofDialog;
let claimProofObjectUrls = [];
let claimProofRequestId = 0;

function clearClaimProofPreviews() {
  claimProofObjectUrls.forEach((url) => URL.revokeObjectURL(url));
  claimProofObjectUrls = [];
}

function ensureClaimProofDialog() {
  if (!claimProofDialog) {
    claimProofDialog = document.createElement('dialog');
    claimProofDialog.className = 'detail-dialog';
    claimProofDialog.innerHTML =
      '<div class="detail-dialog-header"><h3 id="claimProofDialogTitle">Ownership verification documents</h3>' +
      '<button type="button" class="btn btn-sm btn-outline" data-close-proof-dialog>Close</button></div>' +
      '<div class="detail-dialog-content" id="claimProofDialogContent"></div>';
    document.body.appendChild(claimProofDialog);
    claimProofDialog.addEventListener('click', (event) => {
      if (event.target === claimProofDialog || event.target.closest('[data-close-proof-dialog]')) {
        claimProofDialog.close();
      }
      const button = event.target.closest('[data-proof-id]');
      if (button) loadClaimProofFile(button.dataset.claimId, button);
    });
    claimProofDialog.addEventListener('close', clearClaimProofPreviews);
  }
  return claimProofDialog;
}

function openClaimProofs(claimId) {
  const dialog = ensureClaimProofDialog();
  const title = document.getElementById('claimProofDialogTitle');
  const content = document.getElementById('claimProofDialogContent');
  clearClaimProofPreviews();
  title.textContent = 'Ownership verification documents';
  const requestId = ++claimProofRequestId;
  content.textContent = 'Loading documents…';
  if (!dialog.open) dialog.showModal();
  apiRequest(`/claims/${encodeURIComponent(claimId)}/proofs`)
    .then((response) => {
      if (requestId !== claimProofRequestId) return;
      const proofs = response.data || [];
      if (!proofs.length) {
        content.textContent = 'No verification documents were uploaded.';
        return;
      }
      content.innerHTML = proofs.map((proof) => {
        const uploader = proof.uploaded_by_name
          ? `<div class="muted small">Submitted by <strong>${esc(proof.uploaded_by_name)}</strong> (${esc(proof.uploaded_by_role === 'item_owner' ? 'Item owner' : (proof.uploaded_by_role || 'Item owner'))})</div>`
          : '';
        return `<article class="card" style="margin-bottom:.75rem">
          <div class="cell-main">${esc(proof.description || 'Ownership proof')}</div>
          ${uploader}
          <div class="muted small">${esc(proof.file_type || 'File')} · ${fmtDate(proof.uploaded_at)}</div>
          <button type="button" class="btn btn-sm btn-outline mt-1" data-claim-id="${esc(claimId)}" data-proof-id="${esc(proof.id)}" data-file-type="${esc(proof.file_type)}">Load document</button>
          <div class="proof-preview" data-preview-for="${esc(proof.id)}"></div>
        </article>`;
      }).join('');
    })
    .catch((error) => {
      if (requestId !== claimProofRequestId) return;
      content.innerHTML = `<div class="alert alert-error">${esc(error.message)}</div>`;
    });
}

async function loadClaimProofFile(claimId, button) {
  const proofId = button.dataset.proofId;
  const preview = claimProofDialog.querySelector(`[data-preview-for="${proofId}"]`);
  button.disabled = true;
  button.textContent = 'Loading…';
  try {
    const response = await fetch(
      `${API_BASE}/claims/${encodeURIComponent(claimId)}/proofs/${encodeURIComponent(proofId)}/file`,
      { headers: { Authorization: `Bearer ${getAdminToken()}` } }
    );
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.message || 'Could not load the verification document.');
    }

    const objectUrl = URL.createObjectURL(await response.blob());
    if (!button.isConnected) {
      URL.revokeObjectURL(objectUrl);
      return;
    }
    claimProofObjectUrls.push(objectUrl);
    if (String(button.dataset.fileType || '').startsWith('image/')) {
      const image = document.createElement('img');
      image.src = objectUrl;
      image.alt = 'Ownership verification document';
      image.style.cssText = 'display:block;max-width:100%;max-height:60vh;margin-top:.75rem;object-fit:contain;';
      preview.replaceChildren(image);
    } else {
      const frame = document.createElement('iframe');
      frame.src = objectUrl;
      frame.title = 'Ownership verification document';
      frame.style.cssText = 'display:block;width:100%;height:60vh;margin-top:.75rem;border:1px solid var(--border);';
      preview.replaceChildren(frame);
    }
    window.dispatchEvent(new CustomEvent('ll:claim-proof-opened', {
      detail: { claimId: String(claimId), proofId: String(proofId) }
    }));
    button.textContent = 'Document loaded';
  } catch (error) {
    preview.textContent = error.message;
    button.textContent = 'Retry document';
    button.disabled = false;
  }
}

function setApiStatus(text, isError) {
  const el = document.getElementById('apiStatus');
  if (!el) return;
  if (String(text).startsWith('Loading')) {
    el.textContent = '';
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.textContent = text;
  el.className = 'status-pill' + (isError ? ' status-error' : '');
}

let lastAdminCacheErrorToastAt = 0;
window.addEventListener('ll:admin-cache-error', (event) => {
  // Keep cached UI visible without scary toast; status pill is enough.
  setApiStatus('Showing saved data (syncing...)', true);
  const now = Date.now();
  if (now - lastAdminCacheErrorToastAt < 30000) return;
  lastAdminCacheErrorToastAt = now;
  console.warn('Admin background refresh failed:', event.detail && event.detail.message);
});
async function openFoundVerificationDoc(foundItemId) {
  const dialog = ensureClaimProofDialog();
  const title = document.getElementById('claimProofDialogTitle');
  const content = document.getElementById('claimProofDialogContent');
  clearClaimProofPreviews();
  title.textContent = `Finder Private Verification Document (Item #${foundItemId})`;
  content.innerHTML = '<div class="muted">Loading verification document…</div>';
  if (!dialog.open) dialog.showModal();
  try {
    const response = await fetch(
      `${API_BASE}/admin/found-items/${encodeURIComponent(foundItemId)}/verification-doc`,
      { headers: { Authorization: `Bearer ${getAdminToken()}` } }
    );
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.message || 'Could not load the verification document.');
    }
    const contentType = response.headers.get('content-type') || '';
    const objectUrl = URL.createObjectURL(await response.blob());
    claimProofObjectUrls.push(objectUrl);
    if (contentType.startsWith('image/')) {
      const image = document.createElement('img');
      image.src = objectUrl;
      image.alt = 'Finder private verification document';
      image.style.cssText = 'display:block;max-width:100%;max-height:70vh;object-fit:contain;';
      content.replaceChildren(image);
    } else {
      const frame = document.createElement('iframe');
      frame.src = objectUrl;
      frame.title = 'Finder private verification document';
      frame.style.cssText = 'display:block;width:100%;height:70vh;border:1px solid var(--border);';
      content.replaceChildren(frame);
    }
  } catch (error) {
    content.innerHTML = `<div class="alert alert-error">${esc(error.message)}</div>`;
  }
}

window.openClaimProofs = openClaimProofs;
window.openFoundVerificationDoc = openFoundVerificationDoc;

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
