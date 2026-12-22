if (!requireAdminAuth()) { /* redirected to login */ } else {
let allUsers = [];
async function loadPageData(){
  const endpoint = '/admin/users?limit=300';
  if (!peekAdminPageCache(endpoint)) setApiStatus('Loading...');
  try {
    const res = await apiRequest(endpoint);
    allUsers = res.data||[];
    renderUsers();
    setApiStatus('API Connected');
  } catch(e){
    setApiStatus('API Error', true);
    if (!allUsers.length) showToast(e.message,true);
  }
}
onAdminDataChanged(loadPageData);
function renderUsers(){
  const role = document.getElementById('userRoleFilter').value;
  const q = (document.getElementById('userSearch').value||'').toLowerCase().trim();
  const rows = allUsers.filter(u => (role==='all'||u.role===role) && (!q || `${u.full_name} ${u.email} ${u.phone||''}`.toLowerCase().includes(q)));
  const body = document.getElementById('usersTableBody');
  if (!rows.length){ body.innerHTML = '<tr><td colspan="12">No users found.</td></tr>'; return; }
  body.innerHTML = rows.map(u => {
    const isAdmin = u.role === 'admin';
    const actionBtn = isAdmin
      ? '<span class="muted small">-</span>'
      : (u.is_active
          ? `<button type="button" class="btn btn-sm btn-danger" data-ban-id="${u.id}" data-next-active="false">Ban</button>`
          : `<button type="button" class="btn btn-sm btn-outline" data-ban-id="${u.id}" data-next-active="true">Unban</button>`);
    return `<tr>
      <td>#${u.id}</td><td><strong>${esc(u.full_name)}</strong></td><td>${esc(u.email)}</td><td>${esc(u.phone||'-')}</td>
      <td><span class="pill">${esc(u.role)}</span></td>
      <td>${u.is_verified?'<span class="pill pill-ok">yes</span>':'<span class="pill">no</span>'}</td>
      <td>${u.is_active?'<span class="pill pill-ok">active</span>':'<span class="pill pill-warn">banned</span>'}</td>
      <td>${u.found_items_count}</td><td>${u.lost_reports_count}</td><td>${u.claims_count}</td><td>${fmtDateOnly(u.created_at)}</td>
      <td>${actionBtn}</td>
    </tr>`;
  }).join('');
}

document.getElementById('usersTableBody').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-ban-id]');
  if (!btn) return;
  const id = Number(btn.getAttribute('data-ban-id'));
  const nextActive = btn.getAttribute('data-next-active') === 'true';
  toggleUserBan(id, nextActive, btn);
});

async function toggleUserBan(id, nextActive, btn){
  const user = allUsers.find(u => Number(u.id) === Number(id));
  if (!user) return;
  const label = nextActive ? 'Unban' : 'Ban';
  const note = nextActive
    ? `Unban ${user.full_name} (${user.email})? They will be able to sign in again.`
    : `Ban ${user.full_name} (${user.email})? They will be blocked from signing in and cannot re-register with this email.`;
  if (!confirm(note)) return;
  if (btn) btn.disabled = true;
  try {
    const res = await apiRequest(`/admin/users/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: nextActive })
    });
    const updated = res && res.data;
    if (updated) {
      allUsers = allUsers.map(u => Number(u.id) === Number(id) ? { ...u, is_active: updated.is_active } : u);
    }
    if (typeof markAdminPageCacheStale === 'function') markAdminPageCacheStale();
    renderUsers();
    showToast(res.message || `${label}ned successfully`);
  } catch (e) {
    if (btn) btn.disabled = false;
    showToast(e.message || `Failed to ${label.toLowerCase()} user`, true);
  }
}
window.toggleUserBan = toggleUserBan;
loadPageData();
}
