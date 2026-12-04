/* ============================================
   RoadAssist — map.js
   Google Maps integration + Socket live tracking
   ============================================ */

let mainMap = null;
let userLocation = null;
let markers = [];
let providerMarkers = {};
let directionsService, directionsRenderer;
let trafficLayer = null;
let currentFilter = 'all';

const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#1a1a24' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1a1a24' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9090a8' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2d2d3f' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#4d3000' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#ff4d00', lightness: -60 }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0d0d18' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#1e1e2e' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#5a5a72' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#1e1e2e' }] }
];

/* ── INIT MAP ── */
function initMap() {
  const mapEl = document.getElementById('mainMap');
  if (!mapEl || !window.google?.maps) return;

  mainMap = new google.maps.Map(mapEl, {
    center: userLocation || { lat: 17.385, lng: 78.4867 },
    zoom: 13,
    styles: DARK_MAP_STYLE,
    disableDefaultUI: true,
    zoomControl: true,
    zoomControlOptions: { position: google.maps.ControlPosition.RIGHT_CENTER }
  });

  directionsService = new google.maps.DirectionsService();
  directionsRenderer = new google.maps.DirectionsRenderer({ map: mainMap, suppressMarkers: false });

  locateMe();
}

/* ── GEOLOCATION ── */
function locateMe() {
  if (!navigator.geolocation) {
    showToast('Geolocation not supported. Search a location to find providers.', 'info');
    loadNearbyProviders();
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (mainMap) {
        mainMap.setCenter(userLocation);
        addUserMarker(userLocation);
      }
      loadNearbyProviders(userLocation);
    },
    () => {
      showToast('Location permission denied. Search your area to find nearby providers.', 'info');
      loadNearbyProviders();
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function addUserMarker(location) {
  if (!mainMap || !window.google?.maps) return;
  new google.maps.Marker({
    position: location,
    map: mainMap,
    title: 'You',
    icon: {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`
        <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="18" fill="#ff4d00" opacity="0.2"/>
          <circle cx="20" cy="20" r="10" fill="#ff4d00" stroke="white" stroke-width="3"/>
        </svg>`),
      scaledSize: new google.maps.Size(40, 40)
    },
    zIndex: 999
  });
}

/* ── LOAD PROVIDERS ── */
async function loadNearbyProviders(loc) {
  const list = document.getElementById('providersList');
  try {
    const params = new URLSearchParams({ radius: '15' });
    if (loc) {
      params.set('lat', loc.lat);
      params.set('lng', loc.lng);
    }
    if (currentFilter !== 'all') params.set('type', currentFilter);
    const data = await apiCall(`/providers/nearby?${params}`);
    renderProviders(normalizeProviders(data.data || []));
  } catch (err) {
    clearMarkers();
    if (list) {
      list.innerHTML = `<div style="padding:16px;color:var(--text-3);font-size:0.9rem;">Unable to load live providers (${window.escapeHtml(err.message || 'server offline')}).</div>`;
    }
    showToast('Could not load nearby providers from server', 'error');
  }
}

function normalizeProviders(providers) {
  return providers.map((provider) => {
    const serviceTypes = Array.isArray(provider.serviceTypes)
      ? provider.serviceTypes
      : String(provider.serviceTypes || '').split(',').map((v) => v.trim()).filter(Boolean);
    return {
      ...provider,
      lat: Number(provider.lat ?? provider.currentLat),
      lng: Number(provider.lng ?? provider.currentLng),
      type: provider.type || serviceTypes[0] || 'mechanic',
      rating: Number(provider.rating || 0),
      distance: Number(provider.distance || 0),
      available: provider.isAvailable !== false
    };
  }).filter((provider) => Number.isFinite(provider.lat) && Number.isFinite(provider.lng));
}

function renderProviders(providers) {
  const iconMap = { fuel: '⛽', mechanic: '🔧', towing: '🚗', battery: '🔋', tyre: '🛞', sos: '🆘' };
  const colorMap = { fuel: '#ff4d00', mechanic: '#4d9fff', towing: '#ffbb00', battery: '#00d084', tyre: '#a855f7', sos: '#ff3b3b' };

  clearMarkers();

  const filtered = providers.filter((p) => currentFilter === 'all' || p.type === currentFilter);
  const list = document.getElementById('providersList');
  if (!list) return;
  list.innerHTML = '';

  if (filtered.length === 0) {
    list.innerHTML = '<div style="padding:16px;color:var(--text-3);font-size:0.9rem;">No available providers found in this area.</div>';
    return;
  }

  filtered.forEach((provider) => {
    const safeName = window.escapeHtml(provider.name);
    const safeType = window.escapeHtml(provider.type);
    const safeRating = window.escapeHtml(provider.rating);
    const safeDist = window.escapeHtml(provider.distance);

    if (mainMap && window.google?.maps) {
      const marker = new google.maps.Marker({
        position: { lat: provider.lat, lng: provider.lng },
        map: mainMap,
        title: provider.name,
        icon: {
          url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`
            <svg xmlns="http://www.w3.org/2000/svg" width="44" height="50" viewBox="0 0 44 50">
              <path d="M22 0 C10 0 0 10 0 22 C0 38 22 50 22 50 C22 50 44 38 44 22 C44 10 34 0 22 0Z" fill="${colorMap[provider.type] || '#ff4d00'}" ${!provider.available ? 'opacity="0.4"' : ''}/>
              <circle cx="22" cy="22" r="14" fill="white" opacity="0.15"/>
              <text x="22" y="28" text-anchor="middle" font-size="16">${iconMap[provider.type] || '📍'}</text>
            </svg>`),
          scaledSize: new google.maps.Size(44, 50)
        }
      });

      const infoWindow = new google.maps.InfoWindow({
        content: `
          <div style="font-family:DM Sans,sans-serif;padding:8px;min-width:160px;background:#1e1e2e;color:#f0f0f5;border-radius:8px;">
            <strong>${safeName}</strong><br>
            <span style="color:#9090a8">⭐ ${safeRating} · ${safeDist} km</span><br>
            <span style="color:${provider.available ? '#00d084' : '#ff3b3b'}">${provider.available ? '● Available' : '● Busy'}</span>
          </div>`
      });

      marker.addListener('click', () => {
        infoWindow.open(mainMap, marker);
        showTrackerPill(provider);
      });

      markers.push(marker);
    }

    const item = document.createElement('div');
    item.className = `provider-item ${provider.available ? '' : 'busy'}`;
    item.innerHTML = `
      <div class="provider-item-icon">${iconMap[provider.type] || '📍'}</div>
      <div class="provider-item-info">
        <span class="provider-item-name">${safeName}</span>
        <span class="provider-item-meta">${safeDist} km · ⭐ ${safeRating} · ${safeType} · ${provider.available ? 'Available' : 'Busy'}</span>
      </div>
      <div class="provider-item-actions">
        <span class="provider-dist">${safeDist} km</span>
        <button class="dispatch-btn ${!provider.available ? 'disabled' : ''}" ${!provider.available ? 'disabled' : ''}>
          ${provider.available ? 'Dispatch' : 'Busy'}
        </button>
      </div>`;

    const dispatchBtn = item.querySelector('.dispatch-btn');
    if (provider.available && dispatchBtn) {
      dispatchBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        dispatchProvider(provider.id, provider.type);
      });
    }

    item.addEventListener('click', () => {
      if (mainMap) {
        mainMap.setCenter({ lat: provider.lat, lng: provider.lng });
        mainMap.setZoom(16);
      }
      showTrackerPill(provider);
    });

    list.appendChild(item);
  });
}

