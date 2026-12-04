/* ============================================
   RoadAssist — js/notificationManager.js
   Handle push notification subscriptions
   ============================================ */

class NotificationManager {
  constructor() {
    this.serviceWorkerRegistration = null;
    this.subscription = null;
    this.isSupported = 'serviceWorker' in navigator && 'PushManager' in window;
    this.isNotificationAPISupported = 'Notification' in window;
  }

  /**
   * Initialize notification system
   */
  async init() {
    if (!this.isSupported || !this.isNotificationAPISupported) {
      console.log('[Notifications] Push notifications not supported in this browser');
      return false;
    }

    try {
      this.serviceWorkerRegistration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/'
      });
      console.log('[Notifications] Service Worker registered successfully');

      const existingSubscription = await this.serviceWorkerRegistration.pushManager.getSubscription();
      if (existingSubscription) {
        this.subscription = existingSubscription;
      }

      return true;
    } catch (error) {
      console.error('[Notifications] Failed to initialize:', error);
      return false;
    }
  }

  /**
   * Request notification permission
   */
  async requestPermission() {
    if (!this.isNotificationAPISupported) {
      return false;
    }

    try {
      const permission = await Notification.requestPermission();
      return permission === 'granted';
    } catch (error) {
      console.error('[Notifications] Error requesting permission:', error);
      return false;
    }
  }

  /**
   * Subscribe to push notifications
   */
  async subscribe() {
    if (!this.isSupported || !this.serviceWorkerRegistration) {
      return false;
    }

    const token = window.api?.getToken() || localStorage.getItem('ra_token');
    if (!token) {
      console.log('[Notifications] No auth token found, skipping subscription');
      return false;
    }

    try {
      const { publicKey } = await window.api.getVAPIDKey();
      if (!publicKey) {
        throw new Error('Could not get VAPID public key');
      }

      const subscription = await this.serviceWorkerRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.urlBase64ToUint8Array(publicKey)
      });

      await window.api.subscribeToPushNotifications(subscription);
      this.subscription = subscription;
      localStorage.setItem('pushNotificationsEnabled', 'true');
      return true;
    } catch (error) {
      console.error('[Notifications] Subscription failed:', error);
      return false;
    }
  }

  /**
   * Unsubscribe from push notifications
   */
  async unsubscribe() {
    if (!this.subscription) {
      return false;
    }

    try {
      await window.api.unsubscribeFromNotifications(this.subscription.endpoint);
      await this.subscription.unsubscribe();
      this.subscription = null;
      localStorage.removeItem('pushNotificationsEnabled');
      return true;
    } catch (error) {
      console.error('[Notifications] Unsubscription failed:', error);
      return false;
    }
  }

  isSubscribed() {
    return this.subscription !== null;
  }

  urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding)
      .replace(/-/g, '+')
      .replace(/_/g, '/');

    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);

    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  async showTestNotification() {
    if (!this.serviceWorkerRegistration) return;

    try {
      await this.serviceWorkerRegistration.showNotification('Test Notification', {
        body: 'This is a test notification from RoadAssist',
        icon: '/notification-icon.png',
        tag: 'test-notification'
      });
    } catch (error) {
      console.error('[Notifications] Failed to show test notification:', error);
    }
  }
}

if (typeof window !== 'undefined') {
  window.notificationManager = new NotificationManager();

  document.addEventListener('DOMContentLoaded', async () => {
    await window.notificationManager.init();

    const wasEnabled = localStorage.getItem('pushNotificationsEnabled');
    const token = window.api?.getToken() || localStorage.getItem('ra_token');
    if (wasEnabled === 'true' && token && Notification.permission === 'granted') {
      await window.notificationManager.subscribe();
    }
  });
}
