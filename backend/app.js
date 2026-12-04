/* ============================================
   RoadAssist — app.js
   Express App Factory (shared by server.js & Netlify Functions)
   ============================================ */

const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const { sequelize, connectDB } = require('./config/database');

const authRoutes      = require('./routes/auth');
const userRoutes      = require('./routes/users');
const requestRoutes   = require('./routes/requests');
const providerRoutes  = require('./routes/providers');
const adminRoutes     = require('./routes/admin');
const configRoutes    = require('./routes/config');
const notifRoutes     = require('./routes/notifications');
const analyticsRoutes = require('./routes/analytics');

const configuredOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  if (configuredOrigins.includes(origin)) return true;
  if (process.env.NETLIFY && process.env.URL && origin === process.env.URL) return true;
  if (process.env.NODE_ENV !== 'production') {
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
    if (origin === 'null') return true;
  }
  return false;
};

const corsOptions = {
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }
    const err = new Error('Not allowed by CORS');
    err.status = 403;
    return callback(err);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS']
};

const app = express();
app.set('trust proxy', 1);

// Default no-op Socket.IO interface for serverless environments
app.set('io', {
  to: () => ({ emit: () => {} }),
  emit: () => {}
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors(corsOptions));
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

const limiter = rateLimit({
  windowMs: +process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000,
  max: +process.env.RATE_LIMIT_MAX || 100,
  keyGenerator: (req) =>
    req.headers['x-nf-client-connection-ip'] || req.ip || req.headers['x-forwarded-for'] || 'unknown',
  validate: { ip: false, trustProxy: false },
  message: { success: false, message: 'Too many requests, please try again later.' }
});
app.use('/api/', limiter);

if (process.env.NODE_ENV === 'production' && !process.env.NETLIFY) {
  app.use(express.static(path.join(__dirname, '../frontend')));
}

app.use('/api/auth',          authRoutes);
app.use('/api/users',         userRoutes);
app.use('/api/requests',      requestRoutes);
app.use('/api/providers',     providerRoutes);
app.use('/api/admin',         adminRoutes);
app.use('/api/config',        configRoutes);
app.use('/api/notifications', notifRoutes);
app.use('/api/analytics',     analyticsRoutes);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    dbConfigured: Boolean(process.env.DB_HOST && process.env.DB_PASS),
    jwtConfigured: Boolean(process.env.JWT_SECRET),
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found' }));
app.use((err, req, res, next) => {
  console.error(err.stack);
  const status = err.name === 'MulterError' ? 400 : (err.status || 500);
  res.status(status).json({
    success: false,
    message: process.env.NODE_ENV === 'production' && status >= 500 ? 'Internal server error' : err.message
  });
});

let readyPromise = null;
async function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await connectDB();
      await sequelize.sync({ alter: process.env.DB_SYNC_ALTER === 'true' });
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

module.exports = { app, corsOptions, ensureReady };
