if (!requireAdminAuth()) { /* redirected to login */ } else {
let claimRows = [];
const viewedVerificationDocs = new Map();
const foundItemId = new URLSearchParams(location.search).get('found_item_id');
async function loadPageData(){
  const params = new URLSearchParams({ limit: '100' });
  if (foundItemId && /^[1-9]\d*$/.test(foundItemId)) params.set('found_item_id', foundItemId);
  const endpoint = '/admin/claims?' + params.toString();
  const warm = peekAdminPageCache(endpoint);
  if (warm && Array.isArray(warm.data)) {
    claimRows = warm.data;
    renderClaims();
  } else if (!claimRows.length) {
    setApiStatus('Loading...');
    document.getElementById('claimsTableBody').innerHTML =
      '<tr><td colspan="10" class="muted">Loading claims…</td></tr>';
  }
  try {
    const res = await apiRequest(endpoint);
    claimRows = res.data || [];
    renderClaims();
    setApiStatus('API Connected');
  } catch(e){
    setApiStatus('API Error', true);
    if (!claimRows.length) {
      document.getElementById('claimsTableBody').innerHTML =
        '<tr><td colspan="10" class="muted">Claims could not be loaded. Use Refresh to try again.</td></tr>';
    } else {
      showToast(e.message,true);
    }
  }
}
onAdminDataChanged(loadPageData);
async function handleClaimAction(id, decision){
  try {
    const claim = claimRows.find(row => String(row.id) === String(id));
    if (claim && claim.verification_bundle) {
      await apiRequest(`/admin/verification-requests/${id}`, { method:'PATCH', body: JSON.stringify({ status: decision }) });
    } else {
      await apiRequest(`/claims/${id}/status`, { method:'PATCH', body: JSON.stringify({ status: decision==='approved' ? 'verified' : 'rejected' }) });
    }
    showToast(`Claim #${id} ${decision}`);
    await loadPageData();
  } catch(err){ showToast(err.message, true); }
}
function renderClaims(){
  const filter = document.getElementById('claimStatusFilter').value;
  const rows = claimRows.filter(c => filter==='all' || c.status===filter);
  const body = document.getElementById('claimsTableBody');
  if (!rows.length){ body.innerHTML = '<tr><td colspan="10">No claims found.</td></tr>'; return; }
  body.innerHTML = rows.map(c => {
    const viewedProofs = viewedVerificationDocs.get(String(c.id));
    const mustViewProof = c.verification_bundle &&
      (!viewedProofs || viewedProofs.size < Number(c.proof_count));
    const paymentBadge = c.payment_status === 'payment_requested'
      ? `<div class="muted small mt-1">bKash requested (BDT ${esc(c.payment_amount || 500)})</div>`
      : c.payment_status === 'paid'
        ? `<div class="muted small mt-1">bKash paid · ${esc(c.payment_reference || '-')}</div>`
        : '';
    const approveBtn = c.verification_bundle
      ? (c.payment_status === 'payment_requested'
        ? '<span class="pill pill-warn">Awaiting bKash payment</span>'
        : `<button type="button" class="btn btn-sm btn-success" data-claim-action data-id="${esc(c.id)}" data-decision="payment_requested" ${mustViewProof ? 'aria-disabled="true" data-needs-proof="true" title="Load and review all proof documents first."' : ''}>Verify &amp; Request bKash Payment</button>`)
      : `<button type="button" class="btn btn-sm btn-success" data-claim-action data-id="${esc(c.id)}" data-decision="approved">Verify</button>`;
    const actions = (c.status==='pending' || c.status==='disputed')
      ? `${c.proof_count > 0 ? `<button type="button" class="btn btn-sm btn-outline" data-view-claim-proofs data-id="${esc(c.id)}">Documents (${esc(c.proof_count)})</button>` : ''}
         ${approveBtn}
         <button type="button" class="btn btn-sm btn-danger" data-claim-action data-id="${esc(c.id)}" data-decision="rejected" ${mustViewProof ? 'aria-disabled="true" data-needs-proof="true" title="Load and review all proof documents first."' : ''}>${c.verification_bundle ? 'Reject all' : 'Reject'}</button>`
      : '<span class="muted small">-</span>';
    return `<tr>
      <td>#${c.id}</td>
      <td><div class="cell-main">${esc(c.item_title||'-')}</div><div class="muted small">Item #${c.found_item_id} ? ${esc(c.item_status||'')}</div></td>
      <td>${userCell(c.claimant_name,c.claimant_email)}</td>
      <td>${userCell(c.finder_name,c.finder_email)}</td>
      <td class="muted claim-statement">${c.verification_bundle
        ? `<details><summary>Review request details</summary><p class="mt-1">${esc(c.statement)}</p><p class="mt-1"><strong>Access reason:</strong> ${esc(c.access_request_reason || '-')}</p></details>`
        : detailText(c.statement)}</td>
      <td class="muted claim-statement">${detailText(c.item_verification_note)}${c.item_has_verification_doc ? `<div class="mt-1"><button type="button" class="btn btn-sm btn-outline" data-view-item-verification-doc data-item-id="${esc(c.found_item_id)}">View Doc</button></div>` : ''}</td>
      <td>${c.proof_count > 0 ? `<button type="button" class="btn btn-sm btn-outline" data-view-claim-proofs data-id="${esc(c.id)}">View (${esc(c.proof_count)})</button>` : '0'}</td>
      <td>${pill(c.status)}${paymentBadge}</td>
      <td>${fmtDate(c.created_at)}</td>
      <td class="actions-cell">${actions}</td>
    </tr>`;
  }).join('');
}

document.getElementById('claimsTableBody').addEventListener('click', async event => {
  const itemDocButton = event.target.closest('[data-view-item-verification-doc]');
  if (itemDocButton) {
    window.openFoundVerificationDoc(itemDocButton.dataset.itemId);
    return;
  }

  const proofButton = event.target.closest('[data-view-claim-proofs]');
  if (proofButton) {
    window.openClaimProofs(proofButton.dataset.id);
    return;
  }

  const button = event.target.closest('[data-claim-action]');
  if (!button || button.disabled) return;
  if (button.dataset.needsProof === 'true') {
    showToast('Click "Documents" and load all proof documents first.', true);
    return;
  }

  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    await handleClaimAction(button.dataset.id, button.dataset.decision);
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
  renderClaims();
});

loadPageData();
}
