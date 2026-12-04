/* ============================================
   RoadAssist — main.js
   Shared utilities: escaping, theme, nav, toasts, socket
   ============================================ */

window.API_BASE = window.API_BASE || (
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://localhost:5000/api'
    : `${window.location.origin}/api`
);

let socket = null;

/* ── HTML ESCAPE HELPER (XSS prevention) ── */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
window.escapeHtml = escapeHtml;

/* ── TOKEN HELPER (using apiService) ── */
const Auth = {
  getToken: () => window.api?.getToken() || localStorage.getItem('ra_token'),
  setToken: (t) => { window.api?.setToken(t); localStorage.setItem('ra_token', t); },
  getUser:  () => {
    if (window.api?.getUser) return window.api.getUser();
    try { return JSON.parse(localStorage.getItem('ra_user') || 'null'); } catch { return null; }
  },
  setUser:  (u) => { window.api?.setUser(u); localStorage.setItem('ra_user', JSON.stringify(u)); },
  clear:    () => { localStorage.removeItem('ra_token'); localStorage.removeItem('ra_user'); window.api?.clearAuth(); }
};

/* ── API HELPER ── */
async function apiCall(path, method = 'GET', body = null) {
  if (window.api && window.api.request) {
    return window.api.request(path, method, body);
  }
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(Auth.getToken() && { 'Authorization': `Bearer ${Auth.getToken()}` })
    }
  };
  if (body !== null && body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(`${window.API_BASE}${path}`, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'API error');
  return data;
}

/* ── TOAST ── */
function showToast(msg, type = 'info', duration = 4000) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  container.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    t.style.transform = 'translateY(10px)';
    setTimeout(() => t.remove(), 300);
  }, duration);
}

/* ── THEME ── */
function initTheme() {
  const saved = localStorage.getItem('ra_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeButton(saved);
}

function updateThemeButton(theme) {
  const btn = document.getElementById('themeToggle');
  if (btn) {
    btn.textContent = theme === 'dark' ? '☀️' : '🌙';
    btn.setAttribute('title', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('ra_theme', next);
  updateThemeButton(next);
  showToast(`${next === 'dark' ? '🌙' : '☀️'} Switched to ${next} mode`, 'success');
}

/* ── NAV ── */
function initNav() {
  const btn = document.getElementById('themeToggle');
  if (btn) {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleTheme();
    });
  }

  const ham = document.getElementById('hamburger');
  const links = document.querySelector('.nav-links');
  if (ham && links) {
    ham.addEventListener('click', () => links.classList.toggle('open'));
  }

  window.addEventListener('scroll', () => {
    const nav = document.getElementById('navbar');
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 20);
  });
}

/* ── COUNTER ANIMATION ── */
function animateCounters() {
  document.querySelectorAll('.stat-num').forEach((el) => {
    const target = +el.getAttribute('data-target');
    let current = 0;
    const step = target / 60;
    const timer = setInterval(() => {
      current = Math.min(current + step, target);
      el.textContent = Math.floor(current).toLocaleString();
      if (current >= target) clearInterval(timer);
    }, 20);
  });
}

/* ── SOCKET INIT ── */
function initSocket() {
  if (typeof io === 'undefined') {
    return null;
  }

  const socketURL = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://localhost:5000'
    : window.location.origin;

  socket = io(socketURL, {
    auth: { token: Auth.getToken() },
    transports: ['websocket', 'polling'],
    reconnectionDelay: 1000,
    reconnection: true,
    reconnectionAttempts: 5
  });

  socket.on('connect', () => {
    console.log('✓ Socket connected:', socket.id);
    const user = Auth.getUser();
    if (user?.role === 'admin') {
      socket.emit('join:admin');
    } else if (user?.role === 'provider') {
      socket.emit('join:provider');
    }
  });

  socket.on('disconnect', () => {
    console.log('⊗ Socket disconnected');
  });

  socket.on('connect_error', (error) => {
    console.error('Socket connection error:', error);
  });

  socket.on('notification', ({ message, type }) => showToast(message, type));

  socket.on('request:update', (data) => {
    window.dispatchEvent(new CustomEvent('requestUpdate', { detail: data }));
  });

  socket.on('activity:new', (data) => {
    window.dispatchEvent(new CustomEvent('activityNew', { detail: data }));
  });

  socket.on('provider:location', (data) => {
    window.dispatchEvent(new CustomEvent('providerLocation', { detail: data }));
  });

  return socket;
}

/* ── REQUEST SERVICE ── */
function requestService(type) {
  const token = Auth.getToken();
  if (!token) {
    showToast('Please log in to request a service', 'error');
    setTimeout(() => { window.location.href = 'profile.html'; }, 1200);
    return;
  }
  localStorage.setItem('selectedService', type);
  window.location.href = 'emergency.html';
}

