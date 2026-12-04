/* ============================================
   RoadAssist — utils/socketHandler.js
   All real-time Socket.IO events (authenticated & authorized)
   ============================================ */

const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const { User, Provider, Request, LocationLog } = require('../models');
const {
  isAdmin,
  canAccessRequest,
  canUpdateRequestStatus,
  VALID_REQUEST_STATUSES
} = require('./accessControl');

module.exports = function socketHandler(io) {
  // Verify JWT against active DB user on socket handshake
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(); // Allow anonymous connection for non-privileged public pages

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findByPk(decoded.id, { attributes: { exclude: ['passwordHash'] } });
      if (!user || !user.isActive) {
        return next();
      }
      socket.user = user;
      socket.userId = user.id;

      if (user.role === 'provider') {
        const provider = await Provider.findOne({ where: { userId: user.id } });
        socket.providerId = provider ? provider.id : null;
      }
    } catch {
      // Invalid/expired token falls back to unauthenticated socket
    }
    next();
  });

  io.on('connection', (socket) => {
    console.log(`Socket connected: ${socket.id} (user: ${socket.userId || 'anon'})`);

    if (socket.user) {
      socket.join(`user:${socket.user.id}`);
    }

    /* ── JOIN REQUEST ROOM (owner, assigned provider, or admin) ── */
    socket.on('join:request', async (payload = {}) => {
      try {
        if (!socket.user || !payload.requestId) return;
        const request = await Request.findByPk(payload.requestId);
        if (!request) return;

        if (!canAccessRequest(socket.user, request, socket.providerId)) {
          return socket.emit('socket:error', { message: 'Forbidden: cannot join request room' });
        }

        socket.join(`request:${request.id}`);
        console.log(`Socket ${socket.id} joined request:${request.id}`);
      } catch (err) {
        console.error('join:request error:', err.message);
      }
    });

    /* ── JOIN PROVIDER ROOM (server-derived providerId, or admin) ── */
    socket.on('join:provider', (payload = {}) => {
      if (!socket.user) return;
      if (isAdmin(socket.user) && payload.providerId) {
        socket.join(`provider:${payload.providerId}`);
        console.log(`Admin socket ${socket.id} joined provider:${payload.providerId}`);
        return;
      }
      if (socket.user.role === 'provider' && socket.providerId) {
        socket.join(`provider:${socket.providerId}`);
        console.log(`Provider socket ${socket.id} joined provider:${socket.providerId}`);
      }
    });

    /* ── JOIN ADMIN ROOM (admin only) ── */
    socket.on('join:admin', () => {
      if (!isAdmin(socket.user)) {
        return socket.emit('socket:error', { message: 'Forbidden: admin access required' });
      }
      socket.join('admin');
      console.log(`Admin socket ${socket.id} joined admin room`);
    });

    /* ── PROVIDER BROADCASTS LOCATION (server-derived providerId) ── */
    socket.on('location:update', async (payload = {}) => {
      try {
        if (!socket.user || socket.user.role !== 'provider' || !socket.providerId) {
          return;
        }

        const lat = Number(payload.lat);
        const lng = Number(payload.lng);
        const speed = payload.speed !== undefined ? Number(payload.speed) : null;
        const heading = payload.heading !== undefined ? Number(payload.heading) : null;

        if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
            !Number.isFinite(lng) || lng < -180 || lng > 180) {
          return;
        }

        const providerId = socket.providerId;
        await Provider.update({ currentLat: lat, currentLng: lng }, { where: { id: providerId } });

        const activeReqs = await Request.findAll({
          where: { providerId, status: { [Op.in]: ['assigned', 'enRoute', 'arrived'] } }
        });

        activeReqs.forEach((r) => {
          io.to(`request:${r.id}`).emit('provider:location', {
            providerId,
            lat,
            lng,
            speed,
            heading
          });
        });

        io.to('admin').emit('provider:location', { providerId, lat, lng });

        try {
          await LocationLog.create({
            providerId,
            requestId: activeReqs[0]?.id || null,
            lat,
            lng,
            speed: Number.isFinite(speed) ? speed : null,
            heading: Number.isFinite(heading) ? heading : null
          });
        } catch { /* non-critical */ }
      } catch (err) {
        console.error('location:update error:', err.message);
      }
    });

    /* ── REQUEST STATUS UPDATE (authorized provider/admin only) ── */
    socket.on('request:status', async (payload = {}) => {
      try {
        if (!socket.user || !payload.requestId || !VALID_REQUEST_STATUSES.includes(payload.status)) {
          return;
        }
        const request = await Request.findByPk(payload.requestId);
        if (!request) return;

        if (!canUpdateRequestStatus(socket.user, request, socket.providerId, payload.status)) {
          return socket.emit('socket:error', { message: 'Forbidden: cannot update request status' });
        }

        const updates = { status: payload.status };
        if (payload.status === 'completed') {
          updates.completedAt = new Date();
          if (request.providerId) {
            await Provider.update({ isAvailable: true }, { where: { id: request.providerId } });
          }
        }
        await request.update(updates);

        io.to(`request:${request.id}`).emit('request:update', { requestId: request.id, status: payload.status });
        io.to('admin').emit('admin:request:update', { requestId: request.id, status: payload.status });
      } catch (err) {
        console.error('request:status error:', err.message);
      }
    });

    /* ── SEND NOTIFICATION (admin only) ── */
    socket.on('notify:user', (payload = {}) => {
      if (!isAdmin(socket.user) || !payload.userId || !payload.message) return;
      io.to(`user:${payload.userId}`).emit('notification', {
        message: String(payload.message),
        type: payload.type || 'info'
      });
    });

    /* ── PING/PONG (connection health) ── */
    socket.on('ping', () => socket.emit('pong', { ts: Date.now() }));

    socket.on('disconnect', (reason) => {
      console.log(`Socket disconnected: ${socket.id} — ${reason}`);
    });
  });
};
