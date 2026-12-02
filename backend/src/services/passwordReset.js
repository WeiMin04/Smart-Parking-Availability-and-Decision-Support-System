import crypto from 'crypto';

export const DEFAULT_RESET_TTL_MINUTES = 20;

export function generateResetToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function resetExpiryDate(ttlMinutes = process.env.PASSWORD_RESET_TTL_MINUTES) {
  const mins = Math.max(5, Math.min(60, Number(ttlMinutes) || DEFAULT_RESET_TTL_MINUTES));
  return new Date(Date.now() + mins * 60000);
}

export function isResetTokenValid(row, now = new Date()) {
  if (!row) return false;
  if (row.used_at || row.usedAt) return false;
  const expires = new Date(row.expires_at || row.expiresAt);
  if (Number.isNaN(expires.getTime())) return false;
  return expires.getTime() > now.getTime();
}
