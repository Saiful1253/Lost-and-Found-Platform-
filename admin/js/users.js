if (!requireAdminAuth()) { /* redirected to login */ } else {
let allUsers = [];
async function loadPageData(){ setApiStatus('Loading...'); try { const res = await apiRequest('/admin/users?limit=300'); allUsers = res.data||[]; renderUsers(); setApiStatus('API Connected'); } catch(e){ setApiStatus('API Error', true); showToast(e.message,true); } }
onAdminDataChanged(loadPageData);
function renderUsers(){
  const role = document.getElementById('userRoleFilter').value;
  const q = (document.getElementById('userSearch').value||'').toLowerCase().trim();
  const rows = allUsers.filter(u => (role==='all'||u.role===role) && (!q || `${u.full_name} ${u.email} ${u.phone||''}`.toLowerCase().includes(q)));
  const body = document.getElementById('usersTableBody');
  if (!rows.length){ body.innerHTML = '<tr><td colspan="11">No users found.</td></tr>'; return; }
  body.innerHTML = rows.map(u => `<tr>
    <td>#${u.id}</td><td><strong>${esc(u.full_name)}</strong></td><td>${esc(u.email)}</td><td>${esc(u.phone||'-')}</td>
    <td><span class="pill">${esc(u.role)}</span></td>
    <td>${u.is_verified?'<span class="pill pill-ok">yes</span>':'<span class="pill">no</span>'}</td>
    <td>${u.is_active?'<span class="pill pill-ok">active</span>':'<span class="pill pill-warn">inactive</span>'}</td>
    <td>${u.found_items_count}</td><td>${u.lost_reports_count}</td><td>${u.claims_count}</td><td>${fmtDateOnly(u.created_at)}</td>
  </tr>`).join('');
}
loadPageData();
}
