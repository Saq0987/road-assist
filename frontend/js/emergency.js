/* ============================================
   RoadAssist — emergency.js
   Multi-step form, geolocation, dispatch
   ============================================ */

let currentStep = 1;
let userLocation = null;
let lastAutoLocationText = '';
let emergencyMap = null;
let useMapFallback = false;
let userMarker = null;
let providerMarker = null;
let currentRequestId = null;
let currentProviderPhone = null;
let selectedImages = [];
let cameraStream = null;
let requestListenersAttached = false;

/* ── STEP NAVIGATION ── */
function nextStep(step) {
  if (step > currentStep && !validateStep(currentStep)) return;
  document.getElementById(`step${currentStep}`)?.classList.remove('active');
  document.querySelectorAll('.step-dot').forEach((d, i) => {
    if (i < step - 1) d.classList.add('done');
    else if (i === step - 1) { d.classList.add('active'); d.classList.remove('done'); }
    else d.classList.remove('active', 'done');
  });
  document.querySelectorAll('.step-line').forEach((l, i) => {
    l.classList.toggle('done', i < step - 1);
  });
  currentStep = step;
  document.getElementById(`step${step}`)?.classList.add('active');
  if (step === 3) populateConfirm();
}

function validateStep(step) {
  if (step === 1) {
    const sel = document.querySelector('input[name="serviceType"]:checked');
    if (!sel) { showToast('Please select a service type', 'error'); return false; }
  }
  if (step === 2) {
    if (!userLocation && !document.getElementById('locationInput').value.trim()) {
      showToast('Please provide your location', 'error'); return false;
    }
    if (!document.getElementById('vehicleType').value) {
      showToast('Please select your vehicle type', 'error'); return false;
    }
  }
  return true;
}

function populateConfirm() {
  const service = document.querySelector('input[name="serviceType"]:checked')?.value || '—';
  const loc = document.getElementById('locationInput').value || 'GPS detected';
  const vtype = document.getElementById('vehicleType').value;
  const vnum = document.getElementById('vehicleNum').value;
  const etaMap = { fuel: '~15 min', towing: '~20 min', mechanic: '~18 min', battery: '~12 min', tyre: '~10 min', sos: '~8 min (PRIORITY)' };

  document.getElementById('confirmService').textContent = service.charAt(0).toUpperCase() + service.slice(1);
  document.getElementById('confirmLocation').textContent = loc;
  document.getElementById('confirmVehicle').textContent = `${vtype}${vnum ? ' · ' + vnum : ''}`;
  document.getElementById('confirmETA').textContent = etaMap[service] || '~15 min';
  const prioEl = document.getElementById('confirmPriority');
  if (service === 'sos') {
    prioEl.textContent = 'CRITICAL — TOP PRIORITY';
    prioEl.style.color = 'var(--red)';
  } else {
    prioEl.textContent = service === 'towing' ? 'HIGH' : 'STANDARD';
    prioEl.style.color = '';
  }
}

