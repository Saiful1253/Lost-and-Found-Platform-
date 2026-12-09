if (!requireAdminAuth()) { /* redirected to login */ } else {
async function loadPageData() {
  setApiStatus('Loading...');
  const [sRes, pRes, aRes] = await Promise.allSettled([
    apiRequest('/admin/summary'),
    apiRequest('/admin/pending-cases'),
    apiRequest('/admin/audit-logs?limit=6')
  ]);
  const errs = [];
  if (sRes.status==='fulfilled') renderSummary(sRes.value.data||{}); else errs.push('summary: '+sRes.reason.message);
  const pending = pRes.status==='fulfilled' ? (pRes.value.data||[]) : (errs.push('pending: '+pRes.reason.message), []);
  const logs = aRes.status==='fulfilled' ? (aRes.value.data||[]) : (errs.push('audit: '+aRes.reason.message), []);
  renderPendingPreview(pending);
  renderAuditPreview(logs);
  if (errs.length) { setApiStatus('Partial API Error', true); showToast(errs[0], true); console.warn(errs); }
  else setApiStatus('API Connected');
}
function renderSummary(s) {
  const pendingTotal = (s.pending_claims||0)+(s.pending_location_requests||0)+(s.pending_chat_permissions||0)+(s.pending_listing_reports||0)+(s.pending_message_reports||0)+(s.open_disputes||0);
  document.getElementById('sTotalUsers').textContent = s.total_users ?? 0;
  document.getElementById('sUsersMeta').textContent = `${s.total_finders??0} finders ? ${s.total_owners??0} item owners ? ${s.total_admins??0} admins`;
  document.getElementById('sFound').textContent = s.total_found_items ?? 0;
  document.getElementById('sFoundMeta').textContent = `${s.active_found_items??0} active`;
  document.getElementById('sLost').textContent = s.total_lost_reports ?? 0;
  document.getElementById('sLostMeta').textContent = `${s.active_lost_reports??0} active`;
  document.getElementById('sClaims').textContent = s.total_claims ?? 0;
  document.getElementById('sClaimsMeta').textContent = `${s.pending_claims??0} pending ? ${s.verified_claims??0} verified`;
  document.getElementById('sPending').textContent = pendingTotal;
  document.getElementById('sPendingMeta').textContent = pendingTotal ? 'Needs review' : 'All clear';
  document.getElementById('sCategories').textContent = s.total_categories ?? 0;
  const snap = [['Pending claims',s.pending_claims||0],['Location requests',s.pending_location_requests||0],['Chat permissions',s.pending_chat_permissions||0],['Listing reports',s.pending_listing_reports||0],['Message reports',s.pending_message_reports||0],['Open disputes',s.open_disputes||0]];
  document.getElementById('moderationSnapshot').innerHTML = snap.map(([label,val])=>`<div class="snapshot-row"><span>${label}</span><strong class="${val?'text-warn':''}">${val}</strong></div>`).join('');
}
function renderPendingPreview(pending) {
  const rows = pending.slice(0,6);
  const el = document.getElementById('recentPendingBody');
  el.innerHTML = rows.length ? rows.map(c=>`<tr>
    <td><strong>${esc(c.case_type)}</strong></td><td>#${c.id}</td>
    <td>${esc(c.item_title||'-')}<div class="muted small">${c.item_id?('ID #'+c.item_id):''}</div></td>
    <td>${userCell(c.user_name,c.user_email,c.user_role)}</td>
    <td>${userCell(c.finder_name,c.finder_email)}</td>
    <td>${fmtDate(c.created_at)}</td><td>${pill(c.status)}</td>
  </tr>`).join('') : '<tr><td colspan="7">No pending cases.</td></tr>';
}
function renderAuditPreview(logs) {
  const el = document.getElementById('recentAuditBody');
  el.innerHTML = logs.length ? logs.map(l=>`<tr>
    <td>${fmtDate(l.created_at)}</td><td>${esc(l.admin_name||l.admin_email||'-')}</td>
    <td>${esc(l.action)}</td><td>${esc(l.entity_type)} ${l.entity_id?('#'+l.entity_id):''}</td>
  </tr>`).join('') : '<tr><td colspan="4">No audit logs yet.</td></tr>';
}
loadPageData();
}
