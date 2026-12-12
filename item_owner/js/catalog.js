/* LostLink panel — public found-item catalog (search, category, load more). */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var auth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};

  var PAGE_SIZE = 12;
  var state = { search: '', category: '', offset: 0, loading: false, exhausted: false };

  var grid = document.getElementById('catalogGrid');
  var countEl = document.getElementById('catalogCount');
  var moreWrap = document.getElementById('catalogMoreWrap');
  var moreBtn = document.getElementById('catalogMore');
  var filters = document.getElementById('catalogFilters');
  var searchInput = document.getElementById('catalogSearch');
  var categorySelect = document.getElementById('catalogCategory');
  var postBtn = document.getElementById('catalogPostBtn');

  if (!grid) return;

  var session = api.getSession();

  if (postBtn) {
    if (session && session.user.role === panel.role) {
      postBtn.href = panel.postPage;
      postBtn.textContent = panel.postLabel;
    } else if (session) {
      postBtn.href = 'index.html';
      postBtn.classList.add('hidden');
    } else {
      postBtn.href = 'signup.html?next=' + encodeURIComponent(panel.postPage);
      postBtn.textContent = 'Sign up to ' + panel.postLabel.toLowerCase();
    }
  }

  function statusPill(status) {
    var map = {
      active: 'pill-ok',
      matched: 'pill-warn',
      returned: 'pill-soft',
      recovered: 'pill-soft',
      removed: 'pill-warn'
    };
    var label = String(status || 'active').replace(/_/g, ' ');
    return '<span class="pill ' + (map[status] || '') + '">' + api.escapeHtml(label) + '</span>';
  }

  function cardHtml(item) {
    var photo = item.primary_photo_url
      ? '<img src="' + api.escapeHtml(api.mediaUrl(item.primary_photo_url)) + '" alt="' +
          api.escapeHtml(item.title) + '" loading="lazy">'
      : '<div class="placeholder" aria-hidden="true">&#128247;</div>';

    var hint = session
      ? '<span class="lock-hint">View details &rarr;</span>'
      : '<span class="lock-hint">&#128274; Sign in for details</span>';

    return '<article class="product-card" data-id="' + api.escapeHtml(item.id) + '" role="button" tabindex="0" ' +
      'aria-label="' + api.escapeHtml(item.title) + '">' +
      '<div class="product-media">' + photo + '</div>' +
      '<div class="product-body">' +
        '<div class="product-meta">' +
          '<span class="pill pill-soft">' + api.escapeHtml(item.category_name || 'Uncategorised') + '</span>' +
          '<span>' + api.formatDate(item.date_found) + '</span>' +
        '</div>' +
        '<h3>' + api.escapeHtml(item.title) + '</h3>' +
        '<div class="product-foot">' + hint + statusPill(item.status) + '</div>' +
      '</div>' +
    '</article>';
  }

  function skeletons() {
    var html = '';
    for (var i = 0; i < 6; i += 1) html += '<div class="skeleton skeleton-card"></div>';
    grid.innerHTML = html;
  }

  function openItem(id) {
    var target = 'item-detail.html?id=' + encodeURIComponent(id);
    if (api.getSession()) {
      location.href = target;
    } else {
      auth.goSignIn(target);
    }
  }

  function bindCards() {
    Array.prototype.forEach.call(grid.querySelectorAll('.product-card'), function (card) {
      card.addEventListener('click', function () { openItem(card.getAttribute('data-id')); });
      card.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openItem(card.getAttribute('data-id'));
        }
      });
    });
  }

  function updateCount(total) {
    if (!countEl) return;
    if (total === 0) { countEl.textContent = 'No found items match your filters yet.'; return; }
    countEl.textContent = total + (total === 1 ? ' found item' : ' found items') +
      (state.search || state.category ? ' matching your filters' : ' reported by the community');
  }

  async function loadCategories() {
    if (!categorySelect) return;
    try {
      var res = await api.apiRequest('/categories');
      var categories = (res && res.data) || [];
      categories.forEach(function (category) {
        var option = document.createElement('option');
        option.value = category.id;
        option.textContent = category.name;
        categorySelect.appendChild(option);
      });
    } catch (error) {
      // Categories are optional; the grid still works without them.
      console.warn('Could not load categories:', error.message);
    }
  }

  async function load(reset) {
    if (state.loading) return;
    state.loading = true;
    if (reset) {
      state.offset = 0;
      state.exhausted = false;
      grid.innerHTML = '';
      skeletons();
    }
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = 'Loading…'; }

    var params = new URLSearchParams();
    params.set('limit', PAGE_SIZE);
    params.set('offset', state.offset);
    if (state.search) params.set('search', state.search);
    if (state.category) params.set('category_id', state.category);

    try {
      var res = await api.apiRequest('/items/found?' + params.toString());
      var items = (res && res.data) || [];

      if (reset) grid.innerHTML = '';
      var total = (res && res.meta && (res.meta.total != null ? res.meta.total : res.meta.count)) || items.length;
      updateCount(total, items.length);

      if (!items.length && reset) {
        grid.innerHTML = ui.emptyState('Nothing found yet',
          'Try a different search or category, and check back soon.');
      } else {
        grid.insertAdjacentHTML('beforeend', items.map(cardHtml).join(''));
        bindCards();
      }

      state.offset += items.length;
      state.exhausted = items.length < PAGE_SIZE;
      if (moreWrap) moreWrap.classList.toggle('hidden', state.exhausted || !state.offset);
    } catch (error) {
      if (reset) {
        grid.innerHTML = '<div class="alert alert-error" style="grid-column:1/-1">' +
          api.escapeHtml(error.message) + '</div>' +
          '<div style="grid-column:1/-1;text-align:center"><button class="btn btn-outline" id="catalogRetry">Retry</button></div>';
        var retry = document.getElementById('catalogRetry');
        if (retry) retry.addEventListener('click', function () { load(true); });
        if (countEl) countEl.textContent = 'Could not load found items.';
      } else {
        ui.toast(error.message, true);
      }
    } finally {
      state.loading = false;
      if (moreBtn) { moreBtn.disabled = false; moreBtn.textContent = 'Load more'; }
    }
  }

  if (filters) {
    filters.addEventListener('submit', function (event) {
      event.preventDefault();
      state.search = searchInput ? searchInput.value.trim() : '';
      state.category = categorySelect ? categorySelect.value : '';
      load(true);
    });
  }

  if (categorySelect) {
    categorySelect.addEventListener('change', function () {
      state.search = searchInput ? searchInput.value.trim() : '';
      state.category = categorySelect.value;
      load(true);
    });
  }

  if (moreBtn) {
    moreBtn.addEventListener('click', function () { load(false); });
  }

  loadCategories();
  load(true);
})(window);
