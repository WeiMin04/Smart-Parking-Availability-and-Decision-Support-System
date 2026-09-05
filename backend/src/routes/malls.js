import { Router } from 'express';
import { db } from '../config/db.js';
import { attachOptionalUser, requireAuth } from '../middleware/auth.js';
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

async function alternativesFor(userId, excludedMallId) {
  const [malls] = await db.execute('SELECT id, name, city FROM malls WHERE id <> ?', [excludedMallId]);
  const [preferences] = userId
    ? await db.execute(`SELECT mall_id,
        SUM(interaction_type = 'search') * 2 + SUM(interaction_type = 'view') * 3 +
        SUM(interaction_type = 'navigation') * 7 + SUM(interaction_type = 'favourite') AS preference_score
      FROM interaction_logs WHERE user_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      GROUP BY mall_id`, [userId])
    : [[]];
  const preferenceByMall = new Map(preferences.map((row) => [row.mall_id, Number(row.preference_score) || 0]));
  const choices = await Promise.all(malls.map(async (mall) => {
    const demand = await demandFor(mall.id);
    return { ...mall, demand, preferenceScore: preferenceByMall.get(mall.id) || 0 };
  }));
  return choices
    .sort((a, b) => (b.preferenceScore * 5 - b.demand.score) - (a.preferenceScore * 5 - a.demand.score))
    .slice(0, 2);
}

async function createDemandChangeNotification(userId, mallId, previous, current) {
  if (!userId || current.score <= previous.score || current.level === previous.level) return null;
  if (!['high', 'very_high'].includes(current.level)) return null;
  const [malls] = await db.execute('SELECT name FROM malls WHERE id = ?', [mallId]);
  const message = `${malls[0]?.name || 'This mall'} has moved to ${current.label.toLowerCase()} based on recent app activity.`;
  const [result] = await db.execute('INSERT INTO notifications (user_id, mall_id, message) VALUES (?, ?, ?)', [userId, mallId, message]);
  return { id: result.insertId, mallId: Number(mallId), message, isRead: false };
}

router.get('/', attachOptionalUser, async (req, res, next) => {
  try {
    const query = `%${req.query.q || ''}%`;
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours FROM malls WHERE name LIKE ? OR city LIKE ? ORDER BY name', [query, query]);
    const enriched = await Promise.all(malls.map(async (mall) => ({ ...mall, demand: await demandFor(mall.id) })));
    res.json(enriched);
  } catch (error) { next(error); }
});

router.post('/search', attachOptionalUser, async (req, res, next) => {
  try {
    const term = String(req.body.query || '').trim();
    if (!term) return res.status(400).json({ message: 'Enter a mall or city to search.' });
    const query = `%${term}%`;
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours FROM malls WHERE name LIKE ? OR city LIKE ? ORDER BY name', [query, query]);
    await Promise.all(malls.map((mall) => logInteraction(req.user?.id, mall.id, 'search')));
    const enriched = await Promise.all(malls.map(async (mall) => ({ ...mall, demand: await demandFor(mall.id) })));
    res.json(enriched);
  } catch (error) { next(error); }
});

router.get('/:id', attachOptionalUser, async (req, res, next) => {
  try {
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours, description FROM malls WHERE id = ?', [req.params.id]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found.' });
    const [parking] = await db.execute('SELECT id, name, total_bays, rate_description, operating_hours FROM parking_facilities WHERE mall_id = ?', [req.params.id]);
    const demand = await demandFor(req.params.id);
    const alternatives = await alternativesFor(req.user?.id, req.params.id);
    res.json({ ...malls[0], parking, demand, recommendation: recommendationText(demand), alternatives });
  } catch (error) { next(error); }
});

router.post('/:id/interactions', attachOptionalUser, async (req, res, next) => {
  try {
    const type = req.body.type;
    if (!['search', 'view', 'navigation', 'favourite'].includes(type)) return res.status(400).json({ message: 'Unsupported interaction type.' });
    const previousDemand = await demandFor(req.params.id);
    await logInteraction(req.user?.id, req.params.id, type);
    const demand = await demandFor(req.params.id);
    const notification = await createDemandChangeNotification(req.user?.id, req.params.id, previousDemand, demand);
    res.status(201).json({ demand, notification });
  } catch (error) { next(error); }
});

router.get('/:id/recommendation', requireAuth, async (req, res, next) => {
  try {
    const demand = await demandFor(req.params.id);
    const alternatives = await alternativesFor(req.user.id, req.params.id);
    res.json({ mallId: Number(req.params.id), demand, text: recommendationText(demand), alternatives });
  } catch (error) { next(error); }
});

export default router;
