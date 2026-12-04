/* ============================================
   RoadAssist — server.js
   Express + Socket.IO Entry Point
   ============================================ */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const http = require('http');
const { Server } = require('socket.io');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET is required. Set it in `backend/.env` (or hosting env vars).');
}
if (JWT_SECRET === 'your_super_secret_jwt_key_here_min_32_chars') {
  throw new Error(
    'JWT_SECRET is still set to the example placeholder. Update `backend/.env` (or hosting env vars) with a real random secret (>= 32 chars).'
  );
}

const { app, corsOptions, ensureReady } = require('./app');
const socketHandler = require('./utils/socketHandler');

const server = http.createServer(app);

/* ── SOCKET.IO ── */
const io = new Server(server, {
  cors: {
    origin: corsOptions.origin,
    credentials: true,
    methods: ['GET', 'POST']
  },
  transports: ['websocket', 'polling']
});
socketHandler(io);
app.set('io', io);

/* ── START ── */
const PORT = process.env.PORT || 5000;
ensureReady()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`\n🚀 RoadAssist server running on port ${PORT}`);
      console.log(`📡 Socket.IO ready`);
      console.log(`🌐 API: http://localhost:${PORT}/api`);
    });
  })
  .catch((err) => { console.error('DB connection/sync error:', err); process.exit(1); });

module.exports = { app, io };
