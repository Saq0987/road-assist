/* ============================================
   RoadAssist — js/apiLoader.js
   Dynamically load Google Maps API from backend
   ============================================ */

window.showMapFallback = function (mapElement, location) {
  if (!mapElement) return;

  const lat = Number.isFinite(location?.lat) ? location.lat : 17.385;
  const lng = Number.isFinite(location?.lng) ? location.lng : 78.4867;
  const bounds = `${lng - 0.025}%2C${lat - 0.02}%2C${lng + 0.025}%2C${lat + 0.02}`;
  const iframe = document.createElement('iframe');
  iframe.title = 'OpenStreetMap';
  iframe.src = `https://www.openstreetmap.org/export/embed.html?bbox=${bounds}&layer=mapnik&marker=${lat}%2C${lng}`;
  iframe.style.cssText = 'display:block;width:100%;height:100%;border:0;';
  mapElement.replaceChildren(iframe);
};

function notifyGoogleMapsUnavailable(reason) {
  window.dispatchEvent(new CustomEvent('googleMapsUnavailable', { detail: { reason } }));
}

async function loadGoogleMapsAPI() {
  try {
    const apiBase = window.API_BASE || (
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
        ? 'http://localhost:5000/api'
        : `${window.location.origin}/api`
    );
    const response = await fetch(`${apiBase}/config/maps`, {
      headers: { 'bypass-tunnel-reminder': 'true' }
    });
    if (!response.ok) {
      throw new Error(`Maps config request failed (${response.status})`);
    }
    const data = await response.json();

    if (!data.apiKey) {
      const error = data.error || 'Google Maps API key not available';
      console.error(error);
      notifyGoogleMapsUnavailable(error);
      return false;
    }

    if (window.google?.maps) {
      window.dispatchEvent(new CustomEvent('googleMapsLoaded'));
      return true;
    }

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(data.apiKey)}&libraries=places,geometry`;
    script.defer = true;
    script.async = true;
    script.onload = () => window.dispatchEvent(new CustomEvent('googleMapsLoaded'));
    script.onerror = () => {
      const error = 'Failed to load Google Maps JavaScript API';
      console.error(error);
      notifyGoogleMapsUnavailable(error);
    };
    document.head.appendChild(script);

    return true;
  } catch (error) {
    console.error('Error loading Google Maps API key:', error);
    notifyGoogleMapsUnavailable(error.message);
    return false;
  }
}

// Load the API when the DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', loadGoogleMapsAPI);
} else {
  loadGoogleMapsAPI();
}
