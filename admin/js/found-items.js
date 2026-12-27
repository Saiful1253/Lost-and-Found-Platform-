if (!requireAdminAuth()) {
  /* redirected to login */
} else {
  const tbody = document.getElementById('foundTableBody');
  const search = document.getElementById('foundSearch');
  const category = document.getElementById('foundCategory');
  const status = document.getElementById('foundStatus');
  const dateFrom = document.getElementById('foundDateFrom');
  const dateTo = document.getElementById('foundDateTo');
  const claimsMin = document.getElementById('foundClaimsMin');
  const claimsMax = document.getElementById('foundClaimsMax');
  const pageSize = document.getElementById('foundPageSize');
  const pageInfo = document.getElementById('foundPageInfo');
  const previous = document.getElementById('foundPrevious');
  const next = document.getElementById('foundNext');
  const exportButton = document.getElementById('foundExport');
  const detailsDialog = document.getElementById('foundDetailsDialog');
  const detailsContent = document.getElementById('foundDetailsContent');
  let rowsData = [];
  let offset = 0;
  let total = 0;
  let loadVersion = 0;
  let searchTimer;

  function getFilters(limit, pageOffset) {
    const params = new URLSearchParams();
    const values = {
      search: search.value.trim(),
      category_id: category.value,
      status: status.value,
      date_from: dateFrom.value,
      date_to: dateTo.value,
      claims_min: claimsMin.value,
      claims_max: claimsMax.value
    };
    Object.keys(values).forEach((key) => {
      if (values[key] !== '') params.set(key, values[key]);
    });
    params.set('limit', String(limit || Number(pageSize.value)));
    params.set('offset', String(pageOffset === undefined ? offset : pageOffset));
    return params;
  }

  function statusBadge(value) {
    const labels = {
      active: 'Unclaimed',
      draft: 'Pending',
      matched: 'Claimed',
      returned: 'Resolved',
      archived: 'Closed',
      removed: 'Deactivated'
    };
    const cls = ['active', 'matched', 'returned'].includes(value) ? 'pill-ok'
      : ['removed', 'draft'].includes(value) ? 'pill-warn' : '';
    return `<span class="pill ${cls}">${esc(labels[value] || value || '-')}</span>`;
  }

  function mediaUrl(url) {
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    if (url.charAt(0) === '/') return `http://localhost:5000${url}`;
    return '';
  }

  function itemCell(item) {
    const image = mediaUrl(item.primary_photo_url);
    const thumbnail = image
      ? `<img class="admin-item-thumb" src="${esc(image)}" alt="">`
      : '<span class="admin-item-thumb" aria-hidden="true"></span>';
    return `<div class="admin-item-cell">${thumbnail}<span class="cell-main">${esc(item.title)}</span></div>`;
  }

  function visibilitySelectHtml(item) {
    const presetDays = [0, 1, 3, 5, 7, 10, 14, 15, 30, 60, 90];
    const current = item.visibility_days == null ? 0 : Number(item.visibility_days);
    const optionsList = presetDays.includes(current)
      ? presetDays
      : [...presetDays, current].sort((a, b) => a - b);
    const disabled = ['returned', 'removed'].includes(item.status) ? ' disabled' : '';
    const optionsHtml = optionsList.map((days) => {
      const label = days === 0 ? 'Unlimited' : `${days} day${days === 1 ? '' : 's'}`;
      const selected = days === current ? ' selected' : '';
      return `<option value="${days}"${selected}>${label}</option>`;
    }).join('') + '<option value="custom">Custom days...</option>';

    let metaText = 'Always visible';
    if (item.status === 'archived') {
      metaText = 'Expired / Off';
    } else if (item.expires_at) {
      metaText = `Ends ${fmtDateOnly(item.expires_at)}`;
    }

    return `<div style="display:flex;flex-direction:column;gap:0.25rem;min-width:125px;">
      <select class="input-select" data-action="visibility" data-id="${item.id}" data-prev="${current}" aria-label="Catalog visibility days"${disabled}>${optionsHtml}</select>
      <span class="muted small">${esc(metaText)}</span>
    </div>`;
  }

  function rowHtml(item) {
    const claimStatusAction = ['active', 'matched'].includes(item.status)
      ? `<button type="button" class="btn btn-sm btn-outline" data-action="claim-status" data-status="${item.status === 'matched' ? 'active' : 'matched'}" data-id="${item.id}">Mark ${item.status === 'matched' ? 'unclaimed' : 'claimed'}</button>`
      : '';
    const canDeactivate = !['returned'].includes(item.status);
    const action = item.status === 'removed' || item.status === 'archived'
      ? `<button type="button" class="btn btn-sm btn-outline" data-action="activate" data-id="${item.id}">Reactivate</button>`
      : canDeactivate
        ? `<button type="button" class="btn btn-sm btn-outline" data-action="deactivate" data-id="${item.id}">Deactivate</button>`
        : '';
    return `<tr>
      <td>#${item.id}</td>
      <td>${itemCell(item)}</td>
      <td>${esc(item.category_name || 'Uncategorised')}</td>
      <td>${esc(item.finder_name || '-')}</td>
      <td>${esc(item.finder_email || '-')}</td>
      <td>${esc(item.finder_phone || '-')}</td>
      <td>${esc(fmtDateOnly(item.date_found))}</td>
      <td class="admin-location">${esc(item.location_text || '-')}</td>
      <td class="admin-description">${detailText(item.description)}</td>
      <td class="admin-description">${detailText(item.private_verification_note)}${item.has_private_verification_doc ? `<div class="mt-1"><button type="button" class="btn btn-sm btn-outline" data-action="view-verification-doc" data-id="${item.id}">View Doc</button></div>` : ''}</td>
      <td>${Number(item.claims_count) || 0}</td>
      <td>${statusBadge(item.status)}</td>
      <td>${visibilitySelectHtml(item)}</td>
      <td>${esc(fmtDate(item.created_at))}</td>
      <td><div class="actions-cell">
        <button type="button" class="btn btn-sm btn-outline" data-action="view" data-id="${item.id}">View Details</button>
        <button type="button" class="btn btn-sm btn-outline" data-action="claims" data-id="${item.id}">View Claims</button>
        ${claimStatusAction}
        ${action}
        <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${item.id}">Archive</button>
      </div></td>
    </tr>`;
  }

  function updatePagination() {
    const first = total === 0 ? 0 : offset + 1;
    const last = Math.min(offset + rowsData.length, total);
    pageInfo.textContent = total ? `Showing ${first}–${last} of ${total} found items` : 'No found items match these filters.';
    previous.disabled = offset === 0;
    next.disabled = offset + rowsData.length >= total;
  }

  function renderFoundItems() {
    tbody.innerHTML = rowsData.length
      ? rowsData.map(rowHtml).join('')
      : '<tr><td colspan="15">No found items match these filters.</td></tr>';
    updatePagination();
  }

  async function loadPageData() {
    const version = ++loadVersion;
    const params = getFilters();
    const endpoint = `/admin/found-items?${params.toString()}`;
    const warm = !!peekAdminPageCache(endpoint);
    if (!warm && !rowsData.length) {
      setApiStatus('Loading...');
      tbody.innerHTML = '<tr><td colspan="15">Loading found items…</td></tr>';
      pageInfo.textContent = 'Loading found items…';
    }
    try {
      const response = await apiRequest(endpoint);
      if (version !== loadVersion) return;
      rowsData = response.data || [];
      total = Number(response.meta && response.meta.total) || 0;
      renderFoundItems();
      setApiStatus('API Connected');
    } catch (error) {
      if (version !== loadVersion) return;
      if (!rowsData.length) {
        rowsData = []; total = 0;
        tbody.innerHTML = `<tr><td colspan="15">${esc(error.message || 'Could not load found items.')}</td></tr>`;
        updatePagination();
      }
      setApiStatus('API Error', true);
      showToast(error.message || 'Could not load found items.', true);
    }
  }
  window.loadPageData = loadPageData;
  onAdminDataChanged(loadPageData);

  async function loadCategories() {
    try {
      const response = await apiRequest('/admin/categories');
      category.innerHTML = '<option value="">All categories</option>' +
        (response.data || []).map((value) => `<option value="${esc(value.id)}">${esc(value.name)}</option>`).join('');
    } catch (error) {
      showToast(`Could not load categories: ${error.message}`, true);
    }
  }

  function detailField(label, value) {
    const displayValue = value === null || value === undefined || value === '' ? '-' : value;
    return `<div class="detail-field"><dt>${esc(label)}</dt><dd>${esc(displayValue)}</dd></div>`;
  }

  async function viewDetails(id) {
    try {
      const response = await apiRequest(`/admin/found-items/${encodeURIComponent(id)}`);
      const item = response.data;
      const photos = Array.isArray(item.photos) ? item.photos : [];
      detailsContent.innerHTML =
        `<div class="detail-photos">${photos.map((photo) => {
          const src = mediaUrl(photo.photo_url);
          return src ? `<img src="${esc(src)}" alt="${esc(photo.caption || item.title)}">` : '';
        }).join('') || '<span class="muted">No item photos.</span>'}</div>` +
        `<dl class="detail-grid">
          ${detailField('Found item ID', `#${item.id}`)}
          ${detailField('Item', item.title)}
          ${detailField('Category', item.category_name)}
          ${detailField('Finder name', item.finder_name)}
          ${detailField('Finder email', item.finder_email)}
          ${detailField('Finder phone', item.finder_phone)}
          ${detailField('Date found', fmtDateOnly(item.date_found))}
          ${detailField('Exact found location', item.location_text)}
          ${detailField('Coordinates', item.latitude == null || item.longitude == null ? '-' : `${item.latitude}, ${item.longitude}`)}
          ${detailField('Location public', item.is_location_public ? 'Yes' : 'No')}
          ${detailField('Claims count', item.claims_count)}
          ${detailField('Status', statusBadgeText(item.status))}
          ${detailField('Catalog visibility', !item.visibility_days ? 'Unlimited' : `${item.visibility_days} day(s)`)}
          ${detailField('Catalog expires at', item.expires_at ? fmtDate(item.expires_at) : 'Never')}
          ${detailField('Created at', fmtDate(item.created_at))}
          ${detailField('Updated at', fmtDate(item.updated_at))}
          ${detailField('Description', item.description)}
          ${detailField('Private verification (Admin only)', item.private_verification_note)}
        </dl>` +
        (item.has_private_verification_doc
          ? `<div class="mt-2"><button type="button" class="btn btn-sm btn-outline" data-action="view-verification-doc" data-id="${esc(item.id)}">View private verification document</button></div>`
          : '');
      detailsDialog.showModal();
    } catch (error) {
      showToast(error.message || 'Could not load found item details.', true);
    }
  }

  function statusBadgeText(value) {
    const labels = {
      active: 'Unclaimed', draft: 'Pending', matched: 'Claimed',
      returned: 'Resolved', archived: 'Closed', removed: 'Deactivated'
    };
    return labels[value] || value || '-';
  }

  function csvCell(value) {
    let text = value == null ? '' : String(value);
    if (/^[=+\-@]/.test(text.trim())) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  async function exportItems() {
    exportButton.disabled = true;
    exportButton.textContent = 'Exporting…';
    try {
      const allRows = [];
      let exportTotal = 0;
      for (let pageOffset = 0; ; pageOffset += 100) {
        const response = await apiRequest(`/admin/found-items?${getFilters(100, pageOffset).toString()}`);
        const pageRows = response.data || [];
        allRows.push(...pageRows);
        exportTotal = Number(response.meta && response.meta.total) || 0;
        if (!pageRows.length || allRows.length >= exportTotal) break;
      }
      if (!allRows.length) {
        showToast('There are no found items to export.', true);
        return;
      }
      const columns = [
        ['Found Item ID', 'id'], ['Item', 'title'], ['Category', 'category_name'], ['Finder Name', 'finder_name'],
        ['Email', 'finder_email'], ['Phone', 'finder_phone'], ['Date Found', 'date_found'],
        ['Found Location', 'location_text'], ['Description', 'description'], ['Private Verification (Admin)', 'private_verification_note'], ['Claims Count', 'claims_count'],
        ['Status', 'status'], ['Created At', 'created_at']
      ];
      const csv = '\ufeff' + [
        columns.map(([label]) => csvCell(label)).join(','),
        ...allRows.map((item) => columns.map(([, key]) =>
          csvCell(key === 'status' ? statusBadgeText(item.status) : item[key])
        ).join(','))
      ].join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `found-items-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      showToast(error.message || 'Could not export found items.', true);
    } finally {
      exportButton.disabled = false;
      exportButton.textContent = 'Export CSV';
    }
  }

  detailsContent.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action="view-verification-doc"]');
    if (button) window.openFoundVerificationDoc(button.dataset.id);
  });

  tbody.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const item = rowsData.find((value) => String(value.id) === button.dataset.id);
    if (!item) return;
    if (button.dataset.action === 'view-verification-doc') {
      window.openFoundVerificationDoc(item.id);
      return;
    }
    if (button.dataset.action === 'view') return viewDetails(item.id);
    if (button.dataset.action === 'claims') {
      window.location.href = `./claims.html?found_item_id=${encodeURIComponent(item.id)}`;
      return;
    }
    if (button.dataset.action === 'claim-status') {
      const nextStatus = button.dataset.status;
      const nextLabel = nextStatus === 'matched' ? 'claimed' : 'unclaimed';
      if (!window.confirm(`Mark found item #${item.id} as ${nextLabel}?`)) return;
      try {
        await apiRequest(`/admin/found-items/${item.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus })
        });
        showToast(`Found item #${item.id} marked ${nextLabel}.`);
        await loadPageData();
      } catch (error) {
        showToast(error.message || `Could not mark item ${nextLabel}.`, true);
      }
      return;
    }
    if (button.dataset.action === 'delete') {
      if (!window.confirm(`Archive found item #${item.id}? It will be hidden from public listings, but its claims, proofs and overview history will be kept. You can reactivate it later.`)) return;
      try {
        await apiRequest(`/admin/found-items/${item.id}`, { method: 'DELETE' });
        showToast(`Found item #${item.id} archived. History kept.`);
        if (offset > 0 && rowsData.length === 1) offset = Math.max(0, offset - Number(pageSize.value));
        await loadPageData();
      } catch (error) {
        showToast(error.message || 'Could not delete found item.', true);
      }
      return;
    }
    const nextStatus = button.dataset.action === 'activate' ? 'active' : 'removed';
    const message = nextStatus === 'removed'
      ? `Temporarily deactivate found item #${item.id}?`
      : `Reactivate found item #${item.id}?`;
    if (!window.confirm(message)) return;
    try {
      await apiRequest(`/admin/found-items/${item.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      showToast(`Found item #${item.id} status updated.`);
      await loadPageData();
    } catch (error) {
      showToast(error.message || 'Could not update found item status.', true);
    }
  });

  tbody.addEventListener('change', async (event) => {
    const select = event.target.closest('select[data-action="visibility"]');
    if (!select) return;
    const id = select.dataset.id;
    let days;
    if (select.value === 'custom') {
      const input = window.prompt('How many days should this item show in the public catalog? (Enter 0 for unlimited)', select.dataset.prev || '7');
      if (input === null) {
        select.value = select.dataset.prev || '0';
        return;
      }
      const trimmed = input.trim();
      if (!/^\d+$/.test(trimmed) || Number(trimmed) > 3650) {
        showToast('Please enter a valid number of days between 0 and 3650.', true);
        select.value = select.dataset.prev || '0';
        return;
      }
      days = Number(trimmed);
    } else {
      days = Number(select.value);
    }
    select.disabled = true;
    try {
      const res = await apiRequest(`/admin/found-items/${encodeURIComponent(id)}/visibility`, {
        method: 'PATCH',
        body: JSON.stringify({ days })
      });
      showToast((res && res.message) || `Found item #${id} catalog visibility updated.`);
      await loadPageData();
    } catch (error) {
      showToast(error.message || 'Could not update catalog visibility.', true);
      await loadPageData();
    }
  });

  detailsDialog.querySelector('[data-close-dialog]').addEventListener('click', () => detailsDialog.close());
  detailsDialog.addEventListener('click', (event) => {
    if (event.target === detailsDialog) detailsDialog.close();
  });

  [category, status, dateFrom, dateTo, claimsMin, claimsMax, pageSize].forEach((element) => {
    element.addEventListener('change', () => {
      offset = 0;
      loadPageData();
    });
  });
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      offset = 0;
      loadPageData();
    }, 250);
  });
  previous.addEventListener('click', () => {
    offset = Math.max(0, offset - Number(pageSize.value));
    loadPageData();
  });
  next.addEventListener('click', () => {
    offset += Number(pageSize.value);
    loadPageData();
  });
  exportButton.addEventListener('click', exportItems);

  loadCategories();
  loadPageData();
}
