/* ============================================
   RoadAssist — dashboard.js
   ============================================ */

/* Live Activity Feed via Socket (admin room receives activityNew) */
const feed = document.getElementById('activityFeed');
window.addEventListener('activityNew', (e) => {
  if (!feed || !e.detail) return;
  const { user, serviceType, location, status } = e.detail;
  const icons = { fuel: '⛽', mechanic: '🔧', towing: '🚗', battery: '🔋', tyre: '🛞', sos: '🆘' };
  const safeIcon = icons[serviceType] || '🔔';
  const safeUser = window.escapeHtml(user || 'User');
  const safeType = window.escapeHtml(serviceType || 'service');
  const safeLocation = window.escapeHtml(location || 'nearby');

  const item = document.createElement('div');
  item.className = 'activity-item';
  item.innerHTML = `
    <span class="activity-icon">${safeIcon}</span>
    <div class="activity-info">
      <span class="activity-user">${safeUser}</span> — ${safeType} request in ${safeLocation}
      <span class="activity-time">Just now</span>
    </div>
    <span class="activity-status ${status === 'completed' ? 'completed' : 'in-progress'}">${status === 'completed' ? '✓' : '⟳'}</span>
  `;
  feed.insertBefore(item, feed.firstChild);
  if (feed.children.length > 8) feed.lastChild.remove();
});

/* Load ML + live insights through backend proxy */
loadInsights();

async function loadInsights() {
  try {
    const data = await apiCall('/analytics/risk-insights');
    const body = document.getElementById('insightsBody');
    if (!body || !Array.isArray(data.insights)) return;

    const allowedLevels = new Set(['low', 'medium', 'high', 'critical']);
    body.innerHTML = data.insights.map((i) => {
      const level = allowedLevels.has(String(i.level).toLowerCase())
        ? String(i.level).toLowerCase()
        : 'medium';
      return `
        <div class="insight-item risk-${level}">
          <span class="risk-label">${window.escapeHtml(i.icon || 'ℹ️')} ${window.escapeHtml(level.toUpperCase())}</span>
          <p>${window.escapeHtml(i.message || '')}</p>
        </div>
      `;
    }).join('');
  } catch { /* Keep default static content when backend is offline */ }
}