/* ── GEOLOCATION ── */
function detectLocation() {
  const status = document.getElementById('locationStatus');
  if (!navigator.geolocation) {
    status.className = 'location-status error';
    status.textContent = '✗ Geolocation not supported. Enter your address manually.';
    return;
  }

  status.className = 'location-status loading';
  status.textContent = '⟳ Detecting location...';

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${userLocation.lat}&lon=${userLocation.lng}&format=json`);
        const data = await res.json();
        const addr = data.display_name || `${userLocation.lat.toFixed(5)}, ${userLocation.lng.toFixed(5)}`;
        lastAutoLocationText = addr;
        document.getElementById('locationInput').value = addr;
        status.className = 'location-status success';
        status.textContent = '✓ Location detected';
        updateEmergencyMap(userLocation);
      } catch {
        const coordsText = `${userLocation.lat.toFixed(5)}, ${userLocation.lng.toFixed(5)}`;
        lastAutoLocationText = coordsText;
        document.getElementById('locationInput').value = coordsText;
        status.className = 'location-status success';
        status.textContent = '✓ GPS coordinates captured';
        updateEmergencyMap(userLocation);
      }
    },
    () => {
      status.className = 'location-status error';
      status.textContent = '✗ Could not detect GPS. Enter a specific address/landmark or retry GPS.';
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

async function resolveLocationCoordinates() {
  const text = document.getElementById('locationInput').value.trim();
  if (userLocation && (!text || text === lastAutoLocationText)) {
    return userLocation;
  }
  if (!text) return null;

  // Support direct "lat, lng" entry
  const coordMatch = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }

  // Try Google Maps Geocoder first if loaded
  if (window.google?.maps?.Geocoder) {
    const geocoded = await new Promise((resolve) => {
      const geocoder = new google.maps.Geocoder();
      geocoder.geocode({ address: text }, (results, status) => {
        if (status === 'OK' && results?.[0]?.geometry?.location) {
          const loc = results[0].geometry.location;
          resolve({ lat: loc.lat(), lng: loc.lng() });
        } else {
          resolve(null);
        }
      });
    });
    if (geocoded) return geocoded;
  }

  // Fallback to Nominatim forward geocoding
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(text)}`);
    const results = await res.json();
    if (Array.isArray(results) && results[0]) {
      const lat = Number(results[0].lat);
      const lng = Number(results[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng };
      }
    }
  } catch { /* handled below */ }

  return null;
}

function updateEmergencyMap(location) {
  const mapEl = document.getElementById('emergencyMap');
  if (!window.google?.maps) {
    if (useMapFallback) window.showMapFallback(mapEl, location);
    return;
  }

  if (!emergencyMap) {
    mapEl.innerHTML = '';
    emergencyMap = new google.maps.Map(mapEl, {
      center: location,
      zoom: 15,
      styles: getMapStyles(),
      disableDefaultUI: true
    });
  } else {
    emergencyMap.setCenter(location);
  }
  if (userMarker) userMarker.setMap(null);
  userMarker = new google.maps.Marker({
    position: location,
    map: emergencyMap,
    title: 'Your Location',
    icon: {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#ff4d00" stroke="white" stroke-width="2"/><circle cx="16" cy="16" r="6" fill="white"/></svg>'),
      scaledSize: new google.maps.Size(32, 32)
    }
  });
}

/* ── SUBMIT REQUEST ── */
async function submitRequest() {
  const phone = document.getElementById('phoneNum').value.trim();
  if (!phone) {
    showToast('Please enter your phone number', 'error');
    return;
  }

  if (!Auth.getToken()) {
    showToast('Please log in first', 'error');
    window.location.href = 'profile.html';
    return;
  }

  const btn = document.getElementById('submitBtn');
  btn.textContent = '⟳ Verifying location...';
  btn.disabled = true;

  try {
    const resolvedLoc = await resolveLocationCoordinates();
    if (!resolvedLoc) {
      showToast('GPS or a valid recognizable address is required before dispatching.', 'error');
      btn.textContent = '🆘 Dispatch Help Now';
      btn.disabled = false;
      return;
    }

    userLocation = resolvedLoc;
    updateEmergencyMap(userLocation);

    btn.textContent = '⟳ Dispatching...';

    const payload = {
      serviceType: document.querySelector('input[name="serviceType"]:checked')?.value,
      location: userLocation,
      locationLat: userLocation.lat,
      locationLng: userLocation.lng,
      locationText: document.getElementById('locationInput').value.trim(),
      vehicleType: document.getElementById('vehicleType').value,
      vehicleNumber: document.getElementById('vehicleNum').value.trim(),
      description: document.getElementById('description').value.trim(),
      phone
    };

    const response = await window.api.createRequest(payload);

    if (response.success && response.data) {
      currentRequestId = response.data.requestId;
      currentProviderPhone = response.data.providerPhone || null;

      if (selectedImages.length > 0) {
        btn.textContent = '📸 Uploading images...';
        try {
          await window.api.uploadRequestImages(currentRequestId, selectedImages);
          showToast(`✓ ${selectedImages.length} image(s) uploaded`, 'success');
        } catch (imgErr) {
          console.warn('Image upload failed:', imgErr);
          showToast('Request created but image upload failed', 'error');
        }
      }

      const assignedMsg = response.data.providerName
        ? '✓ Help dispatched! Provider assigned.'
        : '✓ Request created! Assigning nearest available provider...';
      showToast(assignedMsg, 'success');

      showProviderCard({
        providerName: response.data.providerName || 'Waiting for provider...',
        rating: response.data.rating || '—',
        eta: response.data.estimatedETA || 15,
        requestId: currentRequestId
      });

      listenToRequest(currentRequestId);
      btn.textContent = '✓ Request Submitted';
      btn.disabled = false;
    } else {
      throw new Error(response.message || 'Failed to create request');
    }
  } catch (err) {
    console.error('Request submission error:', err);
    showToast(`Error: ${err.message}`, 'error');
    btn.textContent = '🆘 Dispatch Help Now';
    btn.disabled = false;
  }
}