/* ── KEBAB MENU & SETTINGS ── */
function initKebabMenu() {
  const kebabBtn = document.getElementById('kebabMenu');
  const kebabDropdown = document.getElementById('kebabDropdown');
  const settingsModal = document.getElementById('settingsModal');
  const closeBtn = document.getElementById('closeSettingsModal');
  const saveFavoritesBtn = document.getElementById('saveFavoritesBtn');
  const deleteHistoryBtn = document.getElementById('deleteHistoryBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const confirmDeleteBtn = document.getElementById('confirmDeleteHistoryBtn');

  if (!kebabBtn || !kebabDropdown) return;

  kebabBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    kebabDropdown.classList.toggle('open');
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.kebab-menu') && !e.target.closest('.kebab-dropdown')) {
      kebabDropdown.classList.remove('open');
    }
  });

  if (saveFavoritesBtn) {
    saveFavoritesBtn.addEventListener('click', () => {
      kebabDropdown.classList.remove('open');
      const favorites = JSON.parse(localStorage.getItem('ra_favoriteProviders') || '[]');
      if (favorites.length === 0) {
        showToast('No favorite providers to save yet. Rate providers to save them!', 'info');
      } else {
        showToast(`📌 ${favorites.length} favorite provider(s) saved!`, 'success');
      }
    });
  }

  if (deleteHistoryBtn) {
    deleteHistoryBtn.addEventListener('click', () => {
      kebabDropdown.classList.remove('open');
      if (confirm('Are you sure you want to delete all your service history? This action cannot be undone.')) {
        localStorage.removeItem('ra_requestHistory');
        showToast('🗑️ History deleted successfully!', 'success');
      }
    });
  }

  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => {
      kebabDropdown.classList.remove('open');
      openSettingsModal();
    });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', closeSettingsModal);
  }

  if (confirmDeleteBtn) {
    confirmDeleteBtn.addEventListener('click', () => {
      if (confirm('Delete ALL service history? This cannot be undone.')) {
        localStorage.removeItem('ra_requestHistory');
        localStorage.removeItem('ra_serviceRequests');
        showToast('✓ All history cleared!', 'success');
        loadFavoriteProviders();
      }
    });
  }

  if (settingsModal) {
    settingsModal.addEventListener('click', (e) => {
      if (e.target === settingsModal) {
        closeSettingsModal();
      }
    });
  }
}

function openSettingsModal() {
  const modal = document.getElementById('settingsModal');
  if (modal) {
    modal.classList.add('open');
    loadFavoriteProviders();
  }
}

function closeSettingsModal() {
  const modal = document.getElementById('settingsModal');
  if (modal) {
    modal.classList.remove('open');
  }
}

function loadFavoriteProviders() {
  const container = document.getElementById('favoriteProviders');
  if (!container) return;

  let favorites = [];
  try {
    favorites = JSON.parse(localStorage.getItem('ra_favoriteProviders') || '[]');
  } catch {
    favorites = [];
  }

  if (!Array.isArray(favorites) || favorites.length === 0) {
    container.innerHTML = '<p class="empty-message">No favorite providers saved yet. Rate providers to save them!</p>';
    return;
  }

  container.innerHTML = favorites.map((provider, idx) => `
    <div class="provider-item">
      <div class="provider-info">
        <div class="provider-name">${escapeHtml(provider.name || `Provider ${idx + 1}`)}</div>
        <div class="provider-rating">⭐ ${escapeHtml(provider.rating || 'N/A')} • ${escapeHtml(provider.service || 'Service')}</div>
      </div>
      <button class="provider-remove" onclick="removeFavoriteProvider(${idx})" title="Remove">✕</button>
    </div>
  `).join('');
}

function removeFavoriteProvider(index) {
  let favorites = JSON.parse(localStorage.getItem('ra_favoriteProviders') || '[]');
  favorites.splice(index, 1);
  localStorage.setItem('ra_favoriteProviders', JSON.stringify(favorites));
  loadFavoriteProviders();
  showToast('Provider removed from favorites', 'info');
}

function saveFavoriteProvider(provider) {
  let favorites = JSON.parse(localStorage.getItem('ra_favoriteProviders') || '[]');
  if (!favorites.find((p) => p.id === provider.id)) {
    favorites.push(provider);
    localStorage.setItem('ra_favoriteProviders', JSON.stringify(favorites));
    showToast(`✓ ${provider.name} added to favorites!`, 'success');
  } else {
    showToast(`${provider.name} is already in favorites!`, 'info');
  }
}

/* ── INITIALIZE ── */
initTheme();
initNav();
initKebabMenu();
if (document.querySelector('.stat-num')) animateCounters();
initSocket();
