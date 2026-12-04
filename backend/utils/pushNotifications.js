/* ============================================
   RoadAssist — utils/pushNotifications.js
   Web Push Notification handler
   ============================================ */

const webpush = require('web-push');
const { PushSubscription } = require('../models');

// Set VAPID keys (set in .env or generate at startup)
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(
    process.env.VAPID_EMAIL || 'admin@roadassist.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}

/**
 * Send push notification to a single user
 * @param {string} userId - User UUID
 * @param {object} notification - { title, body, icon, badge, data }
 */
async function sendPushToUser(userId, notification) {
  try {
    const subscriptions = await PushSubscription.findAll({ where: { userId } });
    
    if (!subscriptions || subscriptions.length === 0) {
      console.log(`No push subscriptions for user ${userId}`);
      return { success: 0, failed: 0 };
    }

    const payload = JSON.stringify({
      title: notification.title,
      body: notification.body,
      icon: notification.icon || '/notification-icon.png',
      badge: notification.badge || '/notification-badge.png',
      tag: notification.tag || 'roadassist-notification',
      requireInteraction: notification.requireInteraction || false,
      data: notification.data || {}
    });

    let success = 0;
    let failed = 0;

    for (const sub of subscriptions) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth
            }
          },
          payload
        );
        success++;
      } catch (error) {
        if (error.statusCode === 410) {
          // Subscription no longer valid, delete it
          await sub.destroy();
          failed++;
        } else {
          console.error(`Failed to send notification to ${userId}:`, error.message);
          failed++;
        }
      }
    }

    return { success, failed };
  } catch (error) {
    console.error('Error sending push notifications:', error);
    return { success: 0, failed: 0, error: error.message };
  }
}

/**
 * Send push notification to multiple users
 * @param {array} userIds - Array of User UUIDs
 * @param {object} notification - Notification payload
 */
async function sendPushToUsers(userIds, notification) {
  const results = [];
  for (const userId of userIds) {
    const result = await sendPushToUser(userId, notification);
    results.push({ userId, ...result });
  }
  return results;
}

/**
 * Send provider accepted notification
 * @param {string} userId - User ID (request creator)
 * @param {object} provider - Provider data
 * @param {object} request - Request data
 */
async function sendProviderAcceptedNotification(userId, provider, request) {
  return sendPushToUser(userId, {
    title: 'Provider Accepted! 🎉',
    body: `${provider.name} has accepted your ${request.serviceType} request!`,
    icon: '/notification-icon.png',
    tag: `request-${request.id}`,
    data: {
      type: 'provider_accepted',
      requestId: request.id,
      providerId: provider.id,
      action: 'open_request'
    }
  });
}

/**
 * Send provider arrived notification
 * @param {string} userId - User ID (request creator)
 * @param {object} provider - Provider data
 * @param {object} request - Request data
 */
async function sendProviderArrivedNotification(userId, provider, request) {
  return sendPushToUser(userId, {
    title: 'Provider Arrived! 📍',
    body: `${provider.name} has arrived at your location.`,
    icon: '/notification-icon.png',
    tag: `request-${request.id}`,
    requireInteraction: true,
    data: {
      type: 'provider_arrived',
      requestId: request.id,
      providerId: provider.id,
      action: 'open_request'
    }
  });
}

/**
 * Send status change notification
 * @param {string} userId - User ID (request creator) or provider ID
 * @param {string} status - New status
 * @param {object} request - Request data
 */
async function sendStatusChangeNotification(userId, status, request) {
  const statusMessages = {
    pending: 'Your request is pending...',
    assigned: 'A provider has been assigned!',
    enRoute: 'Provider is on the way!',
    arrived: 'Provider has arrived!',
    completed: 'Service completed! Please rate your experience.',
    cancelled: 'Request has been cancelled.'
  };

  return sendPushToUser(userId, {
    title: `Request ${status.toUpperCase()}`,
    body: statusMessages[status] || `Status changed to ${status}`,
    icon: '/notification-icon.png',
    tag: `request-${request.id}`,
    data: {
      type: 'status_changed',
      requestId: request.id,
      status: status,
      action: 'open_request'
    }
  });
}

/**
 * Register VAPID keys if they don't exist
 */
function generateVAPIDKeys() {
  const vapidKeys = webpush.generateVAPIDKeys();
  return vapidKeys;
}

module.exports = {
  sendPushToUser,
  sendPushToUsers,
  sendProviderAcceptedNotification,
  sendProviderArrivedNotification,
  sendStatusChangeNotification,
  generateVAPIDKeys
};
