import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { syncEventNotifications } from '../services/events.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    await syncEventNotifications(req.user.id);
    const [notifications] = await db.execute(`SELECT id, mall_id AS mallId, message,
      is_read AS isRead, created_at AS createdAt FROM notifications
      WHERE user_id = ? ORDER BY created_at DESC LIMIT 40`, [req.user.id]);
    res.json(notifications);
  } catch (error) { next(error); }
});

router.patch('/read-all', async (req, res, next) => {
  try {
    await db.execute('UPDATE notifications SET is_read = TRUE WHERE user_id = ?', [req.user.id]);
    res.status(204).end();
  } catch (error) { next(error); }
});

router.patch('/:id/read', async (req, res, next) => {
  try {
    await db.execute('UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
