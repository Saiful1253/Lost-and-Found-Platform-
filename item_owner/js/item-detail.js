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
  var locationRetryTimer = null;
  var locationRenderVersion = 0;
  var locationMap = null;
  var locationMarker = null;
  var locationTileLayer = null;
  var verificationFormOpen = false;

  function escape(value) { return api.escapeHtml(value); }

  function statusPill(status) {
    var map = { active: 'pill-ok', matched: 'pill-warn', returned: 'pill-soft', recovered: 'pill-soft' };
    return '<span class="pill ' + (map[status] || '') + '">' +
      escape(String(status || 'active').replace(/_/g, ' ')) + '</span>';
  }

  function setNote(noteEl, pillClass, pillLabel, message) {
    if (!noteEl) return;
    noteEl.innerHTML = '<span class="pill ' + pillClass + '">' + escape(pillLabel) + '</span>' +
      '<span>' + message + '</span>';
    noteEl.classList.remove('hidden');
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
        return '<button type="button" class="thumb-btn" data-url="' + escape(api.mediaUrl(url)) + '">' +
          '<img src="' + escape(api.mediaUrl(url)) + '" alt=""></button>';
      }).join('');
      thumbs.addEventListener('click', function (event) {
        var button = event.target.closest('.thumb-btn');
        if (button) main.src = button.getAttribute('data-url');
      });
    }
  }

  function hasLocationAccess() {
    return Boolean(item && (item.is_own || (item.can_view_location && item.my_claim_status === 'verified')));
  }

  function renderLocation() {
    var locationEl = document.getElementById('detailLocation');
    var locationNote = document.getElementById('detailLocationNote');
    if (!locationEl) return;

    if (hasLocationAccess() && item.location_text) {
      locationEl.textContent = item.location_text;
      if (locationNote) {
        locationNote.textContent = item.is_own
          ? 'Only you can see this saved area until an admin verifies an owner claim.'
          : 'Exact location unlocked after admin verified your ownership claim.';
      }
    } else {
      locationEl.textContent = 'Hidden — request access';
      if (locationNote) {
        locationNote.textContent = 'Exact area and coordinates stay hidden until an admin verifies your ownership claim.';
      }
    }
  }

  function hideRenderedLocation() {
    var coordsEl = document.getElementById('detailCoords');
    var mapWrap = document.getElementById('detailMapWrap');
    var mapMessage = document.getElementById('detailMapMessage');
    if (coordsEl) {
      coordsEl.innerHTML = '';
      coordsEl.classList.add('hidden');
    }
    if (mapWrap) mapWrap.classList.add('hidden');
    if (mapMessage) {
      mapMessage.textContent = '';
      mapMessage.classList.add('hidden');
    }
    if (locationMap) {
      locationMap.remove();
      locationMap = null;
      locationMarker = null;
      locationTileLayer = null;
    }
  }

  function showMapMessage(message) {
    var mapMessage = document.getElementById('detailMapMessage');
    if (!mapMessage) return;
    mapMessage.textContent = message;
    mapMessage.classList.remove('hidden');
  }

  function renderLocationMap(lat, lng) {
    var mapEl = document.getElementById('detailMap');
    var mapWrap = document.getElementById('detailMapWrap');
    if (!mapEl || !mapWrap) return;
    mapWrap.classList.remove('hidden');

    if (!global.L) {
      showMapMessage('The map library could not load. Use the OpenStreetMap link above.');
      return;
    }

    if (!locationMap) {
      locationMap = global.L.map(mapEl, { scrollWheelZoom: false }).setView([lat, lng], 16);
      locationTileLayer = global.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      });
      locationTileLayer.on('tileerror', function () {
        showMapMessage('OpenStreetMap tiles are temporarily unavailable. The exact coordinates remain available above.');
      });
      locationTileLayer.on('tileload', function () {
        var mapMessage = document.getElementById('detailMapMessage');
        if (mapMessage) mapMessage.classList.add('hidden');
      });
      locationTileLayer.addTo(locationMap);
      locationMarker = global.L.marker([lat, lng]).addTo(locationMap);
    } else {
      locationMap.setView([lat, lng], 16);
      locationMarker.setLatLng([lat, lng]);
    }
    global.setTimeout(function () { if (locationMap) locationMap.invalidateSize(); }, 100);
  }

  async function renderCoordinates() {
    var renderVersion = ++locationRenderVersion;
    var coordsEl = document.getElementById('detailCoords');
    if (!coordsEl || !hasLocationAccess()) {
      hideRenderedLocation();
      return;
    }

    try {
      var res = await api.apiRequest('/items/found/' + encodeURIComponent(id) + '/location');
      if (renderVersion !== locationRenderVersion || !hasLocationAccess()) return;
      var loc = (res && res.data) || {};
      if (loc.latitude == null || loc.longitude == null) {
        hideRenderedLocation();
        return;
      }
      var lat = Number(loc.latitude);
      var lng = Number(loc.longitude);
      if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        hideRenderedLocation();
        return;
      }

      var osm = 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lng +
        '#map=17/' + lat + '/' + lng;
      coordsEl.innerHTML = 'Exact pin: <strong>' + lat.toFixed(5) + ', ' + lng.toFixed(5) + '</strong> · ' +
        '<a href="' + escape(osm) + '" target="_blank" rel="noopener">Open in OpenStreetMap</a>';
      coordsEl.classList.remove('hidden');
      renderLocationMap(lat, lng);
    } catch (error) {
      if (renderVersion === locationRenderVersion) hideRenderedLocation();
    }
  }

  function renderVerificationState() {
    var requestBtn = document.getElementById('verificationRequestBtn');
    var requestForm = document.getElementById('verificationForm');
    var note = document.getElementById('verificationNote');
    if (!requestBtn || !requestForm || !note) return;
    if (locationRetryTimer) {
      clearInterval(locationRetryTimer);
      locationRetryTimer = null;
    }

    requestBtn.classList.toggle('hidden', verificationFormOpen);
    requestBtn.disabled = false;
    requestForm.classList.toggle('hidden', !verificationFormOpen);
    note.classList.add('hidden');
    if (item.is_own || session.user.role !== 'item_owner') {
      verificationFormOpen = false;
      requestBtn.classList.add('hidden');
      requestForm.classList.add('hidden');
      return;
    }

    var claimState = item.my_claim_status;
    var chatState = item.chat_permission_status;
    var locationState = item.location_request_status;
    if (claimState === 'pending' && item.my_claim_payment_status === 'payment_requested') {
      verificationFormOpen = false;
      requestBtn.classList.add('hidden');
      requestForm.classList.add('hidden');
      var payUrl = item.my_claim_payment_url || 'https://merchantdemo.sandbox.bka.sh/';
      var payAmount = 500;
      setNote(note, 'pill-warn', 'bKash Payment Required',
        'Admin verified your details. Complete bKash payment (BDT ' + escape(payAmount) + ') to finalize verification and unlock chat &amp; location.' +
        '<div class="mt-1">' +
          '<button type="button" class="btn btn-primary btn-sm" id="openBkashCheckoutBtn" style="background:#E2136E;border-color:#E2136E;">Pay with bKash</button>' +
        '</div>');
      var openBkashBtn = document.getElementById('openBkashCheckoutBtn');
      var launchSandbox = function () {
        ui.openBkashSandbox({
          claimId: item.my_claim_id,
          itemTitle: item.title,
          amount: payAmount,
          sandboxUrl: payUrl,
          onSuccess: function () { return load(); }
        });
      };
      if (openBkashBtn) openBkashBtn.addEventListener('click', launchSandbox);
      if (location.hash === '#bkash-pay') {
        history.replaceState(null, '', location.pathname + location.search);
        launchSandbox();
      }
      return;
    }
    if (claimState === 'pending' || chatState === 'pending' || locationState === 'pending') {
      verificationFormOpen = false;
      requestBtn.classList.add('hidden');
      requestForm.classList.add('hidden');
      setNote(note, 'pill-warn', 'Admin review pending',
        'Your ownership evidence, chat request, and location request are being reviewed together.');
      return;
    }
    if (claimState === 'verified') {
      verificationFormOpen = false;
      requestBtn.classList.add('hidden');
      requestForm.classList.add('hidden');
      var convo = item.chat_conversation_id
        ? ' <a href="chat.html?conversation=' + encodeURIComponent(item.chat_conversation_id) + '">Open approved chat</a>.'
        : '';
      setNote(note, 'pill-ok', 'Ownership verified',
        'Admin verified your claim and approved the combined access request.' + convo);
      return;
    }
    if (claimState === 'disputed') {
      verificationFormOpen = false;
      requestBtn.classList.add('hidden');
      requestForm.classList.add('hidden');
      setNote(note, 'pill-warn', 'Under dispute',
        'Your ownership request is under Admin dispute review.');
      return;
    }
    if (claimState === 'rejected') {
      setNote(note, 'pill-warn', 'Request declined',
        'Admin declined this ownership verification request. You can submit a new request after the 10-second cooldown.');
    }

    var defaultBtnLabel = item.chat_permission_status === 'approved' && locationState === 'approved'
      ? 'Submit ownership proof'
      : 'Claim & request access';
    requestBtn.textContent = defaultBtnLabel;

    if (claimState === 'rejected' || locationState === 'rejected' || locationState === 'expired') {
      var claimRetryAt = item.my_claim_retry_at ? new Date(item.my_claim_retry_at).getTime() : 0;
      var locRetryAt = item.location_request_retry_at ? new Date(item.location_request_retry_at).getTime() : 0;
      var retryAt = Math.max(claimRetryAt, locRetryAt);
      var updateRetryButton = function () {
        var remaining = Math.ceil((retryAt - Date.now()) / 1000);
        if (remaining > 0) {
          requestBtn.disabled = true;
          requestBtn.textContent = 'Request again in ' + remaining + 's';
        } else {
          requestBtn.disabled = false;
          requestBtn.textContent = defaultBtnLabel;
          if (locationRetryTimer) {
            clearInterval(locationRetryTimer);
            locationRetryTimer = null;
          }
        }
      };
      updateRetryButton();
      if (retryAt > Date.now()) locationRetryTimer = setInterval(updateRetryButton, 1000);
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

    renderLocation();
    renderPhotos(item.photos, item.primary_photo_url);
    renderVerificationState();

    var isOwner = session.user && session.user.role === 'item_owner';

    // Claims, chat and location requests belong to item owners; reporting your
    // own listing is also pointless. Hide the controls instead of letting the
    // request fail server-side.
    if (!isOwner || item.is_own) {
      ['verificationRequestBtn', 'reportBtn'].forEach(function (controlId) {
        var el = document.getElementById(controlId);
        if (el) el.classList.add('hidden');
      });
    }

    renderCoordinates();

    if (item.status !== 'active') {
      var actions = document.getElementById('detailActions');
      if (actions) {
        actions.innerHTML = '<p class="muted small">This listing is ' + escape(item.status) +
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

  /* -------- Combined ownership verification request -------- */
  var verificationBtn = document.getElementById('verificationRequestBtn');
  var verificationForm = document.getElementById('verificationForm');
  if (verificationBtn && verificationForm) {
    verificationBtn.addEventListener('click', function () {
      verificationFormOpen = true;
      renderVerificationState();
      var statement = document.getElementById('verificationStatement');
      if (statement) statement.focus();
    });

    verificationForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var statement = validate.text(document.getElementById('verificationStatement').value);
      var reason = validate.text(document.getElementById('verificationReason').value);
      var proofInput = document.getElementById('verificationProof');
      var proofDescription = validate.text(document.getElementById('verificationProofDescription').value);
      if (statement.length < 15) {
        return validate.showError('verificationError', 'Describe unique ownership details in at least 15 characters.');
      }
      if (!proofInput.files || !proofInput.files.length) {
        return validate.showError('verificationError', 'Upload an ownership evidence file before submitting.');
      }
      if (!proofDescription) {
        return validate.showError('verificationError', 'Describe the uploaded document before submitting.');
      }
      if (!reason) {
        return validate.showError('verificationError', 'Explain why you need chat and location access.');
      }

      var formData = new FormData();
      formData.append('statement', statement);
      formData.append('reason', reason);
      formData.append('proof_description', proofDescription);
      formData.append('proof', proofInput.files[0]);
      var button = document.getElementById('verificationSubmitBtn');
      var restore = ui.setBusy(button, 'Submitting…');
      try {
        var res = await api.apiRequest('/items/found/' + encodeURIComponent(id) + '/verification-request', {
          method: 'POST',
          body: formData
        });
        ui.toast(res.message || 'Combined request submitted for Admin review.');
        verificationFormOpen = false;
        item.my_claim_status = 'pending';
        item.my_claim_retry_at = null;
        item.chat_permission_status = item.chat_permission_status === 'approved' ? 'approved' : 'pending';
        item.location_request_status = item.location_request_status === 'approved'
          ? 'approved'
          : 'pending';
        item.location_request_retry_at = null;
        verificationForm.reset();
        verificationForm.classList.add('hidden');
        renderVerificationState();
      } catch (error) {
        validate.showError('verificationError', error.message);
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
        reportBtn.disabled = true;
        reportBtn.textContent = 'Report received';
      } catch (error) {
        validate.showError('reportError', error.message);
      } finally {
        restore();
      }
    });
  }

  api.onDataChanged(load);
  load();
})(window);
