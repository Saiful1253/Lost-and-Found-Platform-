/* LostLink panel — dashboard summary. */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var LLAuth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};

  var session = LLAuth.requireRole([panel.role]);
  if (!session) return;

  var apiPath = '/items/' + panel.itemKind;
  var welcomeEl = document.getElementById('dashboardWelcome');
  var recentEl = document.getElementById('recentItems');
  var errorEl = document.getElementById('dashboardError');

  if (welcomeEl) {
    welcomeEl.textContent = 'Welcome back, ' + (session.user.full_name || 'there').split(' ')[0] + '.';
  }

  function setStat(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function recentHtml(items) {
    if (!items.length) {
      return ui.emptyState('Nothing here yet', 'Your posts and activity will appear here.');
    }
    return items.slice(0, 4).map(function (item) {
      var pillClass = { active: 'pill-ok', matched: 'pill-warn', returned: 'pill-soft', recovered: 'pill-soft', archived: 'pill-soft', removed: 'pill-warn' }[item.status] || '';
      var statusLabel = { archived: 'Archived', removed: 'Deactivated' }[item.status] || String(item.status).replace(/_/g, ' ');
      return '<a class="recent-row" href="' + panel.postPage + '?id=' + encodeURIComponent(item.id) + '">' +
        '<div><div class="cell-title">' + api.escapeHtml(item.title) + '</div>' +
        '<div class="cell-sub">' + api.escapeHtml(item.category_name || 'Uncategorised') + ' · ' +
        api.escapeHtml(api.formatDate(item[panel.dateField])) + '</div></div>' +
        '<span class="pill ' + pillClass + '">' + api.escapeHtml(statusLabel) + '</span>' +
      '</a>';
    }).join('');
  }

  async function load() {
    if (recentEl && !recentEl.children.length) recentEl.innerHTML = '<div class="skeleton" style="height:4rem"></div><div class="skeleton" style="height:4rem;margin-top:.75rem"></div>';
    try {
      var isOwner = panel.role === 'item_owner';
      var results = await Promise.all([
        api.apiRequest(apiPath + '/mine'),
        api.apiRequest('/notifications').catch(function () { return { data: [] }; }),
        isOwner
          ? api.apiRequest('/claims/my').catch(function () { return { data: [] }; })
          : api.apiRequest('/claims/received').catch(function () { return { data: [] }; }),
        api.apiRequest('/chat/conversations').catch(function () { return { data: [] }; })
      ]);

      var items = results[0].data || [];
      var notificationsRes = results[1] || {};
      var notifications = notificationsRes.data || [];
      var claims = results[2].data || [];
      var conversations = results[3].data || [];

      var active = items.filter(function (item) { return item.status === 'active' || item.status === 'matched'; });
      var closed = items.filter(function (item) {
        return ['returned', 'recovered', 'closed', 'archived', 'removed'].includes(item.status);
      });
      var unread = notifications.filter(function (n) { return !n.is_read; });
      var unreadCount = notificationsRes.meta && typeof notificationsRes.meta.unread_count === 'number'
        ? notificationsRes.meta.unread_count
        : unread.length;
      var unreadChat = conversations.reduce(function (sum, c) { return sum + Number(c.unread_count || 0); }, 0);

      setStat('statItems', items.length);
      setStat('statActive', active.length);
      setStat('statClosed', closed.length);
      setStat('statUnread', unreadCount);
      setStat('statClaims', claims.length);
      setStat('statPendingClaims', claims.filter(function (c) { return c.status === 'pending' || c.status === 'disputed'; }).length);
      setStat('statChats', conversations.length);
      setStat('statUnreadChats', unreadChat);

      if (recentEl) recentEl.innerHTML = recentHtml(items);
      if (errorEl) errorEl.textContent = '';
    } catch (error) {
      if (errorEl) errorEl.textContent = error.message;
      if (recentEl) recentEl.innerHTML = ui.emptyState('Could not load dashboard', error.message);
    }
  }

  api.onDataChanged(load);
  load();
})(window);
