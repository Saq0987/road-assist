/* ============================================
   Example: Integrating Push Notifications
   Add this to your request handling logic
   ============================================ */

// Example 1: When a provider accepts a request
// Add this to your requests route or controller

const express = require('express');
const router = express.Router();
const { Request, Provider, User } = require('../models');
const { sendProviderAcceptedNotification } = require('../utils/pushNotifications');
const { authenticateToken } = require('../middleware/auth');

// Example endpoint: POST /api/requests/:requestId/accept
router.post('/:requestId/accept', authenticateToken, async (req, res) => {
  try {
    const { requestId } = req.params;
    const providerId = req.user.id; // Assuming provider is authenticated
    
    // Find the request
    const request = await Request.findByPk(requestId, {
      include: ['user', { model: Provider, as: 'provider' }]
    });
    
    if (!request) {
      return res.status(404).json({ error: 'Request not found' });
    }
    
    // Update request
    request.providerId = providerId;
    request.status = 'assigned';
    await request.save();
    
    // Get provider details
    const provider = await Provider.findByPk(providerId, {
      include: { model: User, as: 'user' }
    });
    
    // ✅ Send push notification to the user who created the request
    const notificationResult = await sendProviderAcceptedNotification(
      request.userId,
      provider,
      request
    );
    
    console.log(`Notification sent to user ${request.userId}:`, notificationResult);
    
    // Also emit Socket.IO event for real-time update
    const io = req.app.get('io');
    io.to(`request:${requestId}`).emit('provider:accepted', {
      providerId: provider.id,
      providerName: provider.name,
      status: 'assigned'
    });
    
    res.json({ 
      success: true, 
      message: 'Request accepted', 
      request,
      notificationSent: notificationResult.success > 0
    });
    
  } catch (error) {
    console.error('Error accepting request:', error);
    res.status(500).json({ error: error.message });
  }
});

// Example 2: When a provider arrives at location
// Add this to your location update handler

router.post('/:requestId/arrived', authenticateToken, async (req, res) => {
  try {
    const { requestId } = req.params;
    const providerId = req.user.id;
    
    const request = await Request.findByPk(requestId, {
      include: ['user']
    });
    
    if (!request) {
      return res.status(404).json({ error: 'Request not found' });
    }
    
    // Update status
    request.status = 'arrived';
    await request.save();
    
    // Get provider details
    const provider = await Provider.findByPk(providerId, {
      include: { model: User, as: 'user' }
    });
    
    // ✅ Send push notification
    const notificationResult = await sendProviderArrivedNotification(
      request.userId,
      provider,
      request
    );
    
    console.log(`Arrival notification sent to user ${request.userId}:`, notificationResult);
    
    // Socket.IO event
    const io = req.app.get('io');
    io.to(`request:${requestId}`).emit('provider:arrived', {
      providerId: provider.id,
      status: 'arrived'
    });
    
    res.json({ 
      success: true, 
      message: 'Status updated to arrived',
      notificationSent: notificationResult.success > 0
    });
    
  } catch (error) {
    console.error('Error updating status:', error);
    res.status(500).json({ error: error.message });
  }
});

// Example 3: Generic status change notification
const { sendStatusChangeNotification } = require('../utils/pushNotifications');

async function updateRequestStatus(requestId, newStatus, userId) {
  try {
    const request = await Request.findByPk(requestId);
    
    if (!request) {
      throw new Error('Request not found');
    }
    
    request.status = newStatus;
    await request.save();
    
    // ✅ Send notification on status change
    const notificationResult = await sendStatusChangeNotification(
      userId,
      newStatus,
      request
    );
    
    console.log(`Status change notification sent:`, notificationResult);
    
    return true;
  } catch (error) {
    console.error('Error:', error);
    throw error;
  }
}

module.exports = router;

/* ============================================
   IMPORTANT NOTES:
   
   1. Always import push notification functions:
      const { 
        sendPushToUser,
        sendProviderAcceptedNotification,
        sendProviderArrivedNotification,
        sendStatusChangeNotification 
      } = require('../utils/pushNotifications');
   
   2. Keep Socket.IO events AND push notifications
      - Use Socket.IO for instant updates when app is open
      - Use Push Notifications for when app/tab is closed
   
   3. Handle push notification errors gracefully
      - Never let notification failure break the request
      - Log results for debugging
   
   4. Test thoroughly:
      - Background tab closed
      - Multiple browser tabs
      - Different browsers
      - Slow network conditions
   
   5. Consider adding:
      - Retry logic for failed sends
      - Notification preferences per user
      - Rate limiting to avoid spam
      - Analytics on notification engagement
   ============================================ */
