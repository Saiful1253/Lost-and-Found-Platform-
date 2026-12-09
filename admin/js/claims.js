if (!requireAdminAuth()) { /* redirected to login */ } else {
let claimRows = [];
async function loadPageData(){ setApiStatus('Loading...'); try { const res = await apiRequest('/admin/claims?limit=300'); claimRows = res.data||[]; renderClaims(); setApiStatus('API Connected'); } catch(e){ setApiStatus('API Error', true); showToast(e.message,true); } }
async function handleClaimAction(id, decision){
  try {
    await apiRequest(`/claims/${id}/status`, { method:'PATCH', body: JSON.stringify({ status: decision==='approved' ? 'verified' : 'rejected' }) });
    showToast(`Claim #${id} ${decision}`);
    await loadPageData();
  } catch(err){ showToast(err.message, true); }
}
function renderClaims(){
  const filter = document.getElementById('claimStatusFilter').value;
  const rows = claimRows.filter(c => filter==='all' || c.status===filter);
  const body = document.getElementById('claimsTableBody');
  if (!rows.length){ body.innerHTML = '<tr><td colspan="9">No claims found.</td></tr>'; return; }
  body.innerHTML = rows.map(c => {
    const actions = (c.status==='pending' || c.status==='disputed')
      ? `<button class="btn btn-sm btn-success" onclick="handleClaimAction(${c.id},'approved')">Verify</button>
         <button class="btn btn-sm btn-danger" onclick="handleClaimAction(${c.id},'rejected')">Reject</button>`
      : '<span class="muted small">-</span>';
    return `<tr>
      <td>#${c.id}</td>
      <td><div class="cell-main">${esc(c.item_title||'-')}</div><div class="muted small">Item #${c.found_item_id} ? ${esc(c.item_status||'')}</div></td>
      <td>${userCell(c.claimant_name,c.claimant_email)}</td>
      <td>${userCell(c.finder_name,c.finder_email)}</td>
      <td class="muted claim-statement">${detailText(c.statement)}</td>
      <td>${c.proof_count}</td>
      <td>${pill(c.status)}</td>
      <td>${fmtDate(c.created_at)}</td>
      <td class="actions-cell">${actions}</td>
    </tr>`;
  }).join('');
}
loadPageData();
}
