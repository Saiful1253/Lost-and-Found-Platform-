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
      var pillClass = { active: 'pill-ok', matched: 'pill-warn', returned: 'pill-soft', recovered: 'pill-soft' }[item.status] || '';
      return '<a class="recent-row" href="' + panel.postPage + '?id=' + encodeURIComponent(item.id) + '">' +
        '<div><div class="cell-title">' + api.escapeHtml(item.title) + '</div>' +
        '<div class="cell-sub">' + api.escapeHtml(item.category_name || 'Uncategorised') + ' · ' +
        api.escapeHtml(api.formatDate(item[panel.dateField])) + '</div></div>' +
        '<span class="pill ' + pillClass + '">' + api.escapeHtml(String(item.status).replace(/_/g, ' ')) + '</span>' +
      '</a>';
    }).join('');
  }

  async function load() {
    try {
      var results = await Promise.all([
        api.apiRequest(apiPath + '/mine'),
        api.apiRequest('/notifications').catch(function () { return { data: [] }; }),
        panel.role === 'item_owner'
          ? api.apiRequest('/claims/my').catch(function () { return { data: [] }; })
          : Promise.resolve({ data: [] })
      ]);

      var items = results[0].data || [];
      var notifications = results[1].data || [];
      var claims = results[2].data || [];

      var active = items.filter(function (item) { return item.status === 'active' || item.status === 'matched'; });
      var closed = items.filter(function (item) { return item.status === 'returned' || item.status === 'recovered'; });
      var unread = notifications.filter(function (n) { return !n.is_read; });

      setStat('statItems', items.length);
      setStat('statActive', active.length);
      setStat('statClosed', closed.length);
      setStat('statUnread', unread.length);
      setStat('statClaims', claims.length);
      setStat('statPendingClaims', claims.filter(function (c) { return c.status === 'pending'; }).length);

      if (recentEl) recentEl.innerHTML = recentHtml(items);
    } catch (error) {
      if (errorEl) errorEl.textContent = error.message;
      if (recentEl) recentEl.innerHTML = ui.emptyState('Could not load dashboard', error.message);
    }
  }

  load();
})(window);
