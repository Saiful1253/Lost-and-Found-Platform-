/* LostLink panel — claims inbox (finder) / my claims (item owner). */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var auth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};

  var session = auth.requireRole(panel.role);
  if (!session) return;

  var isFinder = session.user.role === 'finder';
  var listEl = document.getElementById('claimsList');
  var countEl = document.getElementById('claimsCount');
  var detailEl = document.getElementById('claimDetail');
  var loadError = document.getElementById('loadError');
  var intro = document.getElementById('claimsIntro');
  var refreshBtn = document.getElementById('refreshBtn');
  var claims = [];
  var selectedId = null;

  if (intro) {
    intro.textContent = isFinder
      ? 'Review claims for the items you reported found.'
      : 'Track your claims and add proof for the items you are claiming.';
  }

  function esc(value) { return api.escapeHtml(value); }

  function statusPill(status) {
    var map = {
      pending: ['pill-warn', 'Pending review'],
      verified: ['pill-ok', 'Verified'],
      rejected: ['pill-warn', 'Rejected'],
      disputed: ['pill-warn', 'Under dispute'],
      withdrawn: ['pill-soft', 'Withdrawn']
    };
    var info = map[status] || ['pill-soft', status || 'Unknown'];
    return '<span class="pill ' + info[0] + '">' + esc(info[1]) + '</span>';
  }

  function itemLabel(claim) {
    return claim.item_title || 'Found item #' + claim.found_item_id;
  }

  function listRow(claim) {
    var active = String(claim.id) === String(selectedId) ? ' claim-row-active' : '';
    return '<button type="button" class="claim-row' + active + '" data-id="' + esc(claim.id) + '">' +
      '<div class="flex-between">' +
        '<span class="cell-title">' + esc(itemLabel(claim)) + '</span>' +
        statusPill(claim.status) +
      '</div>' +
      '<div class="cell-sub">' +
        (isFinder ? 'Claimed by ' + esc(claim.claimant_name || 'an item owner') : 'Submitted ') +
        api.formatDate(claim.created_at) +
        ' · ' + (claim.proof_count || 0) + ' proof file(s)' +
      '</div>' +
    '</button>';
  }

  function proofHtml(proof) {
    var url = api.mediaUrl(proof.file_url);
    var safe = esc(url);
    var isImage = /^image\//i.test(proof.file_type || '');
    var preview = isImage
      ? '<a href="' + safe + '" target="_blank" rel="noopener"><img src="' + safe +
          '" alt="Claim proof preview" class="proof-image"></a>'
      : '<a href="' + safe + '" target="_blank" rel="noopener">Open PDF proof &rarr;</a>';
    return '<div class="proof-item">' + preview +
      '<div class="cell-sub">' + (proof.description ? esc(proof.description) : 'Proof file') +
      ' · ' + api.formatDateTime(proof.uploaded_at) + '</div></div>';
  }

  function detailHtml(claim) {
    var canReview = isFinder && ['pending', 'disputed'].indexOf(claim.status) !== -1;
    var canDispute = ['pending', 'verified'].indexOf(claim.status) !== -1;
    var proofs = (claim.proofs || []).map(proofHtml).join('') ||
      '<p class="muted small">No proof files have been uploaded yet.</p>';

    var reviewPanel = '';
    if (canReview) {
      reviewPanel =
        '<form id="reviewForm" class="action-panel" novalidate>' +
          '<div class="form-group">' +
            '<label for="reviewStatus">Decision</label>' +
            '<select id="reviewStatus">' +
              '<option value="verified">Verify — the item belongs to this claimant</option>' +
              '<option value="rejected">Reject — the details do not match</option>' +
            '</select>' +
          '</div>' +
          '<div class="form-group mt-1">' +
            '<label for="reviewNote">Note for the claimant <span class="muted small">(optional)</span></label>' +
            '<textarea id="reviewNote" maxlength="1000" ' +
              'placeholder="Explain how you reached this decision."></textarea>' +
          '</div>' +
          '<p class="error-text" id="reviewError" role="alert"></p>' +
          '<div class="form-actions">' +
            '<button type="submit" class="btn btn-primary btn-sm" id="reviewSubmitBtn">Save decision</button>' +
          '</div>' +
        '</form>';
    }

    var uploadPanel = '';
    if (!isFinder && ['pending', 'disputed'].indexOf(claim.status) !== -1) {
      uploadPanel =
        '<form id="proofForm" class="action-panel" novalidate>' +
          '<label for="proofFile"><strong>Add proof</strong></label>' +
          '<p class="hint">JPEG, PNG, WEBP or PDF, up to 5 MB.</p>' +
          '<input type="file" id="proofFile" accept="image/jpeg,image/png,image/webp,application/pdf">' +
          '<div class="form-group mt-1">' +
            '<label for="proofDescription">Description <span class="muted small">(optional)</span></label>' +
            '<input type="text" id="proofDescription" maxlength="255" ' +
              'placeholder="e.g. receipt photo, serial number close-up">' +
          '</div>' +
          '<p class="error-text" id="proofError" role="alert"></p>' +
          '<div class="form-actions">' +
            '<button type="submit" class="btn btn-outline btn-sm" id="proofSubmitBtn">Upload proof</button>' +
          '</div>' +
        '</form>';
    }

    var disputePanel = '';
    if (canDispute) {
      disputePanel =
        '<form id="disputeForm" class="action-panel" novalidate>' +
          '<label for="disputeReason"><strong>Open a dispute</strong></label>' +
          '<p class="hint">An admin will review the claim again.</p>' +
          '<textarea id="disputeReason" maxlength="1000" ' +
            'placeholder="Describe why this decision should be reviewed."></textarea>' +
          '<p class="error-text" id="disputeError" role="alert"></p>' +
          '<div class="form-actions">' +
            '<button type="submit" class="btn btn-ghost btn-sm" id="disputeSubmitBtn">Open dispute</button>' +
          '</div>' +
        '</form>';
    }

    return '<div class="flex-between">' +
        '<div><h3 class="card-title">' + esc(itemLabel(claim)) + '</h3>' +
        '<p class="card-sub">' + statusPill(claim.status) + '</p></div>' +
        '<a class="btn btn-outline btn-sm" href="item-detail.html?id=' +
          esc(claim.found_item_id) + '">View item</a>' +
      '</div>' +
      '<dl class="claim-facts">' +
        '<div><dt>' + (isFinder ? 'Claimed by' : 'Submitted') + '</dt><dd>' +
          esc(isFinder ? (claim.claimant_name || 'Item owner') : api.formatDateTime(claim.created_at)) +
        '</dd></div>' +
        (claim.reviewed_at ? '<div><dt>Reviewed</dt><dd>' +
          esc(api.formatDateTime(claim.reviewed_at)) + '</dd></div>' : '') +
      '</dl>' +
      '<h4 class="claim-section-title">Owner’s statement</h4>' +
      '<p class="claim-statement">' + esc(claim.statement) + '</p>' +
      (claim.review_note ? '<div class="alert">Review note: ' + esc(claim.review_note) + '</div>' : '') +
      '<h4 class="claim-section-title">Proof files</h4>' +
      '<div class="proof-list">' + proofs + '</div>' +
      uploadPanel + reviewPanel + disputePanel;
  }

  function bindDetailForms(claim) {
    var reviewForm = document.getElementById('reviewForm');
    if (reviewForm) {
      reviewForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        var status = document.getElementById('reviewStatus').value;
        var note = document.getElementById('reviewNote').value.trim();
        var button = document.getElementById('reviewSubmitBtn');
        var restore = ui.setBusy(button, 'Saving…');
        try {
          await api.apiRequest('/claims/' + claim.id + '/status', {
            method: 'PATCH', body: { status: status, review_note: note || null }
          });
          ui.toast('Claim marked as ' + status + '. The owner was notified.');
          await loadDetail(claim.id);
          await load();
        } catch (error) {
          var field = document.getElementById('reviewError');
          if (field) field.textContent = error.message;
          ui.toast(error.message, true);
          restore();
        }
      });
    }

    var proofForm = document.getElementById('proofForm');
    if (proofForm) {
      proofForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        var fileInput = document.getElementById('proofFile');
        var description = document.getElementById('proofDescription').value.trim();
        var errorEl = document.getElementById('proofError');
        if (!fileInput.files || !fileInput.files.length) {
          errorEl.textContent = 'Choose a proof file first.';
          return;
        }
        var form = new FormData();
        form.append('proof', fileInput.files[0]);
        form.append('description', description);
        var button = document.getElementById('proofSubmitBtn');
        var restore = ui.setBusy(button, 'Uploading…');
        try {
          await api.apiRequest('/claims/' + claim.id + '/proofs', { method: 'POST', body: form });
          ui.toast('Proof uploaded.');
          await loadDetail(claim.id);
          await load();
        } catch (error) {
          errorEl.textContent = error.message;
          restore();
        }
      });
    }

    var disputeForm = document.getElementById('disputeForm');
    if (disputeForm) {
      disputeForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        var reason = document.getElementById('disputeReason').value.trim();
        var errorEl = document.getElementById('disputeError');
        if (reason.length < 10) {
          errorEl.textContent = 'Describe the issue in at least 10 characters.';
          return;
        }
        var button = document.getElementById('disputeSubmitBtn');
        var restore = ui.setBusy(button, 'Opening…');
        try {
          await api.apiRequest('/claims/' + claim.id + '/dispute', {
            method: 'POST', body: { reason: reason }
          });
          ui.toast('Dispute opened for admin review.');
          await loadDetail(claim.id);
          await load();
        } catch (error) {
          errorEl.textContent = error.message;
          restore();
        }
      });
    }
  }

  async function loadDetail(id) {
    selectedId = id;
    detailEl.innerHTML = '<div class="skeleton" style="height:12rem"></div>';
    try {
      var res = await api.apiRequest('/claims/' + encodeURIComponent(id));
      var claim = res.data;
      detailEl.innerHTML = detailHtml(claim);
      bindDetailForms(claim);
      Array.prototype.forEach.call(listEl.querySelectorAll('.claim-row'), function (row) {
        row.classList.toggle('claim-row-active', String(row.getAttribute('data-id')) === String(id));
      });
    } catch (error) {
      detailEl.innerHTML = '<div class="alert alert-error">' + esc(error.message) + '</div>';
    }
  }

  async function load() {
    var path = isFinder ? '/claims/received' : '/claims/my';
    if (loadError) loadError.textContent = '';
    listEl.innerHTML = '<div class="skeleton" style="height:4rem"></div>';
    try {
      var res = await api.apiRequest(path);
      claims = (res && res.data) || [];
      if (countEl) countEl.textContent = claims.length + (claims.length === 1 ? ' claim' : ' claims');

      if (!claims.length) {
        listEl.innerHTML = ui.emptyState(
          isFinder ? 'No claims yet' : 'No claims submitted',
          isFinder
            ? 'When an item owner claims one of your found items, it will appear here.'
            : 'Claim a found item from its detail page to track it here.'
        );
        detailEl.innerHTML = ui.emptyState('Nothing to review', 'Select a claim to see its details.');
        selectedId = null;
        return;
      }

      listEl.innerHTML = claims.map(listRow).join('');
      Array.prototype.forEach.call(listEl.querySelectorAll('.claim-row'), function (row) {
        row.addEventListener('click', function () { loadDetail(row.getAttribute('data-id')); });
      });

      var next = claims.some(function (claim) {
        return String(claim.id) === String(selectedId);
      }) ? selectedId : claims[0].id;
      await loadDetail(next);
    } catch (error) {
      listEl.innerHTML = '<div class="alert alert-error">' + esc(error.message) + '</div>';
      if (countEl) countEl.textContent = '—';
      if (loadError) loadError.textContent = error.message;
    }
  }

  if (refreshBtn) refreshBtn.addEventListener('click', load);
  load();
})(window);
