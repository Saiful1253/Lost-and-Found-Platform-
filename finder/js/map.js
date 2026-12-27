/* LostLink panel — Leaflet + OpenStreetMap location picker (no API key). */
(function (global) {
  'use strict';

  var DEFAULT_CENTER = [23.8103, 90.4125]; // Dhaka

  function createPicker(options) {
    options = options || {};
    var mapEl = document.getElementById(options.mapId);
    var latInput = document.getElementById(options.latInput);
    var lngInput = document.getElementById(options.lngInput);
    var hintEl = options.hintId ? document.getElementById(options.hintId) : null;
    var locationInput = options.locationInput ? document.getElementById(options.locationInput) : null;

    if (!mapEl) return null;

    if (!global.L) {
      mapEl.innerHTML = '<div class="alert alert-error" style="margin:0">Map library failed to load. ' +
        'Check your internet connection and refresh.</div>';
      return null;
    }

    var startLat = parseFloat(latInput && latInput.value);
    var startLng = parseFloat(lngInput && lngInput.value);
    var hasStart = !isNaN(startLat) && !isNaN(startLng);
    var center = hasStart ? [startLat, startLng] : DEFAULT_CENTER;
    var map = L.map(mapEl, { scrollWheelZoom: true }).setView(center, hasStart ? 16 : 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    var marker = null;
    var geocodeSeq = 0;

    function formatAddress(data) {
      if (!data) return '';
      var addr = data.address || {};
      var parts = [];
      var seen = {};

      function addPart(val) {
        if (!val || typeof val !== 'string') return;
        var clean = val.trim();
        if (!clean) return;
        var key = clean.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        parts.push(clean);
      }

      addPart(data.name);
      addPart(addr.amenity || addr.building || addr.shop || addr.tourism || addr.leisure);
      addPart(addr.road || addr.pedestrian || addr.footway);
      addPart(addr.neighbourhood || addr.quarter || addr.residential);
      addPart(addr.suburb || addr.city_district || addr.town || addr.village);
      addPart(addr.city || addr.municipality || addr.county);

      var result = parts.length ? parts.join(', ') : (data.display_name || '');
      var maxLen = locationInput && locationInput.maxLength > 0 ? locationInput.maxLength : 255;
      if (result.length > maxLen) {
        result = result.slice(0, maxLen - 3).replace(/[,\s]+$/, '') + '...';
      }
      return result;
    }

    function reverseGeocode(lat, lng) {
      if (!locationInput) return;
      var seq = ++geocodeSeq;
      var coordText = 'Pinned at ' + lat.toFixed(5) + ', ' + lng.toFixed(5);
      if (hintEl) hintEl.textContent = coordText + ' — looking up address...';

      var url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=' +
        encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng) +
        '&addressdetails=1&accept-language=en';

      fetch(url, { headers: { 'Accept': 'application/json' } })
        .then(function (res) {
          if (!res.ok) throw new Error('Geocoding failed');
          return res.json();
        })
        .then(function (data) {
          if (seq !== geocodeSeq) return;
          var formatted = formatAddress(data);
          if (formatted) {
            locationInput.value = formatted;
            locationInput.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (hintEl) hintEl.textContent = coordText;
        })
        .catch(function () {
          if (seq !== geocodeSeq) return;
          if (hintEl) hintEl.textContent = coordText;
        });
    }

    function writeInputs(lat, lng) {
      if (latInput) latInput.value = lat.toFixed(6);
      if (lngInput) lngInput.value = lng.toFixed(6);
      if (hintEl) hintEl.textContent = 'Pinned at ' + lat.toFixed(5) + ', ' + lng.toFixed(5);
    }

    function setPoint(lat, lng, pan, shouldGeocode) {
      if (!marker) {
        marker = L.marker([lat, lng]).addTo(map);
      } else {
        marker.setLatLng([lat, lng]);
      }
      writeInputs(lat, lng);
      if (shouldGeocode) reverseGeocode(lat, lng);
      if (pan) map.setView([lat, lng], Math.max(map.getZoom(), 15));
    }

    if (hasStart) setPoint(startLat, startLng, false, false);

    map.on('click', function (event) {
      setPoint(event.latlng.lat, event.latlng.lng, false, true);
    });

    function clear() {
      if (marker) { map.removeLayer(marker); marker = null; }
      if (latInput) latInput.value = '';
      if (lngInput) lngInput.value = '';
      if (hintEl) hintEl.textContent = 'No pin selected yet.';
    }

    function useMyLocation(button) {
      if (!navigator.geolocation) {
        if (global.LLUI) LLUI.toast('Location is not available in this browser.', true);
        return;
      }
      if (button) { button.disabled = true; }
      navigator.geolocation.getCurrentPosition(function (position) {
        setPoint(position.coords.latitude, position.coords.longitude, true, true);
        if (global.LLUI) LLUI.toast('Location pinned from your device.');
        if (button) { button.disabled = false; }
      }, function () {
        if (global.LLUI) LLUI.toast('Could not read your location. Click the map instead.', true);
        if (button) { button.disabled = false; }
      }, { enableHighAccuracy: true, timeout: 8000 });
    }

    // Leaflet needs a resize kick when the map becomes visible.
    setTimeout(function () { map.invalidateSize(); }, 250);

    return {
      map: map,
      setPoint: setPoint,
      clear: clear,
      useMyLocation: useMyLocation,
      hasPoint: function () { return !!marker; }
    };
  }

  global.LLMap = { createPicker: createPicker };
})(window);