function showProviderCard(data) {
  const card = document.getElementById('providerCard');
  document.getElementById('providerName').textContent = data.providerName || 'Assigning...';
  document.getElementById('providerRating').textContent = `⭐ ${data.rating || '—'} rating`;
  document.getElementById('providerETA').textContent = `ETA: ~${data.eta || 15} min`;
  card.style.display = 'block';
}

function listenToRequest(requestId) {
  if (socket) {
    socket.emit('join:request', { requestId });
  }
  if (requestListenersAttached) return;
  requestListenersAttached = true;

  window.addEventListener('requestUpdate', (e) => {
    const { status } = e.detail || {};
    const statusSteps = { assigned: 'statusAssigned', enRoute: 'statusEnRoute', arrived: 'statusArrived' };
    if (statusSteps[status]) {
      document.getElementById(statusSteps[status])?.classList.add('active');
    }
  });

  window.addEventListener('providerLocation', (e) => {
    const { lat, lng } = e.detail || {};
    if (emergencyMap && window.google?.maps && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
      if (providerMarker) providerMarker.setMap(null);
      providerMarker = new google.maps.Marker({
        position: { lat: Number(lat), lng: Number(lng) },
        map: emergencyMap,
        title: 'Provider',
        icon: {
          url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36"><circle cx="18" cy="18" r="16" fill="#00d084" stroke="white" stroke-width="2"/><text x="18" y="23" text-anchor="middle" font-size="16">👷</text></svg>'),
          scaledSize: new google.maps.Size(36, 36)
        }
      });
    }
  });
}

function callProvider() {
  if (currentProviderPhone) {
    window.location.href = `tel:${currentProviderPhone}`;
  } else {
    showToast('Provider phone will appear once a provider is assigned.', 'info');
  }
}

function shareLocation() {
  if (userLocation) {
    navigator.clipboard.writeText(`https://www.google.com/maps?q=${userLocation.lat},${userLocation.lng}`);
    showToast('📍 Location link copied!', 'success');
  } else {
    showToast('Location not captured yet.', 'error');
  }
}

