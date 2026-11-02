import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { loadDemandContext, snapshotForMall } from '../services/demand.js';
import { attachSituationNotes, groupSituationNotes, SITUATION_TTL_MINUTES } from '../services/situation.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const [malls] = await db.execute(`
      SELECT m.id, m.name, m.address, m.city, m.opening_hours, m.latitude, m.longitude,
        p.rate_description AS parking_rate, p.layout_description AS parking_layout
      FROM saved_malls s
      JOIN malls m ON m.id = s.mall_id
      LEFT JOIN parking_facilities p ON p.mall_id = m.id AND p.status = 'active'
      WHERE s.user_id = ? AND m.status = 'active' ORDER BY s.created_at DESC`, [req.user.id]);
    const context = await loadDemandContext();
    const [notes] = await db.execute(
      `SELECT id, mall_id AS mallId, kind, detail, created_at AS createdAt
       FROM situation_reports
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
       ORDER BY created_at DESC`,
      [SITUATION_TTL_MINUTES]
    );
    const enriched = malls.map((mall) => ({ ...mall, demand: snapshotForMall(context, mall.id, 1) }));
    res.json(attachSituationNotes(enriched, groupSituationNotes(notes)));
  } catch (error) { next(error); }
});

router.post('/:mallId', async (req, res, next) => {
  try {
    const mallId = Number(req.params.mallId);
    const [malls] = await db.execute("SELECT id FROM malls WHERE id = ? AND status = 'active'", [mallId]);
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
