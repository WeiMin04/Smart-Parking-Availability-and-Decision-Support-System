import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { generateResetToken, hashResetToken, isResetTokenValid, resetExpiryDate } from '../services/passwordReset.js';

const router = Router();
const authLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 20, keyPrefix: 'auth', message: 'Too many authentication attempts. Please wait a few minutes.' });
const resetLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 10, keyPrefix: 'reset', message: 'Too many password reset requests. Please try again later.' });
const tokenFor = (user) => jwt.sign({ id: user.id, role: user.role, name: user.name }, process.env.JWT_SECRET, { expiresIn: '7d' });
const USER_SQL = `SELECT u.id, u.name, u.email, u.role, u.usual_mall_id AS usualMallId, m.name AS usualMallName,
    u.preferred_max_cost AS preferredMaxCost,
    u.preferred_max_distance_km AS preferredMaxDistanceKm,
    u.prefer_low_crowding AS preferLowCrowding
  FROM users u LEFT JOIN malls m ON m.id = u.usual_mall_id`;

async function publicUser(userId) {
  const [rows] = await db.execute(`${USER_SQL} WHERE u.id = ?`, [userId]);
  return rows[0] || null;
}

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password || password.length < 8) return res.status(400).json({ message: 'Name, email, and an 8-character password are required.' });
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await db.execute('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)', [name, email.toLowerCase(), passwordHash]);
    const user = await publicUser(result.insertId);
    res.status(201).json({ token: tokenFor(user), user });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'An account with that email already exists.' });
    next(error);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const [rows] = await db.execute('SELECT id, password_hash FROM users WHERE email = ?', [req.body.email?.toLowerCase() || '']);
    const found = rows[0];
    if (!found || !(await bcrypt.compare(req.body.password || '', found.password_hash))) return res.status(401).json({ message: 'Incorrect email or password.' });
    const user = await publicUser(found.id);
    res.json({ token: tokenFor(user), user });
  } catch (error) { next(error); }
});

router.post('/forgot-password', resetLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const generic = { message: 'If an account matches that email, password reset instructions have been prepared.' };
    if (!email) return res.status(400).json({ message: 'Enter your email address.' });
    const [rows] = await db.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (rows[0]) {
      const rawToken = generateResetToken();
      const tokenHash = hashResetToken(rawToken);
      const expiresAt = resetExpiryDate();
      await db.execute(
        'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
        [rows[0].id, tokenHash, expiresAt]
      );
      // Note: Do NOT log rawToken or return it in the HTTP response.
      // Email provider integration (SMTP/API) would dispatch rawToken here when configured.
    }
    res.json(generic);
  } catch (error) { next(error); }
});

router.post('/reset-password', resetLimiter, async (req, res, next) => {
  const token = String(req.body.token || '').trim();
  const newPassword = String(req.body.newPassword || '');
  if (!token) return res.status(400).json({ message: 'A valid password reset token is required.' });
  if (newPassword.length < 8) return res.status(400).json({ message: 'Use a new password with at least 8 characters.' });

  const tokenHash = hashResetToken(token);
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT id, user_id AS userId, expires_at AS expiresAt, used_at AS usedAt FROM password_reset_tokens WHERE token_hash = ? FOR UPDATE',
      [tokenHash]
    );
    const record = rows[0];
    if (!isResetTokenValid(record)) {
      await connection.rollback();
      return res.status(400).json({ message: 'Reset token is invalid or has expired.' });
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await connection.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, record.userId]);
    await connection.execute('UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?', [record.id]);
    await connection.execute(
      'UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE user_id = ? AND used_at IS NULL',
      [record.userId]
    );
    await connection.commit();
    res.json({ message: 'Your password has been reset. Sign in with your new password.' });
  } catch (error) {
    await connection.rollback().catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await publicUser(req.user.id);
    if (!user) return res.status(404).json({ message: 'Account not found.' });
    res.json({ user });
  } catch (error) { next(error); }
});

router.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const name = req.body.name != null ? String(req.body.name).trim() : undefined;
    const usualProvided = Object.prototype.hasOwnProperty.call(req.body, 'usualMallId') || Object.prototype.hasOwnProperty.call(req.body, 'usual_mall_id');
    const usualRaw = req.body.usualMallId ?? req.body.usual_mall_id;
    if (name !== undefined && !name) return res.status(400).json({ message: 'Enter your name.' });
    if (name) await db.execute('UPDATE users SET name = ? WHERE id = ?', [name, req.user.id]);
    if (usualProvided) {
      const usualMallId = usualRaw === '' || usualRaw == null ? null : Number(usualRaw);
      if (usualMallId) {
        const [malls] = await db.execute('SELECT id FROM malls WHERE id = ?', [usualMallId]);
        if (!malls[0]) return res.status(404).json({ message: 'That car park was not found.' });
      }
      await db.execute('UPDATE users SET usual_mall_id = ? WHERE id = ?', [usualMallId || null, req.user.id]);
    }
    const costProvided = Object.prototype.hasOwnProperty.call(req.body, 'preferredMaxCost') || Object.prototype.hasOwnProperty.call(req.body, 'preferred_max_cost');
    const distanceProvided = Object.prototype.hasOwnProperty.call(req.body, 'preferredMaxDistanceKm') || Object.prototype.hasOwnProperty.call(req.body, 'preferred_max_distance_km');
    const crowdingProvided = Object.prototype.hasOwnProperty.call(req.body, 'preferLowCrowding') || Object.prototype.hasOwnProperty.call(req.body, 'prefer_low_crowding');
    if (costProvided) {
      const raw = req.body.preferredMaxCost ?? req.body.preferred_max_cost;
      const value = raw === '' || raw == null ? null : Number(raw);
      if (value != null && (!Number.isFinite(value) || value < 0)) return res.status(400).json({ message: 'Preferred max cost must be a positive number.' });
      await db.execute('UPDATE users SET preferred_max_cost = ? WHERE id = ?', [value, req.user.id]);
    }
    if (distanceProvided) {
      const raw = req.body.preferredMaxDistanceKm ?? req.body.preferred_max_distance_km;
      const value = raw === '' || raw == null ? null : Number(raw);
      if (value != null && (!Number.isFinite(value) || value < 0)) return res.status(400).json({ message: 'Preferred max distance must be a positive number.' });
      await db.execute('UPDATE users SET preferred_max_distance_km = ? WHERE id = ?', [value, req.user.id]);
    }
    if (crowdingProvided) {
      const raw = req.body.preferLowCrowding ?? req.body.prefer_low_crowding;
      const value = raw === true || raw === 1 || raw === '1' || raw === 'true' ? 1 : 0;
      await db.execute('UPDATE users SET prefer_low_crowding = ? WHERE id = ?', [value, req.user.id]);
    }
    const user = await publicUser(req.user.id);
    res.json({ token: tokenFor(user), user });
  } catch (error) { next(error); }
});

router.patch('/password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ message: 'Use a new password with at least 8 characters.' });
    }
    const [rows] = await db.execute('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!rows[0] || !(await bcrypt.compare(currentPassword || '', rows[0].password_hash))) {
      return res.status(401).json({ message: 'Current password is incorrect.' });
    }
    await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(newPassword, 12), req.user.id]);
    res.json({ message: 'Password updated.' });
  } catch (error) { next(error); }
});

export default router;
