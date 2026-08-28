import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireAdmin);
router.get('/analytics', async (_req, res, next) => {
  try {
    const [summary] = await db.execute(`SELECT m.id, m.name, COUNT(l.id) interactions,
      SUM(l.interaction_type = 'navigation') navigation_requests, MAX(l.created_at) last_activity
      FROM malls m LEFT JOIN interaction_logs l ON l.mall_id = m.id AND l.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      GROUP BY m.id, m.name ORDER BY interactions DESC`);
    res.json(summary);
  } catch (error) { next(error); }
});
export default router;
