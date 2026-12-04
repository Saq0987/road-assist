/* ============================================
   RoadAssist — routes/notifications.js
   Push notification subscription management
   ============================================ */

const express = require('express');
const router = express.Router();
const { PushSubscription } = require('../models');
const { authenticateToken } = require('../middleware/auth');

/**
 * GET /api/notifications/vapid-public-key
 * Get public VAPID key for client-side subscription
 */
router.get('/vapid-public-key', (req, res) => {
  try {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    if (!publicKey) {
      return res.status(500).json({ error: 'VAPID keys not configured' });
    }
    res.json({ publicKey });
  } catch (error) {
    console.error('Error getting VAPID key:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/notifications/subscribe
 * Subscribe user to push notifications
 * Body: { subscription: PushSubscriptionJSON, userAgent: string }
 */
router.post('/subscribe', authenticateToken, async (req, res) => {
  try {
    const { subscription, userAgent } = req.body;
    
    if (!subscription || !subscription.endpoint || !subscription.keys) {
      return res.status(400).json({ error: 'Invalid subscription object' });
    }

    // Check if subscription already exists
    const existing = await PushSubscription.findOne({
      where: { endpoint: subscription.endpoint }
    });

    if (existing) {
      return res.json({ message: 'Already subscribed', subscriptionId: existing.id });
    }

    // Create new subscription
    const pushSub = await PushSubscription.create({
      userId: req.user.id,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      userAgent: userAgent || req.get('user-agent')
    });

    res.status(201).json({
      message: 'Subscription successful',
      subscriptionId: pushSub.id
    });
  } catch (error) {
    console.error('Error subscribing to notifications:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/notifications/unsubscribe
 * Unsubscribe user from push notifications
 * Body: { endpoint: string }
 */
router.post('/unsubscribe', authenticateToken, async (req, res) => {
  try {
    const { endpoint } = req.body;

    if (!endpoint) {
      return res.status(400).json({ error: 'Endpoint required' });
    }

    const deleted = await PushSubscription.destroy({
      where: {
        userId: req.user.id,
        endpoint: endpoint
      }
    });

    if (deleted === 0) {
      return res.status(404).json({ error: 'Subscription not found' });
    }

    res.json({ message: 'Unsubscribed successfully' });
  } catch (error) {
    console.error('Error unsubscribing from notifications:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/notifications/subscriptions
 * Get all subscriptions for current user
 */
router.get('/subscriptions', authenticateToken, async (req, res) => {
  try {
    const subscriptions = await PushSubscription.findAll({
      where: { userId: req.user.id },
      attributes: ['id', 'endpoint', 'createdAt', 'userAgent']
    });

    res.json({ count: subscriptions.length, subscriptions });
  } catch (error) {
    console.error('Error fetching subscriptions:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * DELETE /api/notifications/subscriptions/:id
 * Delete a specific subscription
 */
router.delete('/subscriptions/:id', authenticateToken, async (req, res) => {
  try {
    const deleted = await PushSubscription.destroy({
      where: {
        id: req.params.id,
        userId: req.user.id
      }
    });

    if (deleted === 0) {
      return res.status(404).json({ error: 'Subscription not found' });
    }

    res.json({ message: 'Subscription deleted' });
  } catch (error) {
    console.error('Error deleting subscription:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
