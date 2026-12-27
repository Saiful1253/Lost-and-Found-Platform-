/* LostLink panel — notifications list. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var LLAuth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};

  var session = LLAuth.requireRole([panel.role]);
  if (!session) return;

  var listEl = document.getElementById('notificationsList');
  var emptyEl = document.getElementById('notificationsEmpty');
  var markAllBtn = document.getElementById('markAllBtn');
  var countEl = document.getElementById('notificationsCount');
  if (!listEl) return;

  function renderNotifications(items) {
      var unread = items.filter(function (n) { return !n.is_read; }).length;
      if (countEl) countEl.textContent = unread ? unread + ' unread' : 'All caught up';
      if (markAllBtn) markAllBtn.classList.toggle('hidden', unread === 0);

      if (!items.length) {
        listEl.innerHTML = '';
        if (emptyEl) {
          emptyEl.classList.remove('hidden');
          emptyEl.innerHTML = ui.emptyState('No notifications', 'Updates about your items, claims and chats will appear here.');
        }
        return;
      }
      if (emptyEl) emptyEl.classList.add('hidden');

      listEl.innerHTML = items.map(function (note) {
        var action = '';
        if (note.type === 'new_message' || note.type === 'chat_permission') {
          action = '<a class="btn btn-ghost btn-sm mt-1" href="chat.html">Open chat</a> ';
        } else if (note.type === 'claim_verified' && note.related_type === 'found_item' && note.related_id && /bkash/i.test(note.title || '')) {
          action = '<a class="btn btn-primary btn-sm mt-1" href="item-detail.html?id=' + encodeURIComponent(note.related_id) + '#bkash-pay">Pay with bKash</a> ';
        } else if (note.type === 'claim_submitted' || note.type === 'claim_verified' || note.type === 'claim_rejected' || note.type === 'dispute_opened') {
          action = '<a class="btn btn-ghost btn-sm mt-1" href="claims.html">View claims</a> ';
        } else if (note.type === 'report_update') {
          if (note.related_type === 'found_item' && note.related_id) {
            action = '<a class="btn btn-primary btn-sm mt-1" href="item-detail.html?id=' + encodeURIComponent(note.related_id) + '">View found item</a> ';
          } else {
            action = '<a class="btn btn-ghost btn-sm mt-1" href="index.html">Browse found catalog</a> ';
          }
        }
        return '<article class="notice ' + (note.is_read ? '' : 'notice-unread') + '" data-id="' + note.id + '">' +
          '<div class="notice-dot" aria-hidden="true"></div>' +
          '<div class="notice-body">' +
            '<div class="flex-between"><strong>' + api.escapeHtml(note.title) + '</strong>' +
            '<span class="small muted">' + api.escapeHtml(api.formatDateTime(note.created_at)) + '</span></div>' +
            (note.body ? '<p class="small muted mt-1">' + api.escapeHtml(note.body) + '</p>' : '') +
            '<div class="mt-1">' + action +
            (note.is_read ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-read="' + note.id + '">Mark as read</button>') +
            '</div>' +
          '</div>' +
        '</article>';
      }).join('');
  }

  async function load() {
    var cached = api.getCachedPayload && api.getCachedPayload('/notifications');
    if (cached && cached.data) renderNotifications(cached.data || []);
    else if (!listEl.children.length) listEl.innerHTML = '<div class="skeleton" style="height:5rem"></div>';
    try {
      var res = await api.apiRequest('/notifications');
      var items = res.data || [];
      var unread = items.filter(function (n) { return !n.is_read; }).length;
      if (countEl) countEl.textContent = unread ? unread + ' unread' : 'All caught up';
      if (markAllBtn) markAllBtn.classList.toggle('hidden', unread === 0);

      if (!items.length) {
        listEl.innerHTML = '';
        if (emptyEl) {
          emptyEl.classList.remove('hidden');
          emptyEl.innerHTML = ui.emptyState('No notifications', 'Updates about your items, claims and chats will appear here.');
        }
        return;
      }
      renderNotifications(items);
    } catch (error) {
      if (!listEl.querySelector('.notice') && !listEl.querySelector('.empty')) {
        listEl.innerHTML = '<div class="alert alert-error">' + api.escapeHtml(error.message) + '</div>';
      } else {
        ui.toast('Showing saved notifications. ' + error.message, true);
      }
    }
  }

  listEl.addEventListener('click', async function (event) {
    var button = event.target.closest('[data-read]');
    if (!button) return;
    try {
      await api.apiRequest('/notifications/' + button.getAttribute('data-read') + '/read', { method: 'PATCH' });
      load();
    } catch (error) {
      ui.toast(error.message, true);
    }
  });

  if (markAllBtn) {
    markAllBtn.addEventListener('click', async function () {
      var restore = ui.setBusy(markAllBtn, 'Updating…');
      try {
        await api.apiRequest('/notifications/read-all', { method: 'PATCH' });
        ui.toast('All notifications marked as read.');
        load();
      } catch (error) {
        ui.toast(error.message, true);
      } finally {
        restore();
      }
    });
  }

  api.onDataChanged(load);
  load();
})(window);
