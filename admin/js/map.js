if (!requireAdminAuth()) { /* redirected to login */ } else {
  const DEFAULT_CENTER = [23.8103, 90.4125];
  const TYPE_META = {
    found: { label: 'Found', color: '#2563eb' },
    lost: { label: 'Lost', color: '#d97706' }
  };

  let map = null;
  let markerLayer = null;
  let markers = [];
  let points = { found: [], lost: [] };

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
    map = L.map('map', { zoomControl: true }).setView(DEFAULT_CENTER, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(map);
    markerLayer = L.layerGroup().addTo(map);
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
    setApiStatus('Loading...');
    const leafletReady = typeof L !== 'undefined';

    if (leafletReady) {
      initMap();
    } else {
      showNotice('<strong>Map library unavailable:</strong> Leaflet could not load from the CDN. Check the internet connection and reload this page. The report list below still works.');
      setApiStatus('Map library missing', true);
    }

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
      points = { found: [], lost: [] };
      renderTable();
      if (leafletReady) renderMarkers();
      showNotice('Could not load map data. Check that the backend is running and has the latest code (restart it after updates).');
      setApiStatus('API Error', true);
      showToast(e.message, true);
    }
  }

  window.locatePoint = locatePoint;
  window.applyFilter = applyFilter;
  window.renderMarkers = renderMarkers;
  window.loadPageData = loadPageData;

  loadPageData();
}
