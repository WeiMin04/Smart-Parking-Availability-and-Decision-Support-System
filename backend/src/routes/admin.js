import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { analyticsForMall, loadDemandContext } from '../services/demand.js';

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/analytics', async (_req, res, next) => {
  try {
    const [malls] = await db.execute('SELECT id, name FROM malls ORDER BY name');
    const [summary] = await db.execute(`SELECT m.id, COUNT(l.id) interactions,
      SUM(l.interaction_type = 'navigation') navigation_requests, MAX(l.created_at) last_activity
      FROM malls m LEFT JOIN interaction_logs l ON l.mall_id = m.id AND l.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      GROUP BY m.id`);
    const activity = new Map(summary.map((row) => [Number(row.id), row]));
    const context = await loadDemandContext();
    const rows = malls.map((mall) => {
      const item = analyticsForMall(context, mall);
      const week = activity.get(Number(mall.id)) || {};
      return {
        ...item,
        interactions7d: Number(week.interactions) || 0,
        navigationRequests7d: Number(week.navigation_requests) || 0,
        lastActivity: week.last_activity || null
      };
    }).sort((left, right) => (right.demand.score - left.demand.score) || (right.forecast.score - left.forecast.score));
    res.json({
      window: '2 hours',
      forecastHorizon: '2 hours',
      disclaimer: 'Behaviour-based estimated demand, not live parking occupancy.',
      malls: rows
    });
  } catch (error) { next(error); }
});

export default router;
