/* LostLink panel — create/edit a found item or lost report (with map picker). */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var LLAuth = global.LLAuth;
  var ui = global.LLUI;
  var validate = global.LLValidate;
  var panel = global.LL_PANEL || {};

  var session = LLAuth.requireRole([panel.role]);
  if (!session) return;

  var params = new URLSearchParams(location.search);
  var editId = params.get('id');
  var isEdit = !!editId;

  var apiPath = '/items/' + panel.itemKind; // /items/found or /items/lost
  var form = document.getElementById('postForm');
  if (!form) return;

  var titleEl = document.getElementById('postTitle');
  var categoryEl = document.getElementById('postCategory');
  var descriptionEl = document.getElementById('postDescription');
  var privateNoteEl = document.getElementById('postPrivateNote');
  var dateEl = document.getElementById('postDate');
  var locationEl = document.getElementById('postLocationText');
  var latEl = document.getElementById('postLat');
  var lngEl = document.getElementById('postLng');
  var photoEl = document.getElementById('postPhoto');
  var photoField = document.getElementById('photoField');
  var photoPreview = document.getElementById('photoPreview');
  var photoPreviewGrid = document.getElementById('photoPreviewGrid');
  var verificationDocEl = document.getElementById('postVerificationDoc');
  var verificationDocField = document.getElementById('verificationDocField');
  var errorEl = document.getElementById('postError');
  var submitBtn = document.getElementById('postBtn');
  var headingEl = document.getElementById('postHeading');
  var subEl = document.getElementById('postSub');
  var cancelBtn = document.getElementById('cancelPostBtn');
  var currentPhoto = document.getElementById('currentPhoto');
  var picker = null;

  var noun = panel.itemKind === 'found' ? 'found item' : 'lost report';
  var Noun = panel.itemKind === 'found' ? 'Found item' : 'Lost report';

  if (isEdit) {
    if (headingEl) headingEl.textContent = 'Edit ' + noun;
    if (subEl) subEl.textContent = 'Update the details below. You can change the pin on the map.';
    if (submitBtn) submitBtn.textContent = 'Save changes';
    if (photoField) photoField.classList.add('hidden');
    if (verificationDocField) verificationDocField.classList.add('hidden');
    if (cancelBtn) cancelBtn.classList.remove('hidden');
  } else {
    if (headingEl) headingEl.textContent = panel.itemKind === 'found' ? 'Report a found item' : 'Report a lost item';
    if (subEl) {
      subEl.textContent = panel.itemKind === 'found'
        ? 'Tell us what you found. Exact coordinates stay private until an admin approves a location request.'
        : 'Tell us what you lost. Your report is used to match you with found items.';
    }
    if (cancelBtn) cancelBtn.classList.add('hidden');
  }

  if (cancelBtn) {
    cancelBtn.addEventListener('click', function (event) {
      event.preventDefault();
      location.href = panel.myPage;
    });
  }

  function fillCategories(categories, selectedId) {
    var options = '<option value="">Select a category</option>';
    categories.forEach(function (category) {
      options += '<option value="' + api.escapeHtml(category.id) + '"' +
        (String(category.id) === String(selectedId) ? ' selected' : '') + '>' +
        api.escapeHtml(category.name) + '</option>';
    });
    categoryEl.innerHTML = options;
  }

  async function loadCategories(selectedId) {
    var selected = selectedId === undefined ? categoryEl.value : selectedId;
    try {
      var res = await api.apiRequest('/categories');
      var categories = (res && res.data) || [];
      fillCategories(categories, selected);
      if (selected && !categories.some(function (category) {
        return String(category.id) === String(selected);
      })) {
        ui.toast('The selected category is no longer active. Choose another category if needed.', true);
      }
    } catch (error) {
      ui.toast('Could not load categories: ' + error.message, true);
    }
  }

  async function loadForm() {
    await loadCategories('');

    if (!isEdit) {
      if (dateEl && !dateEl.value) {
        dateEl.value = new Date().toISOString().split('T')[0];
      }
      setPicker();
      return;
    }

    try {
      var mine = await api.apiRequest(apiPath + '/mine');
      var item = (mine.data || []).filter(function (row) { return String(row.id) === String(editId); })[0];
      if (!item) {
        ui.toast('That ' + noun + ' could not be found.', true);
        location.href = panel.myPage;
        return;
      }
      if (!['active', 'matched'].includes(item.status)) {
        ui.toast('This ' + noun + ' can no longer be edited.', true);
        location.href = panel.myPage;
        return;
      }

      titleEl.value = item.title || '';
      descriptionEl.value = item.description || '';
      if (privateNoteEl) privateNoteEl.value = item.private_verification_note || '';
      locationEl.value = item.location_text || '';
      if (dateEl) {
        var rawDate = item[panel.dateField];
        dateEl.value = rawDate ? String(rawDate).slice(0, 10) : '';
      }
      await loadCategories(item.category_id);

      if (currentPhoto && item.primary_photo_url) {
        currentPhoto.src = api.mediaUrl(item.primary_photo_url);
        currentPhoto.classList.remove('hidden');
      }

      if (item.latitude && item.longitude) {
        latEl.value = item.latitude;
        lngEl.value = item.longitude;
      }
      setPicker();
    } catch (error) {
      ui.toast(error.message, true);
    }
  }

  function setPicker() {
    if (!global.LLMap) return;
    picker = LLMap.createPicker({
      mapId: 'locationMap',
      latInput: 'postLat',
      lngInput: 'postLng',
      hintId: 'mapHint',
      locationInput: 'postLocationText'
    });

    var useBtn = document.getElementById('useMyLocation');
    if (useBtn && picker) {
      useBtn.addEventListener('click', function () { picker.useMyLocation(useBtn); });
    }
    var clearBtn = document.getElementById('clearLocation');
    if (clearBtn && picker) {
      clearBtn.addEventListener('click', function () { picker.clear(); });
    }
    var hint = document.getElementById('mapHint');
    if (hint && !latEl.value) hint.textContent = 'No pin selected yet. Click the map to drop a pin.';
  }

  if (photoEl) {
    photoEl.addEventListener('change', function () {
      var files = Array.prototype.slice.call(photoEl.files || []);
      if (photoPreviewGrid) photoPreviewGrid.innerHTML = '';
      if (photoPreviewGrid) photoPreviewGrid.classList.add('hidden');
      if (photoPreview) photoPreview.classList.add('hidden');
      if (!files.length) return;
      if (files.length > 5) {
        ui.toast('You can upload up to 5 photos.', true);
        photoEl.value = '';
        return;
      }
      for (var i = 0; i < files.length; i += 1) {
        var file = files[i];
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
          ui.toast('Please choose JPG, PNG or WEBP images only.', true);
          photoEl.value = '';
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          ui.toast('Each photo must be 5 MB or smaller.', true);
          photoEl.value = '';
          return;
        }
      }
      if (photoPreviewGrid) {
        files.forEach(function (f) {
          var img = document.createElement('img');
          img.src = URL.createObjectURL(f);
          img.alt = 'Selected photo preview';
          img.style.cssText = 'height:120px;width:120px;object-fit:cover;border-radius:10px;border:1px solid var(--border);margin-right:0.5rem;margin-bottom:0.5rem;';
          photoPreviewGrid.appendChild(img);
        });
        photoPreviewGrid.classList.remove('hidden');
      } else if (photoPreview) {
        photoPreview.src = URL.createObjectURL(files[0]);
        photoPreview.classList.remove('hidden');
      }
    });
  }

  if (verificationDocEl) {
    verificationDocEl.addEventListener('change', function () {
      var file = verificationDocEl.files && verificationDocEl.files[0];
      if (!file) return;
      if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) {
        ui.toast('Verification document must be a JPG, PNG, WEBP or PDF file.', true);
        verificationDocEl.value = '';
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        ui.toast('The verification document must be 5 MB or smaller.', true);
        verificationDocEl.value = '';
      }
    });
  }

  function readPayload() {
    var latitude = latEl && latEl.value ? Number(latEl.value) : null;
    var longitude = lngEl && lngEl.value ? Number(lngEl.value) : null;
    var payload = {
      title: titleEl.value.trim(),
      category_id: categoryEl.value || null,
      description: descriptionEl.value.trim(),
      location_text: locationEl.value.trim()
    };
    if (privateNoteEl) {
      payload.private_verification_note = privateNoteEl.value.trim();
    }
    payload[panel.dateField] = dateEl && dateEl.value ? dateEl.value : null;
    payload.latitude = latitude;
    payload.longitude = longitude;
    return payload;
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    errorEl.textContent = '';

    var payload = readPayload();
    if (payload.title.length < 3) return validate.showError('postError', 'Title must be at least 3 characters.');
    if (payload.date) {
      var dateProblem = validate.dateNotFuture(payload.date);
      if (dateProblem) return validate.showError('postError', dateProblem);
    }
    if ((payload.latitude === null) !== (payload.longitude === null)) {
      return validate.showError('postError', 'Pick a location on the map or clear both coordinates.');
    }
    if (payload.latitude !== null && (isNaN(payload.latitude) || isNaN(payload.longitude))) {
      return validate.showError('postError', 'Map coordinates are not valid. Drop the pin again.');
    }

    var restore = ui.setBusy(submitBtn, isEdit ? 'Saving…' : 'Publishing…');
    try {
      if (isEdit) {
        var updateRes = await api.apiRequest(apiPath + '/' + editId, {
          method: 'PUT',
          body: payload
        });
        ui.toast(updateRes.message || (Noun + ' updated.'));
      } else {
        var formData = new FormData();
        Object.keys(payload).forEach(function (key) {
          if (payload[key] !== null && payload[key] !== undefined && payload[key] !== '') {
            formData.append(key, payload[key]);
          }
        });
        if (photoEl && photoEl.files && photoEl.files.length) {
          Array.prototype.forEach.call(photoEl.files, function (file) {
            formData.append('photo', file);
          });
        }
        if (verificationDocEl && verificationDocEl.files && verificationDocEl.files[0]) {
          formData.append('verification_doc', verificationDocEl.files[0]);
        }
        var createRes = await api.apiRequest(apiPath, { method: 'POST', body: formData });
        ui.toast(createRes.message || (Noun + ' published.'));
      }
      setTimeout(function () { location.href = panel.myPage; }, 500);
    } catch (error) {
      validate.showError('postError', error.message);
    } finally {
      restore();
    }
  });

  api.onDataChanged(function () { return loadCategories(); });
  loadForm();
})(window);
