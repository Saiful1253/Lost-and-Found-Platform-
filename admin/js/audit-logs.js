if (!requireAdminAuth()) { /* redirected to login */ } else {
let auditRows = [];
async function loadPageData(){ const endpoint='/admin/audit-logs?limit=200'; if(!peekAdminPageCache(endpoint)) setApiStatus('Loading...'); try { const res = await apiRequest(endpoint); auditRows = res.data||[]; renderAudit(auditRows); setApiStatus('API Connected'); } catch(e){ setApiStatus('API Error', true); if(!auditRows.length) showToast(e.message,true); } }
onAdminDataChanged(loadPageData);
function formatAuditKey(key) {
  if (key === 'is_active') return 'Status';
  return String(key || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatAuditValue(key, val) {
  if (key === 'is_active') return val ? 'Active' : 'Banned';
  if (key === 'role') return String(val || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function formatAuditDetails(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch (_) { return esc(raw || '-'); }
  }
  if (!obj || typeof obj !== 'object') return '-';
  const entries = Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
  if (!entries.length) return '<span class="muted">-</span>';
  return entries.map(([k, v]) => {
    const val = formatAuditValue(k, v);
    const valCls = k === 'is_active' ? (v ? 'audit-val-ok' : 'audit-val-warn') : '';
    return `<div class="audit-detail-row"><span class="audit-detail-key">${esc(formatAuditKey(k))}:</span> <span class="audit-detail-val ${valCls}">${esc(val)}</span></div>`;
  }).join('');
}

function formatAuditAction(action) {
  return String(action || '').replace(/_/g, ' ');
}

function renderAudit(logs){
  const body = document.getElementById('auditTableBody');
  if (!logs.length){ body.innerHTML = '<tr><td colspan="6">No audit logs recorded yet.</td></tr>'; return; }
  body.innerHTML = logs.map(l => `<tr>
    <td>#${l.id}</td>
    <td>${userCell(l.admin_name,l.admin_email)}</td>
    <td><span class="pill">${esc(formatAuditAction(l.action))}</span></td>
    <td>${esc(l.entity_type)} ${l.entity_id?('#'+l.entity_id):''}</td>
    <td class="small audit-details">${formatAuditDetails(l.details)}</td>
    <td>${fmtDate(l.created_at)}</td>
  </tr>`).join('');
}
loadPageData();
}
