if (!requireAdminAuth()) {
  /* redirected to login */
} else {
  const tbody = document.getElementById('lostTableBody');
  const search = document.getElementById('lostSearch');
  const category = document.getElementById('lostCategory');
  const status = document.getElementById('lostStatus');
  const dateFrom = document.getElementById('lostDateFrom');
  const dateTo = document.getElementById('lostDateTo');
  const pageSize = document.getElementById('lostPageSize');
  const pageInfo = document.getElementById('lostPageInfo');
  const previous = document.getElementById('lostPrevious');
  const next = document.getElementById('lostNext');
  const exportButton = document.getElementById('lostExport');
  const detailsDialog = document.getElementById('lostDetailsDialog');
  const detailsContent = document.getElementById('lostDetailsContent');
  const notifyDialog = document.getElementById('notifyOwnerDialog');
  const notifyForm = document.getElementById('notifyOwnerForm');
  const notifySummary = document.getElementById('notifyReportSummary');
  const notifyFoundItemId = document.getElementById('notifyFoundItemId');
  const notifyMessage = document.getElementById('notifyMessage');
  const notifyMarkMatched = document.getElementById('notifyMarkMatched');
  const notifySubmitBtn = document.getElementById('notifySubmitBtn');
  let notifyReportId = null;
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
      date_to: dateTo.value
    };
    Object.keys(values).forEach((key) => {
      if (values[key]) params.set(key, values[key]);
    });
    params.set('limit', String(limit || Number(pageSize.value)));
    params.set('offset', String(pageOffset === undefined ? offset : pageOffset));
    return params;
  }

  function statusBadge(value) {
    const labels = {
      active: 'Active',
      recovered: 'Recovered',
      archived: 'Closed',
      removed: 'Deactivated',
      draft: 'Pending',
      matched: 'Potential match',
      returned: 'Resolved'
    };
    const cls = ['active', 'recovered'].includes(value) ? 'pill-ok'
      : ['removed', 'matched', 'draft'].includes(value) ? 'pill-warn' : '';
    return `<span class="pill ${cls}">${esc(labels[value] || value || '-')}</span>`;
  }

  function mediaUrl(url) {
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    if (url.charAt(0) === '/') return `http://localhost:5000${url}`;
    return '';
  }

  function itemCell(report) {
    const image = mediaUrl(report.primary_photo_url);
    const thumbnail = image
      ? `<img class="admin-item-thumb" src="${esc(image)}" alt="">`
      : '<span class="admin-item-thumb" aria-hidden="true"></span>';
    return `<div class="admin-item-cell">${thumbnail}<span class="cell-main">${esc(report.title)}</span></div>`;
  }

  function rowHtml(report) {
    const canNotify = !['recovered', 'returned', 'removed'].includes(report.status);
    const notifyBtn = canNotify
      ? `<button type="button" class="btn btn-sm btn-primary" data-action="notify" data-id="${report.id}">Notify Owner</button>`
      : '';
    const canDeactivate = !['recovered', 'returned'].includes(report.status);
    const action = report.status === 'removed' || report.status === 'archived'
      ? `<button type="button" class="btn btn-sm btn-outline" data-action="activate" data-id="${report.id}">Reactivate</button>`
      : canDeactivate
        ? `<button type="button" class="btn btn-sm btn-outline" data-action="deactivate" data-id="${report.id}">Deactivate</button>`
        : '';
    return `<tr>
      <td>#${report.id}</td>
      <td>${itemCell(report)}</td>
      <td>${esc(report.category_name || 'Uncategorised')}</td>
      <td>${esc(report.owner_name || '-')}</td>
      <td>${esc(report.owner_email || '-')}</td>
      <td>${esc(report.owner_phone || '-')}</td>
      <td>${esc(fmtDateOnly(report.date_lost))}</td>
      <td class="admin-location">${esc(report.location_text || '-')}</td>
      <td class="admin-description">${detailText(report.description)}</td>
      <td>${statusBadge(report.status)}</td>
      <td>${esc(fmtDate(report.created_at))}</td>
      <td><div class="actions-cell">
        <button type="button" class="btn btn-sm btn-outline" data-action="view" data-id="${report.id}">View Details</button>
        ${notifyBtn}
        ${action}
        <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${report.id}">Archive</button>
      </div></td>
    </tr>`;
  }

  function updatePagination() {
    const first = total === 0 ? 0 : offset + 1;
    const last = Math.min(offset + rowsData.length, total);
    pageInfo.textContent = total ? `Showing ${first}–${last} of ${total} reports` : 'No lost reports match these filters.';
    previous.disabled = offset === 0;
    next.disabled = offset + rowsData.length >= total;
  }

  function renderLostReports() {
    tbody.innerHTML = rowsData.length
      ? rowsData.map(rowHtml).join('')
      : '<tr><td colspan="12">No lost reports match these filters.</td></tr>';
    updatePagination();
  }

  async function loadPageData() {
    const version = ++loadVersion;
    const params = getFilters();
    const endpoint = `/admin/lost-reports?${params.toString()}`;
    const warm = !!peekAdminPageCache(endpoint);
    if (!warm && !rowsData.length) {
      setApiStatus('Loading...');
      tbody.innerHTML = '<tr><td colspan="12">Loading reports…</td></tr>';
      pageInfo.textContent = 'Loading reports…';
    }
    try {
      const response = await apiRequest(endpoint);
      if (version !== loadVersion) return;
      rowsData = response.data || [];
      total = Number(response.meta && response.meta.total) || 0;
      renderLostReports();
      setApiStatus('API Connected');
    } catch (error) {
      if (version !== loadVersion) return;
      if (!rowsData.length) {
        rowsData = []; total = 0;
        tbody.innerHTML = `<tr><td colspan="12">${esc(error.message || 'Could not load reports.')}</td></tr>`;
        updatePagination();
      }
      setApiStatus('API Error', true);
      showToast(error.message || 'Could not load lost reports.', true);
    }
  }
  window.loadPageData = loadPageData;
  onAdminDataChanged(loadPageData);

  async function loadCategories() {
    try {
      const response = await apiRequest('/admin/categories');
      category.innerHTML = '<option value="">All categories</option>' +
        (response.data || []).map((item) => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');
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
      const response = await apiRequest(`/admin/lost-reports/${encodeURIComponent(id)}`);
      const report = response.data;
      const photos = Array.isArray(report.photos) ? report.photos : [];
      detailsContent.innerHTML =
        `<div class="detail-photos">${photos.map((photo) => {
          const src = mediaUrl(photo.photo_url);
          return src ? `<img src="${esc(src)}" alt="${esc(photo.caption || report.title)}">` : '';
        }).join('') || '<span class="muted">No item photos.</span>'}</div>` +
        `<dl class="detail-grid">
          ${detailField('Report ID', `#${report.id}`)}
          ${detailField('Item', report.title)}
          ${detailField('Category', report.category_name)}
          ${detailField('Owner name', report.owner_name)}
          ${detailField('Owner email', report.owner_email)}
          ${detailField('Owner phone', report.owner_phone)}
          ${detailField('Date lost', fmtDateOnly(report.date_lost))}
          ${detailField('Exact lost location', report.location_text)}
          ${detailField('Coordinates', report.latitude == null || report.longitude == null ? '-' : `${report.latitude}, ${report.longitude}`)}
          ${detailField('Status', report.status)}
          ${detailField('Created at', fmtDate(report.created_at))}
          ${detailField('Updated at', fmtDate(report.updated_at))}
          ${detailField('Description', report.description)}
        </dl>`;
      detailsDialog.showModal();
    } catch (error) {
      showToast(error.message || 'Could not load report details.', true);
    }
  }

  function csvCell(value) {
    let text = value == null ? '' : String(value);
    if (/^[=+\-@]/.test(text.trim())) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  async function exportReports() {
    exportButton.disabled = true;
    exportButton.textContent = 'Exporting…';
    try {
      const allRows = [];
      let exportTotal = 0;
      for (let pageOffset = 0; ; pageOffset += 100) {
        const response = await apiRequest(`/admin/lost-reports?${getFilters(100, pageOffset).toString()}`);
        const pageRows = response.data || [];
        allRows.push(...pageRows);
        exportTotal = Number(response.meta && response.meta.total) || 0;
        if (!pageRows.length || allRows.length >= exportTotal) break;
      }
      if (!allRows.length) {
        showToast('There are no reports to export.', true);
        return;
      }
      const columns = [
        ['Report ID', 'id'], ['Item', 'title'], ['Category', 'category_name'], ['Owner Name', 'owner_name'],
        ['Email', 'owner_email'], ['Phone', 'owner_phone'], ['Date Lost', 'date_lost'],
        ['Lost Location', 'location_text'], ['Description', 'description'], ['Status', 'status'], ['Created At', 'created_at']
      ];
      const csv = '\ufeff' + [
        columns.map(([label]) => csvCell(label)).join(','),
        ...allRows.map((report) => columns.map(([, key]) => csvCell(report[key])).join(','))
      ].join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `lost-reports-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      showToast(error.message || 'Could not export reports.', true);
    } finally {
      exportButton.disabled = false;
      exportButton.textContent = 'Export CSV';
    }
  }

  tbody.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const report = rowsData.find((item) => String(item.id) === button.dataset.id);
    if (!report) return;
    if (button.dataset.action === 'view') return viewDetails(report.id);
    if (button.dataset.action === 'notify') {
      notifyReportId = report.id;
      notifySummary.textContent = `Report #${report.id}: ${report.title} (Owner: ${report.owner_name || report.owner_email || 'Unknown'})`;
      notifyFoundItemId.value = '';
      notifyMessage.value = `Good news! We found an item that may match your lost report "${report.title}". Please check the Found Items catalog or contact us to verify ownership.`;
      notifyMarkMatched.checked = true;
      notifyDialog.showModal();
      return;
    }
    if (button.dataset.action === 'delete') {
      if (!window.confirm(`Archive lost report #${report.id}? It will be hidden from public listings, but its records and overview history will be kept. You can reactivate it later.`)) return;
      try {
        await apiRequest(`/admin/lost-reports/${report.id}`, { method: 'DELETE' });
        showToast(`Lost report #${report.id} archived. History kept.`);
        if (offset > 0 && rowsData.length === 1) offset = Math.max(0, offset - Number(pageSize.value));
        await loadPageData();
      } catch (error) {
        showToast(error.message || 'Could not delete report.', true);
      }
      return;
    }
    const nextStatus = button.dataset.action === 'activate' ? 'active' : 'removed';
    const message = nextStatus === 'removed'
      ? `Temporarily deactivate lost report #${report.id}?`
      : `Reactivate lost report #${report.id}?`;
    if (!window.confirm(message)) return;
    try {
      await apiRequest(`/admin/lost-reports/${report.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      showToast(`Lost report #${report.id} status updated.`);
      await loadPageData();
    } catch (error) {
      showToast(error.message || 'Could not update report status.', true);
    }
  });

  detailsDialog.querySelector('[data-close-dialog]').addEventListener('click', () => detailsDialog.close());
  detailsDialog.addEventListener('click', (event) => {
    if (event.target === detailsDialog) detailsDialog.close();
  });

  if (notifyDialog) {
    notifyDialog.querySelectorAll('[data-close-notify]').forEach((btn) => {
      btn.addEventListener('click', () => notifyDialog.close());
    });
    notifyDialog.addEventListener('click', (event) => {
      if (event.target === notifyDialog) notifyDialog.close();
    });
    notifyForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!notifyReportId) return;
      notifySubmitBtn.disabled = true;
      notifySubmitBtn.textContent = 'Sending…';
      try {
        const payload = {
          message: notifyMessage.value.trim(),
          mark_matched: notifyMarkMatched.checked
        };
        const rawFoundId = notifyFoundItemId.value.trim();
        if (rawFoundId) payload.found_item_id = Number(rawFoundId);
        const res = await apiRequest(`/admin/lost-reports/${encodeURIComponent(notifyReportId)}/notify-owner`, {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        notifyDialog.close();
        showToast((res && res.message) || 'Owner notified.');
        await loadPageData();
      } catch (error) {
        showToast(error.message || 'Could not notify owner.', true);
      } finally {
        notifySubmitBtn.disabled = false;
        notifySubmitBtn.textContent = 'Send Notification';
      }
    });
  }

  [category, status, dateFrom, dateTo, pageSize].forEach((element) => {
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
  exportButton.addEventListener('click', exportReports);

  loadCategories();
  loadPageData();
}
