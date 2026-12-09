if (!requireAdminAuth()) { /* redirected to login */ } else {
let pendingRows = [];
async function loadPageData(){ setApiStatus('Loading...'); try { const res = await apiRequest('/admin/pending-cases'); pendingRows = res.data||[]; renderPending(); setApiStatus('API Connected'); } catch(e){ setApiStatus('API Error', true); showToast(e.message,true); } }
async function handleCaseAction(caseType, id, decision) {
  try {
    if (caseType === 'chat_permission') await apiRequest(`/admin/chat-permissions/${id}`, {method:'PATCH', body: JSON.stringify({status: decision})});
    else if (caseType === 'location_request') await apiRequest(`/admin/location-requests/${id}`, {method:'PATCH', body: JSON.stringify({status: decision})});
    else if (caseType === 'claim') await apiRequest(`/claims/${id}/status`, {method:'PATCH', body: JSON.stringify({status: decision==='approved'?'verified':'rejected'})});
    else { showToast(`"${caseType}" has no direct action here.`, true); return; }
    showToast(`${caseType.replace('_',' ')} #${id} ${decision}`);
    await loadPageData();
  } catch(err){ showToast(err.message, true); }
}
function renderPending(){
  const filter = document.getElementById('pendingTypeFilter').value;
  const rows = pendingRows.filter(c => filter==='all' || c.case_type===filter);
  const body = document.getElementById('pendingTableBody');
  if (!rows.length){ body.innerHTML = '<tr><td colspan="8">No pending cases for this filter.</td></tr>'; return; }
  body.innerHTML = rows.map(c => {
    const actionable = ['chat_permission','location_request','claim'].includes(c.case_type);
    const actions = actionable
      ? `<button class="btn btn-sm btn-success" onclick="handleCaseAction('${c.case_type}', ${c.id}, 'approved')">Approve</button>
         <button class="btn btn-sm btn-danger" onclick="handleCaseAction('${c.case_type}', ${c.id}, 'rejected')">Reject</button>`
      : '<span class="muted small">Review only</span>';
    return `<tr>
      <td><strong>${esc(c.case_type)}</strong></td>
      <td>#${c.id} ${pill(c.status)}</td>
      <td><div class="cell-main">${esc(c.item_title||'-')}</div><div class="muted small">${c.item_id?('ID #'+c.item_id):''}</div></td>
      <td>${userCell(c.user_name,c.user_email,c.user_role)}</td>
      <td>${userCell(c.finder_name,c.finder_email)}</td>
      <td class="muted">${detailText(c.detail)}</td>
      <td>${fmtDate(c.created_at)}</td>
      <td class="actions-cell">${actions}</td>
    </tr>`;
  }).join('');
}
loadPageData();
}
