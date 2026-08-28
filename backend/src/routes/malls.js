import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { classifyDemand, recommendationText } from '../services/demand.js';

const router = Router();
async function logInteraction(userId, mallId, type) {
  await db.execute('INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, ?)', [userId || null, mallId, type]);
}
async function demandFor(mallId) {
  const [rows] = await db.execute(`SELECT
    SUM(interaction_type = 'search') searches, SUM(interaction_type = 'view') views,
    SUM(interaction_type = 'navigation') navigationRequests, SUM(interaction_type = 'favourite') favourites
    FROM interaction_logs WHERE mall_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)`, [mallId]);
  return classifyDemand(rows[0] || {});
}

router.get('/', async (req, res, next) => {
  try {
    const query = `%${req.query.q || ''}%`;
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours FROM malls WHERE name LIKE ? OR city LIKE ? ORDER BY name', [query, query]);
    const enriched = await Promise.all(malls.map(async (mall) => ({ ...mall, demand: await demandFor(mall.id) })));
    res.json(enriched);
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours, description FROM malls WHERE id = ?', [req.params.id]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found.' });
    const [parking] = await db.execute('SELECT id, name, total_bays, rate_description, operating_hours FROM parking_facilities WHERE mall_id = ?', [req.params.id]);
    const demand = await demandFor(req.params.id);
    res.json({ ...malls[0], parking, demand, recommendation: recommendationText(demand) });
  } catch (error) { next(error); }
});

router.post('/:id/interactions', async (req, res, next) => {
  try {
    const type = req.body.type;
    if (!['search', 'view', 'navigation', 'favourite'].includes(type)) return res.status(400).json({ message: 'Unsupported interaction type.' });
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    let userId = null;
    if (token) userId = jwt.verify(token, process.env.JWT_SECRET).id;
    await logInteraction(userId, req.params.id, type);
    res.status(201).json({ demand: await demandFor(req.params.id) });
  } catch (error) { next(error); }
});

router.get('/:id/recommendation', requireAuth, async (req, res, next) => {
  try { const demand = await demandFor(req.params.id); res.json({ mallId: Number(req.params.id), demand, text: recommendationText(demand) }); } catch (error) { next(error); }
});

export default router;
