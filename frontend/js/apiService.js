/* ============================================
   RoadAssist — js/apiService.js
   Complete API service layer with all endpoints
   ============================================ */

(function () {
  const defaultBase =
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? 'http://localhost:5000/api'
      : `${window.location.origin}/api`;

  window.API_BASE = window.API_BASE || defaultBase;
})();

class APIService {
  constructor() {
    this.baseURL = window.API_BASE;
  }

  getToken() {
    return localStorage.getItem('ra_token');
  }

  setToken(token) {
    localStorage.setItem('ra_token', token);
  }

  getUser() {
    try {
      const user = localStorage.getItem('ra_user');
      return user ? JSON.parse(user) : null;
    } catch {
      this.clearAuth();
      return null;
    }
  }

  setUser(user) {
    localStorage.setItem('ra_user', JSON.stringify(user));
  }

  clearAuth() {
    localStorage.removeItem('ra_token');
    localStorage.removeItem('ra_user');
  }

  _handleUnauthorized(endpoint) {
    const isAuthEndpoint =
      endpoint.startsWith('/auth/login') || endpoint.startsWith('/auth/register');
    if (isAuthEndpoint) return;

    this.clearAuth();
    const profilePath = window.location.pathname.includes('/pages/')
      ? 'profile.html'
      : '/pages/profile.html';
    if (!window.location.pathname.endsWith('profile.html')) {
      window.location.href = profilePath;
    }
  }

