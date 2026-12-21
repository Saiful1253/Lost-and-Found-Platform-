/* LostLink panel — my posts list with edit / status / delete actions. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var LLAuth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};

  var session = LLAuth.requireRole([panel.role]);
  if (!session) return;

  var apiPath = '/items/' + panel.itemKind;
  var tbody = document.getElementById('myItemsBody');
  var emptyEl = document.getElementById('myItemsEmpty');
  var errorEl = document.getElementById('myItemsError');
  var countEl = document.getElementById('myItemsCount');
  if (!tbody) return;

  var noun = panel.itemKind === 'found' ? 'found item' : 'lost report';
  var closeStatus = panel.itemKind === 'found' ? 'returned' : 'recovered';
  var closeLabel = panel.itemKind === 'found' ? 'Confirm handover' : 'Mark recovered';
  var isFinder = panel.itemKind === 'found';
  var colCount = isFinder ? 5 : 4;

  function statusPill(status) {
    var map = { active: 'pill-ok', matched: 'pill-warn', returned: 'pill-soft', recovered: 'pill-soft', removed: 'pill-warn', archived: 'pill-soft' };
    var labels = { active: 'Active', matched: 'Potential match', returned: 'Resolved', recovered: 'Recovered', removed: 'Deactivated', archived: 'Archived' };
    return '<span class="pill ' + (map[status] || '') + '">' +
      api.escapeHtml(labels[status] || String(status || 'active').replace(/_/g, ' ')) + '</span>';
  }

  function rowHtml(item) {
    var photo = item.primary_photo_url
      ? '<img class="thumb" src="' + api.escapeHtml(api.mediaUrl(item.primary_photo_url)) + '" alt="">'
      : '<span class="thumb" style="display:inline-flex;align-items:center;justify-content:center">&#128247;</span>';

    var date = api.formatDate(item[panel.dateField]);
    var actions = '<div class="row-actions">';
    if (['active', 'matched'].includes(item.status)) {
      actions += '<button type="button" class="btn btn-outline btn-sm" data-action="edit" data-id="' + item.id + '">Edit</button>';
      actions += '<button type="button" class="btn btn-success btn-sm" data-action="close" data-id="' + item.id + '">' + closeLabel + '</button>';
    }
    if (isFinder) {
      actions += '<button type="button" class="btn btn-ghost btn-sm" data-action="view" data-id="' + item.id + '">View</button>';
    }
    if (item.status !== 'removed') {
      actions += '<button type="button" class="btn btn-danger btn-sm" data-action="delete" data-id="' + item.id + '">Delete</button>';
    }
    actions += '</div>';

    return '<tr>' +
      '<td><div style="display:flex;gap:0.7rem;align-items:center">' + photo +
        '<div><div class="cell-title">' + api.escapeHtml(item.title) + '</div>' +
        '<div class="cell-sub">' + api.escapeHtml(item.category_name || 'Uncategorised') + '</div></div></div></td>' +
      '<td>' + api.escapeHtml(date) + '</td>' +
      '<td>' + statusPill(item.status) + '</td>' +
      (isFinder ? '<td>' + (item.claim_count || 0) + '</td>' : '') +
      '<td>' + actions + '</td>' +
    '</tr>';
  }

  async function load() {
    if (!tbody.querySelector('tr')) tbody.innerHTML = '<tr><td colspan="' + colCount + '"><div class="skeleton" style="height:2.5rem"></div></td></tr>';
    if (errorEl) errorEl.textContent = '';
    try {
      var res = await api.apiRequest(apiPath + '/mine');
      var items = res.data || [];
      if (countEl) {
        var active = items.filter(function (i) { return i.status === 'active' || i.status === 'matched'; }).length;
        countEl.textContent = items.length + ' total · ' + active + ' active';
      }
      if (!items.length) {
        tbody.innerHTML = '';
        if (emptyEl) {
          emptyEl.classList.remove('hidden');
          emptyEl.innerHTML = ui.emptyState('No ' + noun + ' yet',
            'When you publish a ' + noun + ', it will show up here.');
        }
        return;
      }
      if (emptyEl) emptyEl.classList.add('hidden');
      tbody.innerHTML = items.map(rowHtml).join('');
    } catch (error) {
      tbody.innerHTML = '';
      if (errorEl) errorEl.textContent = error.message;
    }
  }

  tbody.addEventListener('click', async function (event) {
    var button = event.target.closest('[data-action]');
    if (!button) return;
    var action = button.getAttribute('data-action');
    var id = button.getAttribute('data-id');

    if (action === 'edit') {
      location.href = panel.postPage + '?id=' + encodeURIComponent(id);
      return;
    }
    if (action === 'view') {
      location.href = 'item-detail.html?id=' + encodeURIComponent(id);
      return;
    }

    if (action === 'close') {
      var confirmMessage = isFinder
        ? 'Confirm the item has been handed over? A verified claim is required. This will remove it from the public grid.'
        : closeLabel + '? This will remove it from the public grid.';
      if (!confirm(confirmMessage)) return;
      var restore = ui.setBusy(button, 'Saving…');
      try {
        var res = await api.apiRequest(apiPath + '/' + id + '/status', {
          method: 'PATCH',
          body: { status: closeStatus }
        });
        ui.toast(res.message || 'Status updated.');
        load();
      } catch (error) {
        ui.toast(error.message, true);
        restore();
      }
      return;
    }

    if (action === 'delete') {
      if (!confirm('Delete this ' + noun + ' permanently? This cannot be undone.')) return;
      var restoreDelete = ui.setBusy(button, 'Deleting…');
      try {
        var res = await api.apiRequest(apiPath + '/' + id, { method: 'DELETE' });
        ui.toast(res.message || 'Deleted.');
        load();
      } catch (error) {
        ui.toast(error.message, true);
        restoreDelete();
      }
    }
  });

  api.onDataChanged(load);
  load();
})(window);
