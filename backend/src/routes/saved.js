import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { classifyDemand } from '../services/demand.js';

const router = Router();
router.use(requireAuth);

async function demandFor(mallId) {
  const [rows] = await db.execute(`SELECT
    SUM(interaction_type = 'search') searches, SUM(interaction_type = 'view') views,
    SUM(interaction_type = 'navigation') navigationRequests, SUM(interaction_type = 'favourite') favourites
    FROM interaction_logs WHERE mall_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)`, [mallId]);
  return classifyDemand(rows[0] || {});
}

router.get('/', async (req, res, next) => {
  try {
    const [malls] = await db.execute(`
      SELECT m.id, m.name, m.address, m.city, m.opening_hours
      FROM saved_malls s JOIN malls m ON m.id = s.mall_id
      WHERE s.user_id = ? ORDER BY s.created_at DESC`, [req.user.id]);
    const enriched = await Promise.all(malls.map(async (mall) => ({ ...mall, demand: await demandFor(mall.id) })));
    res.json(enriched);
  } catch (error) { next(error); }
});

router.post('/:mallId', async (req, res, next) => {
  try {
    const mallId = Number(req.params.mallId);
    const [malls] = await db.execute('SELECT id FROM malls WHERE id = ?', [mallId]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found.' });
    await db.execute('INSERT IGNORE INTO saved_malls (user_id, mall_id) VALUES (?, ?)', [req.user.id, mallId]);
    await db.execute('INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, ?)', [req.user.id, mallId, 'favourite']);
    res.status(201).json({ saved: true });
  } catch (error) { next(error); }
});

router.delete('/:mallId', async (req, res, next) => {
  try {
    await db.execute('DELETE FROM saved_malls WHERE user_id = ? AND mall_id = ?', [req.user.id, req.params.mallId]);
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
