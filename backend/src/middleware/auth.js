import jwt from 'jsonwebtoken';
import { db } from '../config/db.js';

export function signSessionToken(user, expiresIn = '7d') {
  return jwt.sign(
    { id: user.id, role: user.role, name: user.name, sv: Number(user.sessionVersion ?? user.session_version ?? 0) },
    process.env.JWT_SECRET,
    { expiresIn }
  );
}

/**
 * Verifies the signature, then checks the account still exists and that the token's session
 * version matches users.session_version (tokens issued before revocation existed carry no
 * `sv` and count as version 0). The role comes from the database, so a demotion applies at once.
 */
export async function resolveSession(token) {
  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
  const [rows] = await db.execute('SELECT id, name, role, session_version AS sessionVersion FROM users WHERE id = ?', [claims.id]);
  const user = rows[0];
  if (!user || Number(user.sessionVersion) !== Number(claims.sv ?? 0)) return null;
  return { id: Number(user.id), role: user.role, name: user.name, sv: Number(user.sessionVersion) };
}

export async function requireAuth(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ message: 'Authentication is required.' });
  try {
    const user = await resolveSession(token);
    if (!user) return res.status(401).json({ message: 'Your session is invalid or expired. Please sign in again.' });
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

// Public endpoints may still use this middleware to associate an interaction
// with a signed-in driver. An absent, expired or revoked token does not block browsing.
export async function attachOptionalUser(req, _res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return next();
  try {
    const user = await resolveSession(token);
    if (user) req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ message: 'Administrator access is required.' });
  next();
}
