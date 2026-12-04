/* ============================================
   RoadAssist — backend/serverless.js
   Serverless Express adapter for Netlify Functions
   ============================================ */

const serverless = require('serverless-http');
const { app, ensureReady } = require('./app');

const handler = serverless(app);

exports.handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false;

  const rawPath = event.path || '/';
  if (rawPath.startsWith('/.netlify/functions/api')) {
    const suffix = rawPath.slice('/.netlify/functions/api'.length);
    event.path = `/api${suffix.startsWith('/') || suffix === '' ? suffix : `/${suffix}`}`;
  }

  const skipDbInit =
    event.path === '/api/health' ||
    event.path === '/api/config/maps';

  if (!skipDbInit) {
    try {
      await ensureReady();
    } catch (err) {
      return {
        statusCode: 503,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          success: false,
          message: `Database connection unavailable: ${err.message}`
        })
      };
    }
  }

  return handler(event, context);
};
