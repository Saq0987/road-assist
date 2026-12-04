/* ============================================
   RoadAssist — sw.js
   Service Worker for Push Notifications
   ============================================ */

// Service Worker install event
self.addEventListener('install', (event) => {
  console.log('[SW] Service Worker installed');
  event.waitUntil(self.skipWaiting());
});

// Service Worker activate event
self.addEventListener('activate', (event) => {
  console.log('[SW] Service Worker activated');
  event.waitUntil(self.clients.claim());
});

// Handle push notifications
self.addEventListener('push', (event) => {
  console.log('[SW] Push notification received:', event);

  if (!event.data) {
    console.log('[SW] No data in push event');
    return;
  }

  let notificationData = {};
  try {
    notificationData = event.data.json();
  } catch (e) {
    notificationData = {
      title: 'RoadAssist Notification',
      body: event.data.text()
    };
  }

  const options = {
    body: notificationData.body,
    icon: notificationData.icon || '/notification-icon.png',
    badge: notificationData.badge || '/notification-badge.png',
    tag: notificationData.tag || 'roadassist-notification',
    requireInteraction: notificationData.requireInteraction || false,
    data: notificationData.data || {},
    actions: [
      {
        action: 'open',
        title: 'Open'
      },
      {
        action: 'close',
        title: 'Close'
      }
    ]
  };

  event.waitUntil(
    self.registration.showNotification(
      notificationData.title || 'RoadAssist',
      options
    )
  );
});

// Handle notification clicks
self.addEventListener('notificationclick', (event) => {
  console.log('[SW] Notification clicked:', event.action);

  event.notification.close();

  const data = event.notification.data || {};
  let url = '/pages/index.html';

  // Determine URL based on notification type
  if (data.action === 'open_request' && data.requestId) {
    url = `/pages/emergency.html?requestId=${data.requestId}`;
  } else if (data.type === 'provider_accepted') {
    url = '/pages/index.html';
  } else if (data.type === 'provider_arrived') {
    url = '/pages/emergency.html';
  }

  // Focus on existing window or open new one
  event.waitUntil(
    clients.matchAll({ type: 'window' }).then((clientList) => {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if (client.url === url && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(url);
      }
    })
  );
});

// Handle notification close
self.addEventListener('notificationclose', (event) => {
  console.log('[SW] Notification closed:', event.notification.tag);
});

// Handle messages from clients
self.addEventListener('message', (event) => {
  console.log('[SW] Message received:', event.data);

  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
