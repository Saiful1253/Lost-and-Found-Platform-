if (!requireAdminAuth()) { /* redirected to login */ } else {
async function loadPageData(){ setApiStatus('Loading...'); try { const res = await apiRequest('/admin/audit-logs?limit=200'); renderAudit(res.data||[]); setApiStatus('API Connected'); } catch(e){ setApiStatus('API Error', true); showToast(e.message,true); } }
onAdminDataChanged(loadPageData);
function renderAudit(logs){
  const body = document.getElementById('auditTableBody');
  if (!logs.length){ body.innerHTML = '<tr><td colspan="6">No audit logs recorded yet.</td></tr>'; return; }
  body.innerHTML = logs.map(l => `<tr>
    <td>#${l.id}</td>
    <td>${userCell(l.admin_name,l.admin_email)}</td>
    <td><span class="pill">${esc(l.action)}</span></td>
    <td>${esc(l.entity_type)} ${l.entity_id?('#'+l.entity_id):''}</td>
    <td class="muted small audit-details">${esc(typeof l.details === 'string' ? l.details : JSON.stringify(l.details||{}))}</td>
    <td>${fmtDate(l.created_at)}</td>
  </tr>`).join('');
}
loadPageData();
}