function clearMarkers() { markers.forEach((m) => m.setMap(null)); markers = []; }

/* ── FILTER ── */
function setFilter(filter) {
  currentFilter = filter;
  document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
  document.querySelector(`[data-filter="${CSS.escape(filter)}"]`)?.classList.add('active');
  loadNearbyProviders(userLocation);
}

/* ── DISPATCH ── */
async function dispatchProvider(providerId, serviceType = 'mechanic') {
  if (!Auth.getToken()) {
    showToast('Please log in before dispatching a provider', 'error');
    setTimeout(() => { window.location.href = 'profile.html'; }, 1000);
    return;
  }

  if (!userLocation) {
    showToast('Enable GPS or search your location before dispatching', 'error');
    return;
  }

  const user = Auth.getUser();
  let phone = user?.phone;
  if (!phone) {
    phone = window.prompt('Enter your contact phone number for the provider:');
    if (!phone || !phone.trim()) {
      showToast('Phone number is required to dispatch', 'error');
      return;
    }
  }

  showToast('🚀 Dispatching provider...', 'info');
  try {
    const data = await apiCall('/requests', 'POST', {
      providerId,
      serviceType,
      locationLat: userLocation.lat,
      locationLng: userLocation.lng,
      phone: phone.trim()
    });
    const providerName = data.data?.providerName || 'Provider';
    showToast(`✓ ${providerName} is on the way!`, 'success');
    if (Number.isFinite(data.data?.providerLat) && Number.isFinite(data.data?.providerLng)) {
      getDirections(userLocation, { lat: data.data.providerLat, lng: data.data.providerLng });
    }
  } catch (err) {
    showToast(`Dispatch failed: ${err.message}`, 'error');
  }
}

