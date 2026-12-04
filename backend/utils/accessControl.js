/* ============================================
   RoadAssist — utils/accessControl.js
   Shared authorization & data normalization helpers
   ============================================ */

const { Provider } = require('../models');

const VALID_SERVICE_TYPES = ['fuel', 'towing', 'mechanic', 'battery', 'tyre', 'sos'];
const VALID_REQUEST_STATUSES = ['assigned', 'enRoute', 'arrived', 'completed', 'cancelled'];

function isAdmin(user) {
  return Boolean(user && user.role === 'admin');
}

async function getProviderForUser(userId) {
  if (!userId) return null;
  return Provider.findOne({ where: { userId } });
}

function canAccessRequest(user, request, providerId = null) {
  if (!user || !request) return false;
  if (isAdmin(user)) return true;
  if (request.userId === user.id) return true;
  if (providerId && request.providerId === providerId) return true;
  return false;
}

function canUpdateRequestStatus(user, request, providerId, nextStatus) {
  if (!user || !request) return false;
  if (!VALID_REQUEST_STATUSES.includes(nextStatus)) return false;

  if (isAdmin(user)) return true;

  if (user.role === 'provider' && providerId && request.providerId === providerId) {
    return true;
  }

  // Request owner may only cancel an unfinished request
  if (
    request.userId === user.id &&
    nextStatus === 'cancelled' &&
    !['completed', 'cancelled'].includes(request.status)
  ) {
    return true;
  }

  return false;
}

function parseServiceTypes(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
      }
    } catch {
      // Fall back to comma-separated list
    }
    return trimmed.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
  }
  return [];
}

function normalizePhone(phone) {
  return String(phone || '').replace(/[\s\-()]/g, '').trim();
}

module.exports = {
  VALID_SERVICE_TYPES,
  VALID_REQUEST_STATUSES,
  isAdmin,
  getProviderForUser,
  canAccessRequest,
  canUpdateRequestStatus,
  parseServiceTypes,
  normalizePhone
};
