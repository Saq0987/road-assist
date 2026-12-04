const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret_placeholder_min_32_characters_long';
process.env.DB_PASS = process.env.DB_PASS || 'test_db_pass';

const accessControl = require('../utils/accessControl');
const { User, Provider, Request } = require('../models');
const requestRoutes = require('../routes/requests');
const providerRoutes = require('../routes/providers');
const adminRoutes = require('../routes/admin');
const analyticsRoutes = require('../routes/analytics');

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.set('io', {
    to: () => ({ emit: () => {} }),
    emit: () => {}
  });
  app.use('/api/requests', requestRoutes);
  app.use('/api/providers', providerRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/analytics', analyticsRoutes);
  return app;
}

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('accessControl enforces owner/provider/admin boundaries', () => {
  const userA = { id: 'u-a', role: 'user' };
  const userB = { id: 'u-b', role: 'user' };
  const provUser = { id: 'u-p', role: 'provider' };
  const adminUser = { id: 'u-admin', role: 'admin' };
  const reqRecord = { id: 'r-1', userId: 'u-a', providerId: 'p-1', status: 'assigned' };

  assert.equal(accessControl.canAccessRequest(userA, reqRecord, null), true);
  assert.equal(accessControl.canAccessRequest(userB, reqRecord, null), false);
  assert.equal(accessControl.canAccessRequest(provUser, reqRecord, 'p-1'), true);
  assert.equal(accessControl.canAccessRequest(provUser, reqRecord, 'p-other'), false);
  assert.equal(accessControl.canAccessRequest(adminUser, reqRecord, null), true);

  assert.equal(accessControl.canUpdateRequestStatus(userA, reqRecord, null, 'completed'), false);
  assert.equal(accessControl.canUpdateRequestStatus(userA, reqRecord, null, 'cancelled'), true);
  assert.equal(accessControl.canUpdateRequestStatus(userB, reqRecord, null, 'cancelled'), false);
  assert.equal(accessControl.canUpdateRequestStatus(provUser, reqRecord, 'p-1', 'completed'), true);
  assert.equal(accessControl.canUpdateRequestStatus(adminUser, reqRecord, null, 'completed'), true);
});

test('PATCH /api/requests/:id/status rejects non-owner user with 403', async () => {
  const origUserFind = User.findByPk;
  const origReqFind = Request.findByPk;

  User.findByPk = async (id) => ({ id, role: 'user', isActive: true });
  Request.findByPk = async (id) => ({ id, userId: 'owner-1', providerId: 'prov-1', status: 'assigned' });

  const token = jwt.sign({ id: 'intruder-1' }, process.env.JWT_SECRET);
  try {
    await withServer(createTestApp(), async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/requests/req-1/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'completed' })
      });
      assert.equal(res.status, 403);
    });
  } finally {
    User.findByPk = origUserFind;
    Request.findByPk = origReqFind;
  }
});

test('GET /api/requests/:id/images rejects unauthorized user with 403', async () => {
  const origUserFind = User.findByPk;
  const origReqFind = Request.findByPk;

  User.findByPk = async (id) => ({ id, role: 'user', isActive: true });
  Request.findByPk = async (id) => ({ id, userId: 'owner-1', providerId: 'prov-1', imageUrls: ['/api/requests/req-1/images/a.jpg'] });

  const token = jwt.sign({ id: 'intruder-1' }, process.env.JWT_SECRET);
  try {
    await withServer(createTestApp(), async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/requests/req-1/images`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 403);
    });
  } finally {
    User.findByPk = origUserFind;
    Request.findByPk = origReqFind;
  }
});

test('POST /api/requests requires valid GPS coordinates', async () => {
  const origUserFind = User.findByPk;
  User.findByPk = async (id) => ({ id, name: 'Test User', role: 'user', isActive: true });

  const token = jwt.sign({ id: 'user-1' }, process.env.JWT_SECRET);
  try {
    await withServer(createTestApp(), async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ serviceType: 'fuel', phone: '+91 9876543210' })
      });
      assert.equal(res.status, 400);
    });
  } finally {
    User.findByPk = origUserFind;
  }
});

test('GET /api/providers/:id hides email and phone PII', async () => {
  const origProvFind = Provider.findByPk;
  Provider.findByPk = async () => ({
    id: 'prov-1',
    name: 'RoadPro',
    serviceTypes: ['fuel'],
    rating: 4.8,
    totalJobs: 12,
    isAvailable: true,
    isVerified: true,
    coverageRadius: 20,
    user: { name: 'Ravi' }
  });

  try {
    await withServer(createTestApp(), async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/providers/prov-1`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.data.phone, undefined);
      assert.equal(body.data.user.email, undefined);
    });
  } finally {
    Provider.findByPk = origProvFind;
  }
});

test('GET /api/admin/stats rejects non-admin user with 403', async () => {
  const origUserFind = User.findByPk;
  User.findByPk = async (id) => ({ id, role: 'user', isActive: true });

  const token = jwt.sign({ id: 'user-1' }, process.env.JWT_SECRET);
  try {
    await withServer(createTestApp(), async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/admin/stats`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 403);
    });
  } finally {
    User.findByPk = origUserFind;
  }
});
