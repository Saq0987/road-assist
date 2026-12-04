/* ============================================
   RoadAssist — routes/requests.js
   POST   /api/requests                     - Create request
   GET    /api/requests                     - List user requests
   GET    /api/requests/:id                 - Get single request
   PATCH  /api/requests/:id/status          - Update status
   POST   /api/requests/:id/rate            - Rate a completed request
   POST   /api/requests/:id/images          - Upload request images
   GET    /api/requests/:id/images          - List request images
   GET    /api/requests/:id/images/:file    - Download request image (authorized)
   DELETE /api/requests/:id/images/:file    - Delete request image
   ============================================ */

const router = require('express').Router();
const axios  = require('axios');
const { Op } = require('sequelize');
const path   = require('path');
const fs     = require('fs');
const { Request, Provider, User } = require('../models');
const { protect } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { body, validationResult } = require('express-validator');
const {
  VALID_SERVICE_TYPES,
  VALID_REQUEST_STATUSES,
  isAdmin,
  getProviderForUser,
  canAccessRequest,
  canUpdateRequestStatus,
  parseServiceTypes,
  normalizePhone
} = require('../utils/accessControl');

/* ── HELPER: Generate request number ── */
const genReqNumber = () => `RA${Date.now().toString(36).toUpperCase()}`;

