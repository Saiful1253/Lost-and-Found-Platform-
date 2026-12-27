if (!requireAdminAuth()) { /* redirected to login */ } else {
  const DEFAULT_CENTER = [23.8103, 90.4125];
  const LIVE_MAP_CENTER = DEFAULT_CENTER;
  const LIVE_MAP_ZOOM = 12;
  const TYPE_META = {
    found: { label: 'Found', color: '#2563eb' },
    lost: { label: 'Lost', color: '#d97706' }
  };

  let map = null;
  let markerLayer = null;
  let markers = [];
  let points = { found: [], lost: [] };
  let liveLocations = [];
  let liveUserMap = null;
  let liveUserMarkerLayer = null;

  function showNotice(html) {
    const el = document.getElementById('mapNotice');
    el.innerHTML = html;
    el.style.display = 'block';
  }

  function hideNotice() {
    const el = document.getElementById('mapNotice');
    el.style.display = 'none';
    el.innerHTML = '';
  }

  function filteredPoints() {
    const type = document.getElementById('mapTypeFilter').value;
    if (type === 'found') return points.found;
    if (type === 'lost') return points.lost;
    return points.found.concat(points.lost);
  }

  function initMap() {
    if (map) return;
    map = L.map('map', { zoomControl: true, preferCanvas: true }).setView(DEFAULT_CENTER, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(map);
    markerLayer = L.layerGroup().addTo(map);
  }

  function initLiveUserMap() {
    if (liveUserMap || typeof L === 'undefined') return;
    liveUserMap = L.map('liveUserMap', { zoomControl: true, preferCanvas: true }).setView(LIVE_MAP_CENTER, LIVE_MAP_ZOOM);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(liveUserMap);
    liveUserMarkerLayer = L.layerGroup().addTo(liveUserMap);
  }

  function popupContent(p) {
    const meta = TYPE_META[p.type];
    const hidden = p.type === 'found' && p.is_location_public === false
      ? '<div class="map-info-meta">Location hidden from item owners until approved.</div>'
      : '';
    return `<div class="map-info">
      <strong>${esc(p.title)}</strong>
      <div class="map-info-meta">${esc(meta.label)} report #${p.id} ${pill(p.status)}</div>
      <div class="map-info-meta">${esc(p.category_name || 'Uncategorised')}</div>
      <div class="map-info-meta">${esc(p.location_text || 'No place description')}</div>
      <div class="map-info-meta">By ${esc(p.reporter_name || '-')} (${esc(p.reporter_email || '-')})</div>
      ${hidden}
    </div>`;
  }

  function renderMarkers() {
    if (!map) return;
    markerLayer.clearLayers();
    markers = [];

    const rows = filteredPoints();
    document.getElementById('mapCount').textContent = `${rows.length} mapped report${rows.length === 1 ? '' : 's'}`;

    const bounds = L.latLngBounds([]);

    rows.forEach((p) => {
      const lat = Number(p.latitude);
      const lng = Number(p.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const meta = TYPE_META[p.type];
      const marker = L.circleMarker([lat, lng], {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: meta.color,
        fillOpacity: 1
      }).addTo(markerLayer);

      marker.bindPopup(popupContent(p), { maxWidth: 280 });
      markers.push({ key: `${p.type}-${p.id}`, marker, point: p });
      bounds.extend([lat, lng]);
    });

    if (!markers.length) {
      map.setView(DEFAULT_CENTER, 12);
      return;
    }
    if (markers.length === 1) {
      map.setView(bounds.getCenter(), 15);
    } else {
      map.fitBounds(bounds, { padding: [40, 40] });
    }
  }

  function renderTable() {
    const body = document.getElementById('mapTableBody');
    const rows = filteredPoints().slice().sort((a, b) => String(b.item_date || '').localeCompare(String(a.item_date || '')));
    document.getElementById('mapCount').textContent = `${rows.length} mapped report${rows.length === 1 ? '' : 's'}`;

    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="9">No reports with saved coordinates.</td></tr>';
      return;
    }

    body.innerHTML = rows.map((p) => `<tr>
      <td><span class="pill" style="background:${TYPE_META[p.type].color};color:#fff;">${esc(TYPE_META[p.type].label)}</span></td>
      <td>#${p.id}</td>
      <td><div class="cell-main">${esc(p.title)}</div><div class="muted small">${esc(p.status)}</div></td>
      <td>${esc(p.category_name || '-')}</td>
      <td>${userCell(p.reporter_name, p.reporter_email)}</td>
      <td>${fmtDateOnly(p.item_date)}</td>
      <td class="muted small">${esc(p.location_text || '-')}${p.type === 'found' && p.is_location_public === false ? ' <span class="pill">hidden</span>' : ''}</td>
      <td class="muted small">${Number(p.latitude).toFixed(5)}, ${Number(p.longitude).toFixed(5)}</td>
      <td><button class="btn btn-sm btn-outline" onclick="locatePoint('${p.type}', ${p.id})">Locate</button></td>
    </tr>`).join('');
  }

  function renderLiveLocations() {
    const notice = document.getElementById('liveLocationNotice');
    const body = document.getElementById('liveLocationTableBody');
    const count = document.getElementById('liveLocationCount');
    const locations = liveLocations.filter((location) =>
      Number.isFinite(Number(location.latitude)) &&
      Number.isFinite(Number(location.longitude)) &&
      ['finder', 'item_owner'].includes(location.role)
    );
    count.textContent = `${locations.length} user${locations.length === 1 ? '' : 's'} sharing`;
    notice.className = 'map-notice';
    if (typeof L === 'undefined') {
      notice.textContent = 'Map library unavailable. The live user coordinates are still listed below.';
    } else {
      initLiveUserMap();
      liveUserMarkerLayer.clearLayers();
      const bounds = liveUserMap.getBounds();
      const outsideCount = locations.filter((location) =>
        !bounds.contains([Number(location.latitude), Number(location.longitude)])
      ).length;
      notice.textContent = locations.length
        ? `Live locations are admin-only, held in memory, and expire after 2 minutes without updates.${outsideCount ? ` ${outsideCount} marker${outsideCount === 1 ? ' is' : 's are'} outside the current map view; pan or zoom to inspect another area.` : ''}`
        : 'No users are sharing their live location right now.';

      locations.forEach((location) => {
        const roleLabel = location.role === 'finder' ? 'Finder' : 'Item Owner';
        const marker = L.circleMarker([Number(location.latitude), Number(location.longitude)], {
          radius: 9,
          color: '#ffffff',
          weight: 2,
          fillColor: location.role === 'finder' ? '#7c3aed' : '#0891b2',
          fillOpacity: 1
        }).addTo(liveUserMarkerLayer);
        marker.bindPopup(`<div class="map-info"><strong>${esc(location.full_name || 'User')}</strong>
          <div class="map-info-meta">${roleLabel}</div>
          <div class="map-info-meta">${Number(location.latitude).toFixed(5)}, ${Number(location.longitude).toFixed(5)}</div>
          <div class="map-info-meta">Updated ${esc(fmtDate(location.last_seen_at))}</div></div>`);
      });
    }

    if (!locations.length) {
      body.innerHTML = '<tr><td colspan="4">No users are sharing their location.</td></tr>';
      return;
    }

    const ordered = locations.slice().sort((a, b) => String(b.last_seen_at).localeCompare(String(a.last_seen_at)));
    body.innerHTML = ordered.map((location) => `<tr>
      <td>${esc(location.full_name || 'User')}</td>
      <td>${location.role === 'finder' ? 'Finder' : 'Item Owner'}</td>
      <td>${fmtDate(location.last_seen_at)}</td>
      <td class="muted small">${Number(location.latitude).toFixed(5)}, ${Number(location.longitude).toFixed(5)}</td>
    </tr>`).join('');
  }

  async function loadLiveLocations() {
    const notice = document.getElementById('liveLocationNotice');
    try {
      const response = await apiRequest('/admin/live-locations');
      if (!Array.isArray(response.data)) throw new Error('The live location response is invalid.');
      liveLocations = response.data;
      renderLiveLocations();
    } catch (error) {
      liveLocations = [];
      renderLiveLocations();
      notice.className = 'map-notice live-location-error';
      notice.textContent = `Could not load live locations: ${error.message}`;
    }
  }

  function locatePoint(type, id) {
    const entry = markers.find((m) => m.key === `${type}-${id}`);
    if (!entry || !map) return;
    map.setView(entry.marker.getLatLng(), 16);
    entry.marker.openPopup();
  }

  function applyFilter() {
    renderMarkers();
    renderTable();
  }

  async function loadPageData() {
    const warm = !!peekAdminPageCache('/admin/map-points');
    if (!warm && !points.found.length && !points.lost.length) setApiStatus('Loading...');
    const leafletReady = typeof L !== 'undefined';

    if (leafletReady) {
      initMap();
    } else {
      showNotice('<strong>Map library unavailable:</strong> Leaflet could not load from the CDN. Check the internet connection and reload this page. The report list below still works.');
      setApiStatus('Map library missing', true);
    }

    const livePromise = loadLiveLocations(); // run in parallel with map-points

    try {
      const res = await apiRequest('/admin/map-points');
      points = res.data || { found: [], lost: [] };
      if (!Array.isArray(points.found)) points.found = [];
      if (!Array.isArray(points.lost)) points.lost = [];
      renderTable();

      if (leafletReady) {
        hideNotice();
        renderMarkers();
        setApiStatus('API Connected');
      }
    } catch (e) {
      if (!points.found.length && !points.lost.length) { points = { found: [], lost: [] }; renderTable(); if (leafletReady) renderMarkers(); }
      showNotice('Could not load map data. Check that the backend is running and has the latest code (restart it after updates).');
      setApiStatus('API Error', true);
      showToast(e.message, true);
    }
    await livePromise;
  }

  window.locatePoint = locatePoint;
  window.applyFilter = applyFilter;
  window.renderMarkers = renderMarkers;
  window.loadPageData = loadPageData;
  onAdminDataChanged(loadPageData);
  onAdminLiveLocationsChanged(() => { markAdminPageCacheStale(); loadLiveLocations(); });
  // Live location updates come via SSE (ll:live-location-changed). No polling.

  loadPageData();
}
