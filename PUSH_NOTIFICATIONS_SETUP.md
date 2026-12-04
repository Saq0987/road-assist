# Push Notifications Setup Guide

## Overview
RoadAssist now supports **Web Push Notifications** using the Web Push API standard. Users will receive browser notifications when:
- ✅ A provider accepts their emergency request
- ✅ A provider arrives at their location  
- ✅ Their request status changes

These notifications work even when the page is closed (PWA-style).

## Architecture

### Backend Components
- **`utils/pushNotifications.js`** - Core push notification sending logic
- **`routes/notifications.js`** - API endpoints for subscription management
- **`models/PushSubscription`** - Stores user push subscriptions in database

### Frontend Components
- **`js/notificationManager.js`** - Handles registration & subscription logic
- **`sw.js`** - Service Worker that receives & displays notifications
- **`manifest.json`** - PWA manifest with app info

## Setup Instructions

### Step 1: Generate VAPID Keys (One time)

Run this command in the backend directory:

```bash
node -e "const wp = require('web-push'); const keys = wp.generateVAPIDKeys(); console.log('PUBLIC KEY:', keys.publicKey); console.log('PRIVATE KEY:', keys.privateKey);"
```

This will output something like:
```
PUBLIC KEY: BLx2K5V...xY8=
PRIVATE KEY: lk9X2P...9mK=
```

### Step 2: Update Environment Variables

Copy `backend/.env.example` to `backend/.env` and add the VAPID keys:

```env
VAPID_EMAIL=admin@roadassist.com
VAPID_PUBLIC_KEY=<paste your public key>
VAPID_PRIVATE_KEY=<paste your private key>
```

### Step 3: Run Database Migration

The `PushSubscription` model is already in `models/index.js`. When you sync the database, it will create the `push_subscriptions` table:

```bash
npm run migrate
```

Or if using raw Sequelize:
```javascript
await sequelize.sync({ alter: true });
```

### Step 4: Restart Backend

```bash
npm start
# or for development:
npm run dev
```

## API Endpoints

### Get VAPID Public Key
```http
GET /api/notifications/vapid-public-key
```

### Subscribe to Push Notifications
```http
POST /api/notifications/subscribe
Authorization: Bearer <token>
Content-Type: application/json

{
  "subscription": {
    "endpoint": "https://fcm.googleapis.com/...",
    "keys": {
      "p256dh": "...",
      "auth": "..."
    }
  },
  "userAgent": "Mozilla/5.0..."
}
```

### Get User Subscriptions
```http
GET /api/notifications/subscriptions
Authorization: Bearer <token>
```

### Unsubscribe
```http
POST /api/notifications/unsubscribe
Authorization: Bearer <token>
Content-Type: application/json

{
  "endpoint": "https://fcm.googleapis.com/..."
}
```

### Delete Subscription
```http
DELETE /api/notifications/subscriptions/<subscription-id>
Authorization: Bearer <token>
```

## Frontend Usage

### Automatic Initialization
The `notificationManager.js` automatically:
1. Registers the service worker on page load
2. Requests notification permission
3. Re-subscribes if user previously enabled notifications

### Manual Control
```javascript
// Initialize
await window.notificationManager.init();

// Request permission
const allowed = await window.notificationManager.requestPermission();

// Subscribe to notifications
await window.notificationManager.subscribe();

// Check if subscribed
const isSubscribed = window.notificationManager.isSubscribed();

// Unsubscribe
await window.notificationManager.unsubscribe();

// Test notification
await window.notificationManager.showTestNotification();
```

## Integration with Request Handlers

### When Provider Accepts Request
In your request acceptance handler (e.g., `controllers/requests.js`):

```javascript
const { sendProviderAcceptedNotification } = require('../utils/pushNotifications');

// Inside your provider acceptance logic:
await sendProviderAcceptedNotification(request.userId, provider, request);
```

### When Provider Arrives
```javascript
const { sendProviderArrivedNotification } = require('../utils/pushNotifications');

await sendProviderArrivedNotification(request.userId, provider, request);
```

### When Status Changes
```javascript
const { sendStatusChangeNotification } = require('../utils/pushNotifications');

await sendStatusChangeNotification(request.userId, newStatus, request);
```

## Notification Payload Example

```javascript
{
  title: "Provider Accepted! 🎉",
  body: "John Doe has accepted your fuel request!",
  icon: "/notification-icon.png",
  badge: "/notification-badge.png",
  tag: "request-abc123",
  requireInteraction: false,
  data: {
    type: "provider_accepted",
    requestId: "abc123",
    providerId: "xyz789",
    action: "open_request"
  }
}
```

## Testing

### 1. Enable Notifications in Browser
- Open any page of the app
- Browser will request notification permission → click "Allow"

### 2. Test Notification Popup
```javascript
await window.notificationManager.showTestNotification();
```

### 3. Check Subscriptions
```javascript
// In browser console
fetch('/api/notifications/subscriptions', {
  headers: { 'Authorization': `Bearer ${localStorage.getItem('authToken')}` }
}).then(r => r.json()).then(console.log);
```

### 4. Verify Database
```sql
SELECT * FROM push_subscriptions WHERE user_id = '<user-id>';
```

## Troubleshooting

### Notifications Not Working
1. ✅ Check VAPID keys are set in `.env`
2. ✅ Verify Service Worker registered: `chrome://serviceworker-internals/`
3. ✅ Check notification permission granted: 🔒 icon in address bar
4. ✅ Look for errors in browser DevTools Console

### "Subscription no longer valid"
- Browser-managed subscriptions can expire
- Automatically cleaned up when sending fails with 410 status
- User will be re-subscribed on next page load

### VAPID Keys Not Configured
- Error: `VAPID keys not configured`
- Generate new keys and update `.env`
- Restart backend server

## Browser Compatibility

| Browser | Support |
|---------|---------|
| Chrome / Edge | ✅ Full support |
| Firefox | ✅ Full support |
| Safari | ⚠️ Limited (macOS only) |
| Safari iOS | ❌ Not supported |

## Security Notes

- 🔒 VAPID private key should never be exposed publicly
- 🔒 Always use HTTPS in production
- 🔒 Subscriptions are user-specific and require authentication
- 🔒 Endpoints are cleaned up when 410 (Gone) status received

## Files Added/Modified

### New Files
- ✨ `backend/utils/pushNotifications.js` - Push notification utilities
- ✨ `backend/routes/notifications.js` - Notification API routes
- ✨ `frontend/js/notificationManager.js` - Client-side manager
- ✨ `frontend/sw.js` - Service Worker
- ✨ `frontend/manifest.json` - PWA manifest
- ✨ `backend/.env.example` - Environment template

### Modified Files
- 📝 `backend/package.json` - Added `web-push` dependency
- 📝 `backend/server.js` - Added notifications route
- 📝 `backend/models/index.js` - Added PushSubscription model
- 📝 `frontend/pages/*.html` - Added notificationManager script & manifest

## Next Steps

1. Generate VAPID keys and update `.env`
2. Install dependencies: `npm install`
3. Run database migration
4. Add notification calls to request handlers
5. Test with the app

---

**Questions or issues?** Check browser console and server logs for error messages.
