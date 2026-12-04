/* ============================================
   RoadAssist — routes/analytics.js
   GET /api/analytics/risk-insights
   GET /api/analytics/health
   ============================================ */

const router = require('express').Router();
const axios = require('axios');
const { Op } = require('sequelize');
const { Request, Provider } = require('../models');

/* ── RISK INSIGHTS (proxies ML service + attaches live DB metrics) ── */
router.get('/risk-insights', async (req, res) => {
  let mlData = null;
  let mlReachable = false;

  if (process.env.ML_SERVICE_URL) {
    try {
      const mlRes = await axios.get(`${process.env.ML_SERVICE_URL}/risk-insights`, { timeout: 2500 });
      mlData = mlRes.data;
      mlReachable = true;
    } catch {
      mlReachable = false;
    }
  }

  let liveMetrics = null;
  try {
    const [pendingCount, activeCount, availableProviders] = await Promise.all([
      Request.count({ where: { status: 'pending' } }),
      Request.count({ where: { status: { [Op.in]: ['assigned', 'enRoute', 'arrived'] } } }),
      Provider.count({ where: { isAvailable: true, isVerified: true } })
    ]);
    liveMetrics = { pendingCount, activeCount, availableProviders };
  } catch {
    liveMetrics = null;
  }

  const fallbackInsights = [
    {
      route: 'Live Operations Summary',
      level: liveMetrics && liveMetrics.pendingCount > 3 ? 'high' : 'low',
      icon: liveMetrics && liveMetrics.pendingCount > 3 ? '⚠️' : '✅',
      message: liveMetrics
        ? `${liveMetrics.activeCount} active assistance job(s), ${liveMetrics.pendingCount} pending, ${liveMetrics.availableProviders} verified provider(s) online.`
        : 'Live operations metrics currently unavailable.'
    }
  ];

  const insights = Array.isArray(mlData?.insights) ? [...mlData.insights] : [];
  if (liveMetrics) {
    insights.unshift({
      route: 'Live Network Status',
      level: liveMetrics.pendingCount > 5 ? 'high' : liveMetrics.pendingCount > 0 ? 'medium' : 'low',
      icon: liveMetrics.pendingCount > 0 ? '📡' : '✅',
      message: `Live queue: ${liveMetrics.pendingCount} pending, ${liveMetrics.activeCount} active, ${liveMetrics.availableProviders} verified provider(s) available.`,
      risk_score: liveMetrics.pendingCount > 5 ? 0.75 : 0.25
    });
  }

  res.json({
    success: true,
    mlReachable,
    is_simulated: mlData ? Boolean(mlData.is_simulated) : true,
    liveMetrics,
    insights: insights.length ? insights : fallbackInsights,
    updated_at: mlData?.updated_at || new Date().toISOString()
  });
});

/* ── COMBINED BACKEND + ML HEALTH ── */
router.get('/health', async (req, res) => {
  let ml = { status: 'unconfigured' };
  if (process.env.ML_SERVICE_URL) {
    try {
      const mlRes = await axios.get(`${process.env.ML_SERVICE_URL}/health`, { timeout: 2500 });
      ml = mlRes.data;
    } catch (err) {
      ml = { status: 'unreachable', error: err.message };
    }
  }

  res.json({
    success: true,
    backend: { status: 'ok', uptime: process.uptime() },
    ml,
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