function parseCoordinate(val, min, max) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function haversine(lat1, lng1, lat2, lng2) {
  if (!Number.isFinite(Number(lat1)) || !Number.isFinite(Number(lng1)) ||
      !Number.isFinite(Number(lat2)) || !Number.isFinite(Number(lng2))) return 9999;
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ── HELPER: Call ML service for best provider ── */
async function getBestProvider(serviceType, lat, lng) {
  const candidates = await Provider.findAll({
    where: { isAvailable: true, isVerified: true }
  });

  const matchingProviders = candidates.filter((p) => {
    const types = parseServiceTypes(p.serviceTypes);
    const plat = Number(p.currentLat);
    const plng = Number(p.currentLng);
    return types.includes(serviceType) && Number.isFinite(plat) && Number.isFinite(plng);
  });

  if (!matchingProviders.length) return null;

  const mlProviders = matchingProviders.map((p) => ({
    id: p.id,
    is_available: Boolean(p.isAvailable),
    lat: Number(p.currentLat),
    lng: Number(p.currentLng),
    rating: Number(p.rating ?? 4.0),
    total_jobs: Number(p.totalJobs ?? 0),
    service_types: parseServiceTypes(p.serviceTypes)
  }));

  if (process.env.ML_SERVICE_URL) {
    try {
      const mlRes = await axios.post(`${process.env.ML_SERVICE_URL}/recommend`, {
        service_type: serviceType,
        lat,
        lng,
        providers: mlProviders
      }, { timeout: 3000 });

      const recommendedId = mlRes.data?.provider_id;
      if (recommendedId && matchingProviders.some((p) => p.id === recommendedId)) {
        return recommendedId;
      }
    } catch (err) {
      console.warn('ML recommend fallback:', err.message);
    }
  }

  // Fallback: weighted composite scoring matching ML service algorithm
  const sorted = matchingProviders
    .map((p) => {
      const dist = haversine(lat, lng, Number(p.currentLat), Number(p.currentLng));
      const distScore = 1 / (dist + 0.5);
      const ratingScore = Number(p.rating ?? 4.0) / 5.0;
      const jobsScore = Math.min(Number(p.totalJobs ?? 0) / 100, 1.0);
      const score = (distScore * 0.5 + ratingScore * 0.3 + jobsScore * 0.2) * 1.2;
      return { id: p.id, score };
    })
    .sort((a, b) => b.score - a.score);

  return sorted[0]?.id || null;
}

/* ── CREATE REQUEST ── */
router.post('/', protect, [
  body('serviceType').isIn(VALID_SERVICE_TYPES).withMessage('Valid serviceType is required'),
  body('locationLat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }),
  body('locationLng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }),
  body('phone')
    .customSanitizer(normalizePhone)
    .matches(/^[+\d]{10,15}$/)
    .withMessage('Valid phone number required (10-15 digits)')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
  }

  try {
    const {
      serviceType,
      locationLat,
      locationLng,
      locationText,
      vehicleType,
      vehicleNumber,
      description,
      phone,
      providerId: requestedProviderId
    } = req.body;

    const lat = parseCoordinate(locationLat ?? req.body.location?.lat, -90, 90);
    const lng = parseCoordinate(locationLng ?? req.body.location?.lng, -180, 180);

    if (lat === null || lng === null) {
      return res.status(400).json({
        success: false,
        message: 'Valid GPS coordinates (locationLat and locationLng) are required'
      });
    }

    const priority = serviceType === 'sos' ? 'critical' : serviceType === 'towing' ? 'high' : 'standard';

    let providerId = null;
    if (requestedProviderId) {
      const requestedProvider = await Provider.findOne({
        where: { id: requestedProviderId, isAvailable: true, isVerified: true }
      });
      if (requestedProvider) providerId = requestedProvider.id;
    }
    if (!providerId) {
      providerId = await getBestProvider(serviceType, lat, lng);
    }

    const etaMap = { fuel: 15, towing: 20, mechanic: 18, battery: 12, tyre: 10, sos: 8 };
    const estimatedETA = etaMap[serviceType];

    const request = await Request.create({
      requestNumber: genReqNumber(),
      userId: req.user.id,
      providerId,
      serviceType,
      status: providerId ? 'assigned' : 'pending',
      locationLat: lat,
      locationLng: lng,
      locationText,
      vehicleType,
      vehicleNumber,
      description,
      phone,
      priority,
      estimatedETA
    });

    let providerData = null;
    if (providerId) {
      const provider = await Provider.findByPk(providerId);
      if (provider) {
        providerData = {
          providerName: provider.name,
          providerPhone: provider.phone,
          rating: provider.rating,
          providerLat: Number(provider.currentLat),
          providerLng: Number(provider.currentLng)
        };
      }
    }

    // Emit socket events only to authorized rooms (never broadcast PII globally)
    const io = req.app.get('io');
    io.to('admin').emit('activity:new', {
      requestId: request.id,
      requestNumber: request.requestNumber,
      user: req.user.name,
      serviceType,
      location: locationText || `${lat.toFixed(3)},${lng.toFixed(3)}`,
      status: request.status
    });

    if (providerId) {
      io.to(`provider:${providerId}`).emit('request:new', {
        requestId: request.id,
        requestNumber: request.requestNumber,
        serviceType,
        lat,
        lng,
        phone
      });
    }

    res.status(201).json({
      success: true,
      data: {
        requestId: request.id,
        requestNumber: request.requestNumber,
        status: request.status,
        estimatedETA,
        ...providerData
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── LIST REQUESTS (user's own) ── */
router.get('/', protect, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const where = { userId: req.user.id };
    if (req.query.status) where.status = req.query.status;

    const { rows, count } = await Request.findAndCountAll({
      where,
      include: [{ model: Provider, as: 'provider', attributes: ['name', 'rating', 'phone'] }],
      order: [['createdAt', 'DESC']],
      limit,
      offset: (page - 1) * limit
    });

    res.json({
      success: true,
      data: rows,
      meta: { total: count, page, pages: Math.ceil(count / limit) }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── GET SINGLE REQUEST (owner, assigned provider, or admin) ── */
router.get('/:id', protect, async (req, res) => {
  try {
    const request = await Request.findByPk(req.params.id, {
      include: [
        { model: Provider, as: 'provider', attributes: ['id', 'name', 'rating', 'phone', 'currentLat', 'currentLng'] },
        { model: User, as: 'user', attributes: ['id', 'name', 'phone'] }
      ]
    });
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    const provider = req.user.role === 'provider' ? await getProviderForUser(req.user.id) : null;
    if (!canAccessRequest(req.user, request, provider?.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    res.json({ success: true, data: request });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── UPDATE STATUS (assigned provider, admin, or owner cancelling) ── */
router.patch('/:id/status', protect, async (req, res) => {
  try {
    const { status } = req.body;
    if (!VALID_REQUEST_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    const request = await Request.findByPk(req.params.id);
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    const provider = req.user.role === 'provider' ? await getProviderForUser(req.user.id) : null;
    if (!canUpdateRequestStatus(req.user, request, provider?.id, status)) {
      return res.status(403).json({ success: false, message: 'Not authorized to update this request status' });
    }

    const updates = { status };
    if (status === 'completed') {
      updates.completedAt = new Date();
      if (request.providerId) {
        await Provider.update({ isAvailable: true }, { where: { id: request.providerId } });
      }
    }

    await request.update(updates);

    const io = req.app.get('io');
    io.to(`request:${request.id}`).emit('request:update', { requestId: request.id, status });
    io.to('admin').emit('admin:request:update', { requestId: request.id, status });

    res.json({ success: true, data: request });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── RATE REQUEST ── */
router.post('/:id/rate', protect, [
  body('rating').isInt({ min: 1, max: 5 }),
  body('feedback').optional().trim()
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: 'Rating must be between 1 and 5', errors: errors.array() });
  }

  try {
    const { rating, feedback } = req.body;
    const request = await Request.findOne({ where: { id: req.params.id, userId: req.user.id, status: 'completed' } });
    if (!request) return res.status(404).json({ success: false, message: 'Request not found or not completed' });
    if (request.rating) return res.status(400).json({ success: false, message: 'Already rated' });

    await request.update({ rating, feedback });

    if (request.providerId) {
      const provider = await Provider.findByPk(request.providerId);
      if (provider) {
        const newRating = ((provider.rating * provider.totalJobs) + Number(rating)) / (provider.totalJobs + 1);
        await provider.update({ rating: Math.round(newRating * 10) / 10, totalJobs: provider.totalJobs + 1 });
      }
    }

    res.json({ success: true, message: 'Rating submitted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── UPLOAD IMAGES TO REQUEST ── */
router.post('/:id/images', protect, upload.array('images', 5), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'No images provided' });
    }

    const request = await Request.findByPk(req.params.id);
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    if (request.userId !== req.user.id && !isAdmin(req.user)) {
      // Remove uploaded files if unauthorized
      req.files.forEach((file) => {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      });
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const newImageUrls = req.files.map((file) => `/api/requests/${request.id}/images/${file.filename}`);
    const currentImages = Array.isArray(request.imageUrls) ? request.imageUrls : [];
    const updatedImages = [...currentImages, ...newImageUrls];

    await request.update({ imageUrls: updatedImages });

    const io = req.app.get('io');
    io.to(`request:${request.id}`).emit('request:images-added', {
      requestId: request.id,
      imageCount: updatedImages.length,
      imageUrls: newImageUrls
    });

    res.status(201).json({
      success: true,
      message: 'Images uploaded successfully',
      data: { imageUrls: updatedImages }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── GET REQUEST IMAGES (owner, assigned provider, or admin) ── */
router.get('/:id/images', protect, async (req, res) => {
  try {
    const request = await Request.findByPk(req.params.id, {
      attributes: ['id', 'userId', 'providerId', 'imageUrls']
    });
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    const provider = req.user.role === 'provider' ? await getProviderForUser(req.user.id) : null;
    if (!canAccessRequest(req.user, request, provider?.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const images = Array.isArray(request.imageUrls) ? request.imageUrls : [];
    res.json({
      success: true,
      data: {
        requestId: request.id,
        images,
        count: images.length
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── SERVE SINGLE REQUEST IMAGE (authenticated + safe headers) ── */
router.get('/:id/images/:filename', protect, async (req, res) => {
  try {
    const request = await Request.findByPk(req.params.id, {
      attributes: ['id', 'userId', 'providerId', 'imageUrls']
    });
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    const provider = req.user.role === 'provider' ? await getProviderForUser(req.user.id) : null;
    if (!canAccessRequest(req.user, request, provider?.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const safeName = path.basename(req.params.filename);
    const images = Array.isArray(request.imageUrls) ? request.imageUrls : [];
    const expectedNew = `/api/requests/${request.id}/images/${safeName}`;
    const expectedOld = `/uploads/${safeName}`;
    if (!images.includes(expectedNew) && !images.includes(expectedOld)) {
      return res.status(404).json({ success: false, message: 'Image not found' });
    }

    const filePath = path.resolve(upload.uploadDir, safeName);
    if (!filePath.startsWith(path.resolve(upload.uploadDir) + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'Image file not found' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.sendFile(filePath);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* ── DELETE IMAGE FROM REQUEST ── */
router.delete('/:id/images/:filename', protect, async (req, res) => {
  try {
    const request = await Request.findByPk(req.params.id);
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    if (request.userId !== req.user.id && !isAdmin(req.user)) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const safeName = path.basename(req.params.filename);
    const currentImages = Array.isArray(request.imageUrls) ? request.imageUrls : [];
    const targetNew = `/api/requests/${request.id}/images/${safeName}`;
    const targetOld = `/uploads/${safeName}`;

    if (!currentImages.includes(targetNew) && !currentImages.includes(targetOld)) {
      return res.status(404).json({ success: false, message: 'Image not found on request' });
    }

    const updatedImages = currentImages.filter((img) => img !== targetNew && img !== targetOld);
    await request.update({ imageUrls: updatedImages });

    const filePath = path.resolve(upload.uploadDir, safeName);
    if (filePath.startsWith(path.resolve(upload.uploadDir) + path.sep) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    res.json({ success: true, message: 'Image deleted', data: { imageUrls: updatedImages } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
