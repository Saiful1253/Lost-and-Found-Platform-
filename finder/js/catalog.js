/* LostLink panel — public found-item catalog (search, category, area, dates, sort, load more). */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var auth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};

  var PAGE_SIZE = 12;
  var SORTS = ['newest', 'oldest', 'date_desc', 'date_asc', 'title'];
  var state = {
    search: '', category: '', location: '', date_from: '', date_to: '',
    sort: 'newest', offset: 0, loading: false, exhausted: false
  };

  var grid = document.getElementById('catalogGrid');
  var countEl = document.getElementById('catalogCount');
  var moreWrap = document.getElementById('catalogMoreWrap');
  var moreBtn = document.getElementById('catalogMore');
  var filters = document.getElementById('catalogFilters');
  var searchInput = document.getElementById('catalogSearch');
  var categorySelect = document.getElementById('catalogCategory');
  var locationInput = document.getElementById('catalogLocation');
  var dateFromInput = document.getElementById('catalogDateFrom');
  var dateToInput = document.getElementById('catalogDateTo');
  var sortSelect = document.getElementById('catalogSort');
  var clearBtn = document.getElementById('catalogClear');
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
      'aria-label="' + api.escapeHtml(item.title) + ' — view details">' +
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
    var n = 1;
    try {
      var saved = sessionStorage.getItem('lostlink_catalog_skeletons');
      if (saved !== null) n = Math.max(0, Math.min(6, parseInt(saved, 10) || 0));
    } catch (_) {}
    var html = '';
    for (var i = 0; i < n; i += 1) html += '<div class="skeleton skeleton-card"></div>';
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

  function hasFilters() {
    return !!(state.search || state.category || state.location || state.date_from ||
      state.date_to || (state.sort && state.sort !== 'newest'));
  }

  function updateCount(total) {
    if (!countEl) return;
    if (total === 0) { countEl.textContent = 'No found items match your filters yet.'; return; }
    countEl.textContent = total + (total === 1 ? ' found item' : ' found items') +
      (hasFilters() ? ' matching your filters' : ' reported by the community');
  }

  function readFilters() {
    state.search = searchInput ? searchInput.value.trim() : '';
    state.category = categorySelect ? categorySelect.value : '';
    state.location = locationInput ? locationInput.value.trim() : '';
    state.date_from = dateFromInput ? dateFromInput.value : '';
    state.date_to = dateToInput ? dateToInput.value : '';
    state.sort = sortSelect ? sortSelect.value : 'newest';
    if (SORTS.indexOf(state.sort) === -1) state.sort = 'newest';

    if (state.date_from && state.date_to && state.date_from > state.date_to) {
      ui.toast('The “from” date must be on or before the “to” date.', true);
      return false;
    }
    return true;
  }

  function syncUrl() {
    var params = new URLSearchParams();
    if (state.search) params.set('search', state.search);
    if (state.category) params.set('category_id', state.category);
    if (state.location) params.set('location', state.location);
    if (state.date_from) params.set('date_from', state.date_from);
    if (state.date_to) params.set('date_to', state.date_to);
    if (state.sort && state.sort !== 'newest') params.set('sort', state.sort);

    var query = params.toString();
    try {
      history.replaceState(null, '', location.pathname + (query ? '?' + query : ''));
    } catch (error) {
      // History can be unavailable in some sandboxed contexts; ignore.
    }
  }

  function applyUrlFilters() {
    var params = new URLSearchParams(location.search);
    state.search = params.get('search') || '';
    state.category = params.get('category_id') || '';
    state.location = params.get('location') || '';
    state.date_from = params.get('date_from') || '';
    state.date_to = params.get('date_to') || '';
    state.sort = params.get('sort') || 'newest';
    if (SORTS.indexOf(state.sort) === -1) state.sort = 'newest';

    if (searchInput) searchInput.value = state.search;
    if (locationInput) locationInput.value = state.location;
    if (dateFromInput) dateFromInput.value = state.date_from;
    if (dateToInput) dateToInput.value = state.date_to;
    if (sortSelect) sortSelect.value = state.sort;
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

      if (state.category) {
        var matched = categories.some(function (category) {
          return String(category.id) === String(state.category);
        });
        if (matched) {
          categorySelect.value = state.category;
        } else {
          state.category = '';
        }
      }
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
    if (state.location) params.set('location', state.location);
    if (state.date_from) params.set('date_from', state.date_from);
    if (state.date_to) params.set('date_to', state.date_to);
    if (state.sort) params.set('sort', state.sort);

    try {
      var res = await api.apiRequest('/items/found?' + params.toString());
      var items = (res && res.data) || [];

      if (reset) {
        grid.innerHTML = '';
        try { sessionStorage.setItem('lostlink_catalog_skeletons', String(Math.min(items.length, 6))); } catch (_) {}
      }
      var total = (res && res.meta && (res.meta.total != null ? res.meta.total : res.meta.count));
      if (total == null) total = items.length;
      updateCount(total);

      if (!items.length && reset) {
        grid.innerHTML = ui.emptyState('Nothing found yet',
          'Try a different search, area or date range, and check back soon.');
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

  function refresh() {
    if (!readFilters()) return;
    syncUrl();
    load(true);
  }

  if (filters) {
    filters.addEventListener('submit', function (event) {
      event.preventDefault();
      refresh();
    });
  }

  [categorySelect, sortSelect, dateFromInput, dateToInput].forEach(function (el) {
    if (el) el.addEventListener('change', refresh);
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      if (filters) filters.reset();
      state.search = '';
      state.category = '';
      state.location = '';
      state.date_from = '';
      state.date_to = '';
      state.sort = 'newest';
      if (categorySelect) categorySelect.value = '';
      if (sortSelect) sortSelect.value = 'newest';
      syncUrl();
      load(true);
    });
  }

  if (moreBtn) {
    moreBtn.addEventListener('click', function () { load(false); });
  }

  applyUrlFilters();
  loadCategories();
  load(true);
})(window);
