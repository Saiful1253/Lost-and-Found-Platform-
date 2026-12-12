/* LostLink panel — gated found-item detail page. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var LLAuth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};
  var validate = global.LLValidate;

  var session = LLAuth.requireRole(); // any signed-in finder or item owner
  if (!session) return;

  var id = new URLSearchParams(location.search).get('id');
  var content = document.getElementById('detailContent');
  var loadingEl = document.getElementById('detailLoading');
  var errorEl = document.getElementById('detailError');
  var item = null;

  function statusPill(status) {
    var map = { active: 'pill-ok', matched: 'pill-warn', returned: 'pill-soft', recovered: 'pill-soft' };
    return '<span class="pill ' + (map[status] || '') + '">' +
      api.escapeHtml(String(status || 'active').replace(/_/g, ' ')) + '</span>';
  }

  function showError(message) {
    if (loadingEl) loadingEl.classList.add('hidden');
    if (content) content.classList.add('hidden');
    if (errorEl) {
      errorEl.classList.remove('hidden');
      errorEl.innerHTML = ui.emptyState('Item unavailable', message) +
        '<div style="text-align:center"><a class="btn btn-outline" href="index.html">Back to browse</a></div>';
    }
  }

  function renderPhotos(photos, fallback) {
    var main = document.getElementById('detailPhoto');
    var thumbs = document.getElementById('detailThumbs');
    var list = (photos || []).map(function (p) { return p.photo_url; });
    if (!list.length && fallback) list = [fallback];

    if (!list.length) {
      main.outerHTML = '<div class="detail-media placeholder" id="detailPhoto" aria-hidden="true">&#128247;</div>';
      return;
    }

    main.src = api.mediaUrl(list[0]);
    main.alt = item.title;

    if (thumbs) {
      thumbs.innerHTML = list.map(function (url) {
        return '<button type="button" class="thumb-btn" data-url="' + api.escapeHtml(api.mediaUrl(url)) + '">' +
          '<img src="' + api.escapeHtml(api.mediaUrl(url)) + '" alt=""></button>';
      }).join('');
      thumbs.addEventListener('click', function (event) {
        var button = event.target.closest('.thumb-btn');
        if (button) main.src = button.getAttribute('data-url');
      });
    }
  }

  function render() {
    document.title = item.title + ' — LostLink';
    document.getElementById('detailTitle').textContent = item.title;
    document.getElementById('detailCategory').textContent = item.category_name || 'Uncategorised';
    document.getElementById('detailStatus').innerHTML = statusPill(item.status);
    document.getElementById('detailDate').textContent = api.formatDate(item.date_found);
    document.getElementById('detailDescription').textContent = item.description || 'No description was provided.';
    document.getElementById('detailPosted').textContent = 'Posted ' + api.formatDateTime(item.created_at);
    document.getElementById('detailReporter').textContent = item.is_own
      ? 'You reported this item'
      : 'Reported by a Finder';

    var locationEl = document.getElementById('detailLocation');
    var locationNote = document.getElementById('detailLocationNote');
    if (item.is_location_public && item.location_text) {
      locationEl.textContent = item.location_text;
      if (locationNote) locationNote.textContent = 'Exact location was approved for sharing by an admin.';
    } else {
      locationEl.textContent = item.location_text || 'Hidden — request access';
      if (locationNote) {
        locationNote.textContent = 'Exact area and coordinates stay hidden until an admin approves a location request.';
      }
    }

    renderPhotos(item.photos, item.primary_photo_url);

    var requestBtn = document.getElementById('requestLocationBtn');
    if (requestBtn && (item.is_own || item.is_location_public)) requestBtn.classList.add('hidden');

    var claimBtn = document.getElementById('claimBtn');
    if (claimBtn && item.is_own) claimBtn.classList.add('hidden');

    if (item.status !== 'active') {
      var actions = document.getElementById('detailActions');
      if (actions) {
        actions.innerHTML = '<p class="muted small">This listing is ' + api.escapeHtml(item.status) +
          ', so new claims and requests are closed.</p>';
      }
    }

    if (loadingEl) loadingEl.classList.add('hidden');
    if (content) content.classList.remove('hidden');
  }

  async function load() {
    if (!id || !/^\d+$/.test(id)) {
      return showError('The item link is missing a valid id.');
    }
    try {
      var res = await api.apiRequest('/items/found/' + encodeURIComponent(id));
      item = res.data;
      render();
    } catch (error) {
      showError(error.message);
    }
  }

  /* -------- Request exact location -------- */
  var requestBtn = document.getElementById('requestLocationBtn');
  if (requestBtn) {
    requestBtn.addEventListener('click', async function () {
      var reason = prompt('Why do you need the exact location? (optional)') || '';
      var restore = ui.setBusy(requestBtn, 'Requesting…');
      try {
        var res = await api.apiRequest('/items/' + encodeURIComponent(id) + '/request-location', {
          method: 'POST',
          body: { reason: reason }
        });
        ui.toast(res.message || 'Location request submitted.');
        requestBtn.classList.add('hidden');
      } catch (error) {
        ui.toast(error.message, true);
        restore();
      }
    });
  }

  /* -------- Submit claim -------- */
  var claimBtn = document.getElementById('claimBtn');
  var claimForm = document.getElementById('claimForm');
  if (claimBtn && claimForm) {
    claimBtn.addEventListener('click', function () {
      claimForm.classList.toggle('hidden');
      var statement = document.getElementById('claimStatement');
      if (statement) statement.focus();
    });

    claimForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var statement = validate.text(document.getElementById('claimStatement').value);
      if (statement.length < 15) {
        return validate.showError('claimError', 'Describe the item in at least 15 characters so the finder can verify you.');
      }
      var button = document.getElementById('claimSubmitBtn');
      var restore = ui.setBusy(button, 'Submitting…');
      try {
        var res = await api.apiRequest('/claims', {
          method: 'POST',
          body: { found_item_id: Number(id), statement: statement }
        });
        ui.toast(res.message || 'Claim submitted.');
        claimForm.reset();
        claimForm.classList.add('hidden');
      } catch (error) {
        validate.showError('claimError', error.message);
      } finally {
        restore();
      }
    });
  }

  /* -------- Report listing -------- */
  var reportBtn = document.getElementById('reportBtn');
  var reportForm = document.getElementById('reportForm');
  if (reportBtn && reportForm) {
    reportBtn.addEventListener('click', function () { reportForm.classList.toggle('hidden'); });

    reportForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var reason = document.getElementById('reportReason').value;
      var details = validate.text(document.getElementById('reportDetails').value);
      if (!reason) return validate.showError('reportError', 'Choose a reason.');
      var button = document.getElementById('reportSubmitBtn');
      var restore = ui.setBusy(button, 'Sending…');
      try {
        var res = await api.apiRequest('/reports', {
          method: 'POST',
          body: { target_type: 'found_item', target_id: Number(id), reason: reason, details: details || null }
        });
        ui.toast(res.message || 'Report submitted.');
        reportForm.reset();
        reportForm.classList.add('hidden');
      } catch (error) {
        validate.showError('reportError', error.message);
      } finally {
        restore();
      }
    });
  }

  load();
})(window);