function getMapStyles() {
  return [
    { elementType: 'geometry', stylers: [{ color: '#1a1a24' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: '#1a1a24' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#9090a8' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2d2d3f' }] },
    { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#ff4d00', lightness: -60 }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#111118' }] }
  ];
}

/* ── IMAGE HANDLING ── */
function handleImageSelection(e) {
  const files = Array.from(e.target.files || []);
  const maxFiles = 5;

  if (selectedImages.length + files.length > maxFiles) {
    showToast(`Max ${maxFiles} images allowed`, 'error');
    return;
  }

  files.forEach((file) => {
    if (file.type.startsWith('image/')) {
      selectedImages.push(file);
    } else {
      showToast('Only image files allowed', 'error');
    }
  });

  displayImagePreviews();
}

function displayImagePreviews() {
  const wrap = document.getElementById('imagePreviewWrap');
  if (!wrap) return;
  wrap.innerHTML = '';

  selectedImages.forEach((file, index) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const div = document.createElement('div');
      div.className = 'image-preview-item';

      const img = document.createElement('img');
      img.src = e.target.result;
      img.alt = 'preview';
      img.className = 'preview-img';

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'remove-img-btn';
      removeBtn.textContent = '✕';
      removeBtn.addEventListener('click', () => removeImage(index));

      div.appendChild(img);
      div.appendChild(removeBtn);
      wrap.appendChild(div);
    };
    reader.readAsDataURL(file);
  });

  if (selectedImages.length > 0) {
    const countDiv = document.createElement('div');
    countDiv.style.marginTop = '8px';
    countDiv.style.fontSize = '12px';
    countDiv.style.color = 'var(--accent)';
    countDiv.textContent = `${selectedImages.length} image(s) selected`;
    wrap.appendChild(countDiv);
  }
}

function removeImage(index) {
  selectedImages.splice(index, 1);
  displayImagePreviews();
  showToast('Image removed', 'info');
}

function startCamera() {
  const video = document.getElementById('cameraPreview');
  const captureBtn = document.getElementById('captureBtn');

  navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
    .then((stream) => {
      cameraStream = stream;
      video.srcObject = stream;
      video.style.display = 'block';
      video.play();
      captureBtn.style.display = 'block';
      document.getElementById('takeCameraBtn').textContent = '❌ Close Camera';
      document.getElementById('takeCameraBtn').onclick = stopCamera;
    })
    .catch((err) => {
      showToast('Camera permission denied or not available', 'error');
      console.error(err);
    });
}

function stopCamera() {
  const video = document.getElementById('cameraPreview');
  const captureBtn = document.getElementById('captureBtn');

  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  video.style.display = 'none';
  captureBtn.style.display = 'none';
  document.getElementById('takeCameraBtn').textContent = '📹 Take Photo';
  document.getElementById('takeCameraBtn').onclick = startCamera;
}

function capturePhoto() {
  const video = document.getElementById('cameraPreview');
  if (!video || !video.videoWidth || !video.videoHeight) {
    showToast('Camera is not ready yet', 'error');
    return;
  }

  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0);

  canvas.toBlob((blob) => {
    if (!blob) {
      showToast('Failed to capture photo', 'error');
      return;
    }
    const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
    selectedImages.push(file);
    displayImagePreviews();
    showToast('✓ Photo captured', 'success');
    stopCamera();
  }, 'image/jpeg', 0.8);
}

/* ── INIT ── */
document.addEventListener('DOMContentLoaded', () => {
  const imageInput = document.getElementById('imageInput');
  if (imageInput) {
    imageInput.addEventListener('change', handleImageSelection);
  }

  const locInput = document.getElementById('locationInput');
  if (locInput) {
    locInput.addEventListener('input', () => {
      if (locInput.value.trim() !== lastAutoLocationText) {
        userLocation = null;
      }
    });
  }

  const saved = localStorage.getItem('selectedService');
  if (saved) {
    const radio = document.querySelector(`input[name="serviceType"][value="${CSS.escape(saved)}"]`);
    if (radio) {
      radio.checked = true;
      radio.closest('.service-opt').style.borderColor = 'var(--accent)';
    }
    localStorage.removeItem('selectedService');
  }
  detectLocation();
});

window.addEventListener('googleMapsLoaded', () => {
  if (userLocation) updateEmergencyMap(userLocation);
});
window.addEventListener('googleMapsUnavailable', () => {
  useMapFallback = true;
  if (userLocation) {
    window.showMapFallback(document.getElementById('emergencyMap'), userLocation);
  }
}, { once: true });