function getDirections(origin, destination) {
  if (!directionsService || !directionsRenderer || !origin || !destination) return;
  directionsService.route({ origin, destination, travelMode: 'DRIVING' }, (result, status) => {
    if (status === 'OK') {
      directionsRenderer.setDirections(result);
    } else {
      console.warn('Directions request failed:', status);
    }
  });
}

function searchLocation() {
  const input = document.getElementById('searchInput');
  const query = input?.value.trim();
  if (!query) return;

  if (window.google?.maps?.Geocoder) {
    const geocoder = new google.maps.Geocoder();
    geocoder.geocode({ address: query }, (results, status) => {
      if (status !== 'OK' || !results?.[0]) {
        showToast('Location not found', 'error');
        return;
      }
      const location = results[0].geometry.location;
      userLocation = { lat: location.lat(), lng: location.lng() };
      if (mainMap) {
        mainMap.setCenter(location);
        mainMap.setZoom(15);
      }
      loadNearbyProviders(userLocation);
    });
    return;
  }

  // Fallback geocoding when Google Maps JS is unavailable
  fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`)
    .then((r) => r.json())
    .then((results) => {
      if (!Array.isArray(results) || !results[0]) {
        showToast('Location not found', 'error');
        return;
      }
      userLocation = { lat: Number(results[0].lat), lng: Number(results[0].lon) };
      window.showMapFallback(document.getElementById('mainMap'), userLocation);
      loadNearbyProviders(userLocation);
    })
    .catch(() => showToast('Location search failed', 'error'));
}

/* ── MAP CONTROLS ── */
function toggleLayer(type) {
  if (!mainMap || !window.google?.maps) return;
  if (type === 'traffic') {
    if (!trafficLayer) {
      trafficLayer = new google.maps.TrafficLayer();
      trafficLayer.setMap(mainMap);
      showToast('Traffic layer ON', 'info');
    } else {
      trafficLayer.setMap(null);
      trafficLayer = null;
      showToast('Traffic layer OFF', 'info');
    }
  } else if (type === 'satellite') {
    const current = mainMap.getMapTypeId();
    mainMap.setMapTypeId(current === 'roadmap' ? 'satellite' : 'roadmap');
  }
}

function fitAllMarkers() {
  if (!markers.length || !mainMap || !window.google?.maps) return;
  const bounds = new google.maps.LatLngBounds();
  markers.forEach((m) => bounds.extend(m.getPosition()));
  mainMap.fitBounds(bounds);
}

/* ── TRACKER PILL ── */
function showTrackerPill(provider) {
  const pill = document.getElementById('trackerPill');
  document.getElementById('trackerName').textContent = provider.name;
  document.getElementById('trackerEta').textContent = `~${Math.round(provider.distance * 3)} min away`;
  pill.style.display = 'flex';
}
function closeTracker() { document.getElementById('trackerPill').style.display = 'none'; }

/* ── LIVE PROVIDER TRACKING (Socket) ── */
window.addEventListener('providerLocation', (e) => {
  const { providerId, lat, lng } = e.detail || {};
  if (!mainMap || !window.google?.maps || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
  const pos = { lat: Number(lat), lng: Number(lng) };
  if (providerMarkers[providerId]) {
    providerMarkers[providerId].setPosition(pos);
  } else {
    providerMarkers[providerId] = new google.maps.Marker({
      position: pos,
      map: mainMap,
      icon: {
        url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36"><circle cx="18" cy="18" r="16" fill="#00d084" stroke="white" stroke-width="2"/><text x="18" y="23" text-anchor="middle" font-size="14">👷</text></svg>'),
        scaledSize: new google.maps.Size(36, 36)
      }
    });
  }
});

/* ── GOOGLE MAPS CALLBACK ── */
window.initMap = initMap;
window.addEventListener('googleMapsLoaded', initMap, { once: true });
window.addEventListener('googleMapsUnavailable', () => {
  window.showMapFallback(document.getElementById('mainMap'), userLocation);
  locateMe();
}, { once: true });

document.addEventListener('DOMContentLoaded', () => {
  const mapEl = document.getElementById('mainMap');
  if (mapEl) mapEl.style.background = '#1a1a24';
  const searchInput = document.getElementById('searchInput');
  searchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') searchLocation();
  });
});
