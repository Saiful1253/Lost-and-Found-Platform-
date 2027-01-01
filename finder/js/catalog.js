/* LostLink panel — public found-item catalog (search, category, area, dates, sort, load more). */
(function (global) {
  'use strict';

  var api = global.LLApi;
  var auth = global.LLAuth;
  var ui = global.LLUI;
  var panel = global.LL_PANEL || {};

  var PAGE_SIZE = 12;
  var SORTS = ['newest', 'oldest', 'date_desc', 'date_asc', 'title'];
  var refreshQueued = false;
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
  var filterToggle = document.getElementById('catalogFilterToggle');
  var filterDrawer = document.getElementById('catalogFilterDrawer');
  var filterBadge = document.getElementById('catalogFilterBadge');
  var postBtn = document.getElementById('catalogPostBtn');
  var panelSwitchBtn = document.getElementById('catalogPanelSwitch');

  if (!grid) return;

  if (panelSwitchBtn) {
    var targetKey = panel.role === 'finder' ? 'item_owner' : 'finder';
    var targetPanel = panel.role === 'finder' ? 'Item owner' : 'Finder';
    var targetOrigin = (global.LL_PANELS && global.LL_PANELS[targetKey]) ||
      (location.protocol + '//' + (location.hostname || 'localhost') + ':' + (targetKey === 'item_owner' ? '5502' : '5501'));
    panelSwitchBtn.href = targetOrigin + '/index.html';
    panelSwitchBtn.textContent = targetPanel + ' catalog';
    panelSwitchBtn.setAttribute('aria-label', 'Switch to ' + targetPanel + ' catalog');
  }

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
    var labels = { active: 'Unclaimed', matched: 'Claimed', returned: 'Returned', recovered: 'Recovered', removed: 'Removed' };
    var label = labels[status] || String(status || 'active').replace(/_/g, ' ');
    return '<span class="catalog-status ' + (map[status] || '') + '">' +
      '<span aria-hidden="true">✓</span> ' + api.escapeHtml(label) + '</span>';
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
      '<div class="product-media">' + photo + statusPill(item.status) + '</div>' +
      '<div class="product-body">' +
        '<h3>' + api.escapeHtml(item.title) + '</h3>' +
        '<div class="catalog-item-meta">' +
          '<span><span aria-hidden="true">▣</span> ' + api.escapeHtml(item.category_name || 'Uncategorised') + '</span>' +
          '<span><span aria-hidden="true">▦</span> Found on ' + api.formatDate(item.date_found) + '</span>' +
        '</div>' +
        '<div class="catalog-view-details"><span aria-hidden="true">◉</span> ' + hint + '</div>' +
      '</div>' +
    '</article>';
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

  function cacheSignature() {
    return JSON.stringify([state.search, state.category, state.location, state.date_from, state.date_to, state.sort]);
  }

  function renderItems(items, total, reset) {
    if (reset) grid.innerHTML = '';
    updateCount(total);
    if (!items.length && reset) {
      grid.innerHTML = ui.emptyState('Nothing found yet',
        'Try a different search, area or date range, and check back soon.');
    } else if (items.length) {
      grid.insertAdjacentHTML('beforeend', items.map(cardHtml).join(''));
      bindCards();
    }
    state.offset = reset ? items.length : state.offset + items.length;
    state.exhausted = items.length < PAGE_SIZE;
    if (moreWrap) moreWrap.classList.toggle('hidden', state.exhausted || !state.offset);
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
      var selectedCategory = state.category || categorySelect.value;
      while (categorySelect.options.length > 1) categorySelect.remove(1);
      categories.forEach(function (category) {
        var option = document.createElement('option');
        option.value = category.id;
        option.textContent = category.name;
        categorySelect.appendChild(option);
      });

      if (selectedCategory) {
        var matched = categories.some(function (category) {
          return String(category.id) === String(selectedCategory);
        });
        if (matched) {
          state.category = selectedCategory;
          categorySelect.value = selectedCategory;
        } else {
          state.category = '';
          categorySelect.value = '';
          syncUrl();
        }
      } else {
        state.category = '';
        categorySelect.value = '';
      }
    } catch (error) {
      // Categories are optional; the grid still works without them.
      console.warn('Could not load categories:', error.message);
    }
  }

  async function load(reset) {
    if (state.loading) {
      if (reset) refreshQueued = true;
      return;
    }
    state.loading = true;
    var requestOffset = state.offset;
    var requestSignature = cacheSignature();
    var hadContent = grid.children.length > 0;
    if (reset) {
      requestOffset = 0;
      state.offset = 0;
      state.exhausted = false;
      if (!hadContent) {
        grid.innerHTML = '';
        if (countEl) countEl.textContent = 'Loading found items…';
      }
    }
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = 'Loading…'; }

    try {
      var res = await api.apiRequest(buildListPath(requestOffset));
      if (requestSignature !== cacheSignature()) {
        refreshQueued = true;
        return;
      }
      var items = (res && res.data) || [];
      var total = (res && res.meta && (res.meta.total != null ? res.meta.total : res.meta.count));
      if (total == null) total = items.length;
      renderItems(items, total, reset);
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
      if (refreshQueued) {
        refreshQueued = false;
        load(true);
      }
    }
  }

  function updateFilterBadge() {
    if (!filterBadge) return;
    var activeCount = 0;
    if (state.category) activeCount++;
    if (state.location) activeCount++;
    if (state.date_from) activeCount++;
    if (state.date_to) activeCount++;
    if (state.sort && state.sort !== 'newest') activeCount++;
    filterBadge.textContent = String(activeCount);
    filterBadge.classList.toggle('hidden', activeCount === 0);
  }

  function setDrawerOpen(open) {
    if (!filterDrawer || !filterToggle) return;
    filterDrawer.classList.toggle('hidden', !open);
    filterToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  if (filterToggle && filterDrawer) {
    filterToggle.addEventListener('click', function () {
      var isOpen = filterToggle.getAttribute('aria-expanded') === 'true';
      setDrawerOpen(!isOpen);
    });
  }

  function refresh() {
    if (!readFilters()) return;
    updateFilterBadge();
    syncUrl();
    load(true);
  }

  if (filters) {
    filters.addEventListener('submit', function (event) {
      event.preventDefault();
      setDrawerOpen(false);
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
      updateFilterBadge();
      setDrawerOpen(false);
      syncUrl();
      load(true);
    });
  }

  if (moreBtn) {
    moreBtn.addEventListener('click', function () { load(false); });
  }

  function buildListPath(offset) {
    var params = new URLSearchParams();
    params.set('limit', PAGE_SIZE);
    params.set('offset', offset);
    if (state.search) params.set('search', state.search);
    if (state.category) params.set('category_id', state.category);
    if (state.location) params.set('location', state.location);
    if (state.date_from) params.set('date_from', state.date_from);
    if (state.date_to) params.set('date_to', state.date_to);
    if (state.sort) params.set('sort', state.sort);
    return '/items/found?' + params.toString();
  }

  function renderCachedFirstPage() {
    if (!api.getCachedPayload) return false;
    var cached = api.getCachedPayload(buildListPath(0));
    var items = cached && cached.data;
    if (!Array.isArray(items) || !items.length) return false;
    var total = (cached.meta && (cached.meta.total != null ? cached.meta.total : cached.meta.count));
    if (total == null) total = items.length;
    renderItems(items, total, true);
    return true;
  }

  api.onDataChanged(function () {
    loadCategories().finally(function () { load(true); });
  });
  applyUrlFilters();
  updateFilterBadge();
  renderCachedFirstPage();
  loadCategories();
  load(true);
})(window);
