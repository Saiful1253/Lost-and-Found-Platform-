if (!requireAdminAuth()) { /* redirected to login */ } else {
let pendingRows = [];
const viewedVerificationDocs = new Map();
async function loadPageData(){
  const endpoint = '/admin/pending-cases';
  if (!peekAdminPageCache(endpoint)) setApiStatus('Loading...');
  try {
    const res = await apiRequest(endpoint);
    pendingRows = res.data||[];
    renderPending();
    setApiStatus('API Connected');
  } catch(e){
    setApiStatus('API Error', true);
    if (!pendingRows.length) showToast(e.message,true);
  }
}
onAdminDataChanged(loadPageData);
async function handleCaseAction(caseType, id, decision, verificationBundle) {
  try {
    if (caseType === 'chat_permission') await apiRequest(`/admin/chat-permissions/${id}`, {method:'PATCH', body: JSON.stringify({status: decision})});
    else if (caseType === 'location_request') await apiRequest(`/admin/location-requests/${id}`, {method:'PATCH', body: JSON.stringify({status: decision})});
    else if (caseType === 'claim' && verificationBundle) await apiRequest(`/admin/verification-requests/${id}`, {method:'PATCH', body: JSON.stringify({status: decision})});
    else if (caseType === 'claim') await apiRequest(`/claims/${id}/status`, {method:'PATCH', body: JSON.stringify({status: decision==='approved'?'verified':'rejected'})});
    else { showToast(`"${caseType}" has no direct action here.`, true); return; }
    if (decision === 'payment_requested') {
      showToast(`bKash payment request sent to item owner for claim #${id}`);
    } else {
      showToast(`${verificationBundle ? 'Ownership, chat, and location requests' : caseType.replace('_',' ')} #${id} ${decision}`);
    }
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
    const viewedProofs = viewedVerificationDocs.get(String(c.id));
    const mustViewProof = c.verification_bundle &&
      (!viewedProofs || viewedProofs.size < Number(c.proof_count));
    const approveBtn = c.verification_bundle
      ? (c.payment_status === 'payment_requested'
        ? '<span class="pill pill-warn">Awaiting bKash payment</span>'
        : `<button type="button" class="btn btn-sm btn-success" data-case-action data-case-type="${esc(c.case_type)}" data-verification-bundle="true" data-id="${esc(c.id)}" data-decision="payment_requested" ${mustViewProof ? 'aria-disabled="true" data-needs-proof="true" title="Load and review all proof documents first."' : ''}>Verify &amp; Request bKash Payment</button>`)
      : `<button type="button" class="btn btn-sm btn-success" data-case-action data-case-type="${esc(c.case_type)}" data-verification-bundle="false" data-id="${esc(c.id)}" data-decision="approved">Approve</button>`;
    const actions = actionable
      ? `${c.case_type === 'claim' && c.proof_count > 0
          ? `<button type="button" class="btn btn-sm btn-outline" data-view-claim-proofs data-id="${esc(c.id)}">View ${esc(c.proof_count)} document(s)</button>`
          : ''}
         ${approveBtn}
         <button type="button" class="btn btn-sm btn-danger" data-case-action data-case-type="${esc(c.case_type)}" data-verification-bundle="${c.verification_bundle ? 'true' : 'false'}" data-id="${esc(c.id)}" data-decision="rejected" ${mustViewProof ? 'aria-disabled="true" data-needs-proof="true" title="Load and review all proof documents first."' : ''}>${c.verification_bundle ? 'Reject all' : 'Reject'}</button>`
      : '<span class="muted small">Review only</span>';
    return `<tr>
      <td><strong>${c.verification_bundle ? 'Ownership verification' : esc(c.case_type)}</strong></td>
      <td>#${c.id} ${pill(c.status)}</td>
      <td><div class="cell-main">${esc(c.item_title||'-')}</div><div class="muted small">${c.item_id?('ID #'+c.item_id):''}</div></td>
      <td>${userCell(c.user_name,c.user_email,c.user_role)}</td>
      <td>${userCell(c.finder_name,c.finder_email)}</td>
      <td class="muted">${c.verification_bundle
        ? `<details><summary>Review statement and access reason</summary><p class="mt-1"><strong>Ownership statement:</strong> ${esc(c.statement || '-')}</p><p class="mt-1"><strong>Location access reason:</strong> ${esc(c.access_request_reason || '-')}</p></details>`
        : detailText(c.detail)}</td>
      <td>${fmtDate(c.created_at)}</td>
      <td class="actions-cell">${actions}</td>
    </tr>`;
  }).join('');
}

document.getElementById('pendingTableBody').addEventListener('click', async event => {
  const proofButton = event.target.closest('[data-view-claim-proofs]');
  if (proofButton) {
    window.openClaimProofs(proofButton.dataset.id);
    return;
  }

  const button = event.target.closest('[data-case-action]');
  if (!button || button.disabled) return;
  if (button.dataset.needsProof === 'true') {
    showToast('Click "View document(s)" and load all proof documents first.', true);
    return;
  }

  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    await handleCaseAction(
      button.dataset.caseType,
      button.dataset.id,
      button.dataset.decision,
      button.dataset.verificationBundle === 'true'
    );
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = originalText;
    }
  }
});

window.addEventListener('ll:claim-proof-opened', event => {
  const claimId = event.detail && event.detail.claimId;
  const proofId = event.detail && event.detail.proofId;
  if (!claimId || !proofId) return;
  const key = String(claimId);
  if (!viewedVerificationDocs.has(key)) viewedVerificationDocs.set(key, new Set());
  viewedVerificationDocs.get(key).add(String(proofId));
  renderPending();
});

loadPageData();
}
