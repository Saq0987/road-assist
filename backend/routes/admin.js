/* ============================================
   RoadAssist — routes/admin.js
   GET    /api/admin/stats
   GET    /api/admin/requests
   PATCH  /api/admin/requests/:id/assign
   GET    /api/admin/providers
   PATCH  /api/admin/providers/:id/verify
   GET    /api/admin/users
   DELETE /api/admin/users/:id
   ============================================ */

const router = require('express').Router();
const { Op } = require('sequelize');
const { User, Provider, Request } = require('../models');
const { protect, requireRole } = require('../middleware/auth');
const { parseServiceTypes } = require('../utils/accessControl');

const adminOnly = [protect, requireRole('admin')];

/* ── DASHBOARD STATS ── */
router.get('/stats', ...adminOnly, async (req, res) => {
  try {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [totalUsers, totalProviders, verifiedProviders, activeProviders, totalRequests, completedToday, pending] = await Promise.all([
      User.count({ where: { role: 'user' } }),
      Provider.count(),
      Provider.count({ where: { isVerified: true } }),
      Provider.count({ where: { isAvailable: true, isVerified: true } }),
      Request.count(),
      Request.count({
        where: {
          status: 'completed',
          completedAt: { [Op.gte]: startOfToday }
        }
      }),
      Request.count({ where: { status: 'pending' } })
    ]);

    const avgServiceValue = 450;
    const estimatedRevenue = completedToday * avgServiceValue;

    res.json({
      success: true,
      data: {
        totalUsers,
        totalProviders,
        verifiedProviders,
        activeProviders,
        totalRequests,
        completedToday,
        pending,
        estimatedRevenue
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── LIST ALL REQUESTS ── */
router.get('/requests', ...adminOnly, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.serviceType) where.serviceType = req.query.serviceType;

    const { rows, count } = await Request.findAndCountAll({
      where,
      include: [
        { model: User, as: 'user', attributes: ['name', 'email', 'phone'] },
        { model: Provider, as: 'provider', attributes: ['name', 'phone', 'rating'] }
      ],
      order: [['createdAt', 'DESC']],
      limit,
      offset: (page - 1) * limit
    });

    res.json({ success: true, data: rows, meta: { total: count, page } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── ASSIGN PROVIDER TO REQUEST ── */
router.patch('/requests/:id/assign', ...adminOnly, async (req, res) => {
  try {
    const request = await Request.findByPk(req.params.id);
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    if (['completed', 'cancelled'].includes(request.status)) {
      return res.status(400).json({ success: false, message: `Cannot assign a ${request.status} request` });
    }

    let provider = null;
    if (req.body?.providerId) {
      provider = await Provider.findOne({ where: { id: req.body.providerId, isVerified: true } });
    } else {
      const available = await Provider.findAll({
        where: { isAvailable: true, isVerified: true },
        order: [['rating', 'DESC']]
      });
      provider = available.find((p) => parseServiceTypes(p.serviceTypes).includes(request.serviceType)) || available[0] || null;
    }

    if (!provider) {
      return res.status(404).json({ success: false, message: 'No verified available provider found to assign' });
    }

    await request.update({ providerId: provider.id, status: 'assigned' });

    const io = req.app.get('io');
    io.to(`request:${request.id}`).emit('request:update', { requestId: request.id, status: 'assigned', providerId: provider.id });
    io.to(`provider:${provider.id}`).emit('request:new', {
      requestId: request.id,
      requestNumber: request.requestNumber,
      serviceType: request.serviceType,
      lat: Number(request.locationLat),
      lng: Number(request.locationLng),
      phone: request.phone
    });
    io.to('admin').emit('admin:request:update', { requestId: request.id, status: 'assigned' });

    res.json({ success: true, message: `Assigned to ${provider.name}`, data: { request, provider } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── LIST ALL PROVIDERS ── */
router.get('/providers', ...adminOnly, async (req, res) => {
  try {
    const providers = await Provider.findAll({
      include: [{ model: User, as: 'user', attributes: ['name', 'email'] }],
      order: [['createdAt', 'DESC']]
    });
    res.json({ success: true, data: providers });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── VERIFY PROVIDER ── */
router.patch('/providers/:id/verify', ...adminOnly, async (req, res) => {
  try {
    const provider = await Provider.findByPk(req.params.id);
    if (!provider) return res.status(404).json({ success: false, message: 'Not found' });
    await provider.update({ isVerified: true });
    res.json({ success: true, message: 'Provider verified' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── LIST USERS ── */
router.get('/users', ...adminOnly, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));

    const { rows, count } = await User.findAndCountAll({
      attributes: { exclude: ['passwordHash'] },
      order: [['createdAt', 'DESC']],
      limit,
      offset: (page - 1) * limit
    });

    res.json({ success: true, data: rows, meta: { total: count, page } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── DEACTIVATE USER ── */
router.delete('/users/:id', ...adminOnly, async (req, res) => {
  try {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ success: false, message: 'Cannot deactivate your own admin account' });
    }
    const [updated] = await User.update({ isActive: false }, { where: { id: req.params.id } });
    if (!updated) return res.status(404).json({ success: false, message: 'User not found' });
    res.json({ success: true, message: 'User deactivated' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
