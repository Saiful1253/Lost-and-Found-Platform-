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

  function renderLocation() {
    var locationEl = document.getElementById('detailLocation');
    var locationNote = document.getElementById('detailLocationNote');
    if (!locationEl) return;

    if (item.is_location_public && item.location_text) {
      locationEl.textContent = item.location_text;
      if (locationNote) locationNote.textContent = 'Exact location was approved for sharing by an admin.';
    } else if (item.location_text) {
      locationEl.textContent = item.location_text;
      if (locationNote) locationNote.textContent = 'Only you can see this saved area until an admin approves a location request.';
    } else {
      locationEl.textContent = 'Hidden — request access';
      if (locationNote) {
        locationNote.textContent = 'Exact area and coordinates stay hidden until an admin approves a location request.';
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
    if (!coordsEl || (!item.is_own && !item.is_location_public)) {
      hideRenderedLocation();
      return;
    }

    try {
      var res = await api.apiRequest('/items/found/' + encodeURIComponent(id) + '/location');
      if (renderVersion !== locationRenderVersion || (!item.is_own && !item.is_location_public)) return;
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

  function renderLocationRequest() {
    var requestBtn = document.getElementById('requestLocationBtn');
    if (!requestBtn) return;
    if (locationRetryTimer) {
      clearInterval(locationRetryTimer);
      locationRetryTimer = null;
    }

    var requestState = item.location_request_status;
    if (item.is_own || item.is_location_public || requestState === 'approved') {
      requestBtn.classList.add('hidden');
    } else if (requestState === 'pending') {
      requestBtn.disabled = true;
      requestBtn.textContent = 'Location request pending';
    } else if (requestState === 'rejected') {
      var retryAt = item.location_request_retry_at
        ? new Date(item.location_request_retry_at).getTime()
        : 0;
      var updateRetryButton = function () {
        var remaining = Math.ceil((retryAt - Date.now()) / 1000);
        if (remaining > 0) {
          requestBtn.disabled = true;
          requestBtn.textContent = 'Request again in ' + remaining + 's';
          return;
        }
        requestBtn.disabled = false;
        requestBtn.textContent = 'Request exact location';
        if (locationRetryTimer) {
          clearInterval(locationRetryTimer);
          locationRetryTimer = null;
        }
      };
      updateRetryButton();
      if (retryAt > Date.now()) locationRetryTimer = setInterval(updateRetryButton, 1000);
    }
  }

  function renderClaimState(claimState, isFresh) {
    var claimBtn = document.getElementById('claimBtn');
    var claimForm = document.getElementById('claimForm');
    var claimNote = document.getElementById('claimNote');

    if (item.is_own || claimState) {
      if (claimBtn) claimBtn.classList.add('hidden');
      if (claimForm) claimForm.classList.add('hidden');
    }

    if (!claimState) return;

    var messages = {
      pending: ['pill-warn', 'pending review', 'Your claim is waiting for the finder or an admin to review it.'],
      verified: ['pill-ok', 'verified', 'Your claim was verified. Coordinate the handover through notifications.'],
      rejected: ['pill-warn', 'rejected', 'Your claim was rejected. Open a dispute if you believe this is wrong.'],
      disputed: ['pill-warn', 'under dispute', 'Your claim is under dispute review by an admin.']
    };
    var detail = messages[claimState];
    if (!detail) return;

    var title = isFresh ? '<strong>Claim submitted.</strong> ' : '';
    setNote(claimNote, detail[0], detail[1], title + detail[2]);
  }

  function renderChatState(chatState) {
    var chatBtn = document.getElementById('chatBtn');
    var chatNote = document.getElementById('chatNote');

    if (chatBtn) {
      if (chatState === 'pending' || chatState === 'approved' || chatState === 'rejected') {
        chatBtn.classList.add('hidden');
      }
    }
    if (!chatNote || !chatState) return;

    if (chatState === 'pending') {
      setNote(chatNote, 'pill-warn', 'chat pending',
        'An admin is reviewing your chat request. You’ll get a notification when it is decided.');
    } else if (chatState === 'approved') {
      var convo = item.chat_conversation_id ? (' <a href="chat.html?conversation=' + encodeURIComponent(item.chat_conversation_id) + '">Open chat</a>.') : ' <a href="chat.html">Open chat</a>.';
      setNote(chatNote, 'pill-ok', 'chat approved',
        'An admin approved this chat.' + convo);
    } else if (chatState === 'rejected') {
      setNote(chatNote, 'pill-warn', 'chat declined',
        'An admin declined the chat request for this item.');
    }
  }

  function render() {
    document.title = item.title + ' — LostLink';
    document.getElementById('detailTitle').textContent = item.title;
    document.getElementById('detailCategory').textContent = item.category_name || 'Uncategorised';
    document.getElementById('detailStatus').innerHTML = statusPill(item.status);
    document.getElementById('detailDate').textContent = api.formatDate(item.date_found);
    var descEl = document.getElementById('detailDescription');
    descEl.textContent = item.description || 'No description was provided.';
    if (item.is_own && (item.private_verification_note || item.has_private_verification_doc)) {
      var privBox = document.getElementById('detailPrivateVerification');
      if (!privBox) {
        privBox = document.createElement('div');
        privBox.id = 'detailPrivateVerification';
        privBox.className = 'mt-1 muted small';
        descEl.insertAdjacentElement('afterend', privBox);
      }
      var privHtml = '<strong>Private verification (Admin &amp; you only):</strong> ';
      privHtml += item.private_verification_note ? escape(item.private_verification_note) : 'No text note.';
      if (item.has_private_verification_doc) {
        privHtml += ' <span class="pill pill-soft">Verification document attached</span>';
      }
      privBox.innerHTML = privHtml;
    }
    document.getElementById('detailPosted').textContent = 'Posted ' + api.formatDateTime(item.created_at);
    document.getElementById('detailReporter').textContent = item.is_own
      ? 'You reported this item'
      : 'Reported by a Finder';

    renderLocation();
    renderPhotos(item.photos, item.primary_photo_url);
    renderLocationRequest();
    renderClaimState(item.my_claim_status, false);

    var isOwner = session.user && session.user.role === 'item_owner';

    // Claims, chat and location requests belong to item owners; reporting your
    // own listing is also pointless. Hide the controls instead of letting the
    // request fail server-side.
    if (!isOwner || item.is_own) {
      ['requestLocationBtn', 'chatBtn', 'claimBtn', 'reportBtn'].forEach(function (controlId) {
        var el = document.getElementById(controlId);
        if (el) el.classList.add('hidden');
      });
    }

    if (isOwner && !item.is_own) {
      var chatBtn = document.getElementById('chatBtn');
      if (chatBtn) chatBtn.classList.remove('hidden');
      renderChatState(item.chat_permission_status);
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
        item.location_request_status = 'pending';
        item.location_request_retry_at = null;
        requestBtn.disabled = true;
        requestBtn.textContent = 'Location request pending';
      } catch (error) {
        ui.toast(error.message, true);
        restore();
      }
    });
  }

  /* -------- Request chat (item owners only) -------- */
  var chatBtn = document.getElementById('chatBtn');
  if (chatBtn) {
    chatBtn.addEventListener('click', async function () {
      var restore = ui.setBusy(chatBtn, 'Requesting…');
      try {
        var res = await api.apiRequest('/chat/permissions', {
          method: 'POST',
          body: { found_item_id: Number(id) }
        });
        ui.toast(res.message || 'Chat request submitted for admin approval.');
        renderChatState('pending');
      } catch (error) {
        if (/already requested/i.test(error.message)) {
          renderChatState('pending');
        } else {
          ui.toast(error.message, true);
        }
      } finally {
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
        renderClaimState('pending', true);
      } catch (error) {
        if (/already submitted/i.test(error.message)) {
          renderClaimState('pending', true);
        } else {
          validate.showError('claimError', error.message);
        }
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
