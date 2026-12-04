/* ============================================
   RoadAssist — routes/providers.js
   GET    /api/providers              - List verified providers
   GET    /api/providers/nearby       - Nearby providers
   GET    /api/providers/:id          - Provider public profile
   POST   /api/providers              - Register as provider
   PATCH  /api/providers/location     - Update live location
   PATCH  /api/providers/availability - Toggle availability
   ============================================ */

const router = require('express').Router();
const { Provider, User, Request, LocationLog } = require('../models');
const { protect, requireRole } = require('../middleware/auth');
const { Op } = require('sequelize');
const { VALID_SERVICE_TYPES, parseServiceTypes } = require('../utils/accessControl');

/* Haversine formula (in km) */
function haversine(lat1, lng1, lat2, lng2) {
  if (!Number.isFinite(Number(lat1)) || !Number.isFinite(Number(lng1)) ||
      !Number.isFinite(Number(lat2)) || !Number.isFinite(Number(lng2))) return null;
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return +(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2);
}

/* ── LIST VERIFIED PROVIDERS (public, no PII) ── */
router.get('/', async (req, res) => {
  try {
    const providers = await Provider.findAll({
      where: { isVerified: true },
      attributes: ['id', 'name', 'serviceTypes', 'rating', 'totalJobs', 'isAvailable', 'currentLat', 'currentLng', 'coverageRadius'],
      order: [['rating', 'DESC']]
    });
    res.json({ success: true, data: providers, count: providers.length });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── GET NEARBY PROVIDERS (no phone/email PII) ── */
router.get('/nearby', async (req, res) => {
  try {
    const { lat = 17.385, lng = 78.4867, radius = 15, type } = req.query;
    const userLat = parseFloat(lat);
    const userLng = parseFloat(lng);
    const maxRadius = parseFloat(radius);

    if (!Number.isFinite(userLat) || userLat < -90 || userLat > 90 ||
        !Number.isFinite(userLng) || userLng < -180 || userLng > 180 ||
        !Number.isFinite(maxRadius) || maxRadius <= 0) {
      return res.status(400).json({ success: false, message: 'Valid lat, lng, and radius are required' });
    }

    let providers = await Provider.findAll({
      where: { isAvailable: true, isVerified: true },
      attributes: ['id', 'name', 'serviceTypes', 'rating', 'totalJobs', 'isAvailable', 'currentLat', 'currentLng', 'coverageRadius']
    });

    const normalizedType = type ? String(type).trim().toLowerCase() : null;

    providers = providers
      .filter((p) => !normalizedType || parseServiceTypes(p.serviceTypes).includes(normalizedType))
      .map((p) => {
        const dist = haversine(userLat, userLng, Number(p.currentLat), Number(p.currentLng));
        return { ...p.toJSON(), distance: dist };
      })
      .filter((p) => p.distance !== null && p.distance <= maxRadius)
      .sort((a, b) => {
        const scoreA = (1 / (a.distance + 0.1)) * 0.6 + (a.rating / 5) * 0.4;
        const scoreB = (1 / (b.distance + 0.1)) * 0.6 + (b.rating / 5) * 0.4;
        return scoreB - scoreA;
      });

    res.json({ success: true, data: providers, count: providers.length });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── REGISTER AS PROVIDER ── */
router.post('/', protect, async (req, res) => {
  try {
    const existing = await Provider.findOne({ where: { userId: req.user.id } });
    if (existing) return res.status(409).json({ success: false, message: 'Already registered as provider' });

    const { name, serviceTypes, vehicleInfo, coverageRadius } = req.body;
    const validTypes = parseServiceTypes(serviceTypes).filter((t) => VALID_SERVICE_TYPES.includes(t));
    if (validTypes.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one valid serviceType is required' });
    }

    const provider = await Provider.create({
      userId: req.user.id,
      name: (name && String(name).trim()) || req.user.name,
      phone: req.user.phone,
      serviceTypes: validTypes,
      vehicleInfo,
      coverageRadius: Number(coverageRadius) > 0 ? Number(coverageRadius) : 20
    });

    if (req.user.role === 'user') {
      await req.user.update({ role: 'provider' });
    }

    res.status(201).json({ success: true, data: provider });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── UPDATE LIVE LOCATION ── */
router.patch('/location', protect, requireRole('provider', 'admin'), async (req, res) => {
  try {
    const lat = Number(req.body.lat);
    const lng = Number(req.body.lng);
    const speed = req.body.speed !== undefined ? Number(req.body.speed) : null;
    const heading = req.body.heading !== undefined ? Number(req.body.heading) : null;

    if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
        !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return res.status(400).json({ success: false, message: 'Valid lat and lng are required' });
    }

    const provider = await Provider.findOne({ where: { userId: req.user.id } });
    if (!provider) return res.status(404).json({ success: false, message: 'Provider profile not found' });

    await provider.update({ currentLat: lat, currentLng: lng });

    const io = req.app.get('io');
    const activeReqs = await Request.findAll({
      where: { providerId: provider.id, status: { [Op.in]: ['assigned', 'enRoute', 'arrived'] } }
    });

    activeReqs.forEach((r) => {
      io.to(`request:${r.id}`).emit('provider:location', {
        providerId: provider.id,
        lat,
        lng,
        speed,
        heading
      });
    });

    // Notify admin room only (do not broadcast globally to anonymous sockets)
    io.to('admin').emit('provider:location', { providerId: provider.id, lat, lng });

    try {
      await LocationLog.create({
        providerId: provider.id,
        requestId: activeReqs[0]?.id || null,
        lat,
        lng,
        speed: Number.isFinite(speed) ? speed : null,
        heading: Number.isFinite(heading) ? heading : null
      });
    } catch { /* non-critical */ }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── TOGGLE AVAILABILITY ── */
router.patch('/availability', protect, requireRole('provider', 'admin'), async (req, res) => {
  try {
    const provider = await Provider.findOne({ where: { userId: req.user.id } });
    if (!provider) return res.status(404).json({ success: false, message: 'Not found' });
    await provider.update({ isAvailable: !provider.isAvailable });
    res.json({ success: true, data: { isAvailable: provider.isAvailable } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── GET CURRENT PROVIDER PROFILE ── */
router.get('/me', protect, requireRole('provider', 'admin'), async (req, res) => {
  try {
    const provider = await Provider.findOne({
      where: { userId: req.user.id },
      include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email', 'phone', 'role'] }]
    });
    if (!provider) return res.status(404).json({ success: false, message: 'Provider profile not found' });
    res.json({ success: true, data: provider });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── GET CURRENT PROVIDER ASSIGNED REQUESTS ── */
router.get('/me/requests', protect, requireRole('provider', 'admin'), async (req, res) => {
  try {
    const provider = await Provider.findOne({ where: { userId: req.user.id } });
    if (!provider) return res.status(404).json({ success: false, message: 'Provider profile not found' });

    const where = { providerId: provider.id };
    if (req.query.status) where.status = req.query.status;

    const requests = await Request.findAll({
      where,
      include: [{ model: User, as: 'user', attributes: ['id', 'name', 'phone'] }],
      order: [['createdAt', 'DESC']],
      limit: 50
    });

    res.json({ success: true, data: requests, count: requests.length });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── GET PROVIDER PROFILE (public safe fields only, no email/phone) ── */
router.get('/:id', async (req, res) => {
  try {
    const provider = await Provider.findByPk(req.params.id, {
      attributes: ['id', 'name', 'serviceTypes', 'vehicleInfo', 'rating', 'totalJobs', 'isAvailable', 'isVerified', 'coverageRadius'],
      include: [{ model: User, as: 'user', attributes: ['name'] }]
    });
    if (!provider) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, data: provider });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