  /**
   * Make API request with authentication
   */
  async request(endpoint, method = 'GET', body = null) {
    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
        'bypass-tunnel-reminder': 'true'
      }
    };

    const token = this.getToken();
    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    if (body !== null && body !== undefined) {
      options.body = JSON.stringify(body);
    }

    try {
      const response = await fetch(`${this.baseURL}${endpoint}`, options);
      const text = await response.text();
      let data = {};
      if (text) {
        try { data = JSON.parse(text); } catch { data = { message: text }; }
      }

      if (!response.ok) {
        if (response.status === 401) {
          this._handleUnauthorized(endpoint);
        }
        throw new Error(data.message || data.error || `HTTP ${response.status}`);
      }

      return data;
    } catch (error) {
      console.error(`API Error (${method} ${endpoint}):`, error);
      throw error;
    }
  }

  /**
   * Upload files (FormData)
   */
  async uploadFiles(endpoint, files) {
    const formData = new FormData();

    if (Array.isArray(files)) {
      files.forEach((file) => {
        formData.append('images', file);
      });
    } else {
      formData.append('images', files);
    }

    const options = {
      method: 'POST',
      headers: {
        'bypass-tunnel-reminder': 'true'
      }
    };

    const token = this.getToken();
    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${this.baseURL}${endpoint}`, {
        ...options,
        body: formData
      });
      const text = await response.text();
      let data = {};
      if (text) {
        try { data = JSON.parse(text); } catch { data = { message: text }; }
      }

      if (!response.ok) {
        if (response.status === 401) {
          this._handleUnauthorized(endpoint);
        }
        throw new Error(data.message || data.error || `HTTP ${response.status}`);
      }

      return data;
    } catch (error) {
      console.error(`Upload Error (${endpoint}):`, error);
      throw error;
    }
  }

  // ==================== AUTH ====================

  async register(name, email, phone, password) {
    const data = await this.request('/auth/register', 'POST', {
      name, email, phone, password
    });
    if (data.data) {
      this.setToken(data.data.token);
      this.setUser(data.data.user);
    }
    return data;
  }

  async login(email, password) {
    const data = await this.request('/auth/login', 'POST', {
      email, password
    });
    if (data.data) {
      this.setToken(data.data.token);
      this.setUser(data.data.user);
    }
    return data;
  }

  async getMe() {
    return this.request('/auth/me', 'GET');
  }

  async updateFCMToken(fcmToken) {
    return this.request('/auth/fcm-token', 'PATCH', { fcmToken });
  }

  // ==================== REQUESTS ====================

  async createRequest(payload) {
    return this.request('/requests', 'POST', payload);
  }

  async getRequests(page = 1, limit = 10, status = null) {
    let url = `/requests?page=${page}&limit=${limit}`;
    if (status) url += `&status=${encodeURIComponent(status)}`;
    return this.request(url, 'GET');
  }

  async getRequest(requestId) {
    return this.request(`/requests/${requestId}`, 'GET');
  }

  async updateRequestStatus(requestId, status) {
    return this.request(`/requests/${requestId}/status`, 'PATCH', { status });
  }

  async rateRequest(requestId, rating, feedback) {
    return this.request(`/requests/${requestId}/rate`, 'POST', {
      rating, feedback
    });
  }

  async uploadRequestImages(requestId, files) {
    return this.uploadFiles(`/requests/${requestId}/images`, files);
  }

  async getRequestImages(requestId) {
    return this.request(`/requests/${requestId}/images`, 'GET');
  }

  // ==================== USERS ====================

  async getProfile() {
    return this.request('/users/profile', 'GET');
  }

  async updateProfile(name, phone) {
    return this.request('/users/profile', 'PATCH', { name, phone });
  }

  async changePassword(currentPassword, newPassword) {
    return this.request('/users/password', 'PATCH', {
      currentPassword, newPassword
    });
  }

  // ==================== PROVIDERS ====================

  async getProviders() {
    return this.request('/providers', 'GET');
  }

  async registerProvider(payload) {
    return this.request('/providers', 'POST', payload);
  }

  async getMyProviderProfile() {
    return this.request('/providers/me', 'GET');
  }

  async getMyProviderRequests(status = null) {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request(`/providers/me/requests${qs}`, 'GET');
  }

  async getProviderInfo(providerId) {
    return this.request(`/providers/${providerId}`, 'GET');
  }

  async updateProviderAvailability() {
    return this.request('/providers/availability', 'PATCH');
  }

  async updateProviderLocation(lat, lng, speed = null, heading = null) {
    return this.request('/providers/location', 'PATCH', { lat, lng, speed, heading });
  }

  /**
   * Fetch a protected request image with Authorization header and return a Blob URL
   */
  async fetchProtectedImageUrl(imagePath) {
    const token = this.getToken();
    const resolvedUrl = imagePath.startsWith('http')
      ? imagePath
      : `${this.baseURL.replace(/\/api$/, '')}${imagePath.startsWith('/') ? '' : '/'}${imagePath}`;

    const res = await fetch(resolvedUrl, {
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
        'bypass-tunnel-reminder': 'true'
      }
    });
    if (!res.ok) throw new Error(`Failed to load image (${res.status})`);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }

  // ==================== ANALYTICS ====================

  async getRiskInsights() {
    return this.request('/analytics/risk-insights', 'GET');
  }

  // ==================== CONFIG ====================

  async getGoogleMapsKey() {
    return this.request('/config/maps', 'GET');
  }

  // ==================== NOTIFICATIONS ====================

  async getVAPIDKey() {
    return this.request('/notifications/vapid-public-key', 'GET');
  }

  async subscribeToPushNotifications(subscription) {
    return this.request('/notifications/subscribe', 'POST', {
      subscription: subscription.toJSON(),
      userAgent: navigator.userAgent
    });
  }

  async unsubscribeFromNotifications(endpoint) {
    return this.request('/notifications/unsubscribe', 'POST', {
      endpoint
    });
  }

  async getPushSubscriptions() {
    return this.request('/notifications/subscriptions', 'GET');
  }

  async deletePushSubscription(subscriptionId) {
    return this.request(`/notifications/subscriptions/${subscriptionId}`, 'DELETE');
  }

  // ==================== ADMIN ====================

  async getAdminDashboard() {
    return this.request('/admin/stats', 'GET');
  }

  async getAllRequests(page = 1, limit = 50) {
    return this.request(`/admin/requests?page=${page}&limit=${limit}`, 'GET');
  }

  async assignRequest(requestId, providerId = null) {
    return this.request(`/admin/requests/${requestId}/assign`, 'PATCH', providerId ? { providerId } : {});
  }

  async getAllUsers(page = 1, limit = 50) {
    return this.request(`/admin/users?page=${page}&limit=${limit}`, 'GET');
  }

  async deactivateUser(userId) {
    return this.request(`/admin/users/${userId}`, 'DELETE');
  }

  async getAllProviders() {
    return this.request('/admin/providers', 'GET');
  }

  async verifyProvider(providerId) {
    return this.request(`/admin/providers/${providerId}/verify`, 'PATCH');
  }
}

// Create global instance
window.api = new APIService();
