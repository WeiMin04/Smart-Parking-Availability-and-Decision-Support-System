/**
 * Password-reset email delivery over SMTP. Configuration comes only from the environment:
 *   SMTP_HOST, SMTP_PORT (default 587), SMTP_SECURE ('true' for implicit TLS, default for port 465),
 *   SMTP_USER + SMTP_PASS (optional pair), SMTP_FROM, APP_BASE_URL (public frontend URL).
 * Neither the raw reset token nor the SMTP password is ever logged.
 */
const pending = new Set();
let transportOverride = null;
let cachedTransport = null;
let cachedKey = null;

export function setMailTransport(transport) {
  transportOverride = transport;
}

export function mailerConfig(env = process.env) {
  const problems = [];
  const host = String(env.SMTP_HOST || '').trim();
  const from = String(env.SMTP_FROM || '').trim();
  const appBaseUrl = String(env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  const port = Number(env.SMTP_PORT || 587);
  const user = String(env.SMTP_USER || '').trim();
  const hasPass = Boolean(env.SMTP_PASS);
  if (!host) problems.push('SMTP_HOST is not set');
  if (!from) problems.push('SMTP_FROM is not set');
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('SMTP_PORT is invalid');
  if (Boolean(user) !== hasPass) problems.push('SMTP_USER and SMTP_PASS must be set together');
  let base = null;
  try {
    base = appBaseUrl ? new URL(appBaseUrl) : null;
  } catch {
    base = null;
  }
  if (!base) problems.push('APP_BASE_URL is not a valid URL');
  else if (env.NODE_ENV === 'production' && base.protocol !== 'https:') problems.push('APP_BASE_URL must use https in production');
  else if (!['http:', 'https:'].includes(base.protocol)) problems.push('APP_BASE_URL must be http(s)');
  return {
    configured: problems.length === 0,
    problems,
    host,
    port,
    secure: env.SMTP_SECURE != null ? String(env.SMTP_SECURE).toLowerCase() === 'true' : port === 465,
    user: user || null,
    from,
    appBaseUrl
  };
}

/** The token travels in the URL fragment so it is not sent to servers, proxies or Referer headers. */
export function passwordResetLink(appBaseUrl, rawToken) {
  return `${appBaseUrl}/#reset=${encodeURIComponent(rawToken)}`;
}

export function passwordResetEmail({ name, link, ttlMinutes }) {
  const greeting = name ? `Hi ${name},` : 'Hi,';
  const text = [
    greeting,
    '',
    'Someone asked to reset the password for your Parkwise account.',
    `Open this link within ${ttlMinutes} minutes to choose a new password (it works once):`,
    link,
    '',
    'If you did not ask for this, ignore this email; your password will not change.',
    '— Parkwise'
  ].join('\n');
  const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<p>${escape(greeting)}</p>
<p>Someone asked to reset the password for your Parkwise account.</p>
<p>Open this link within ${Number(ttlMinutes)} minutes to choose a new password (it works once):<br><a href="${escape(link)}">Reset your Parkwise password</a></p>
<p>If you did not ask for this, ignore this email; your password will not change.</p>
<p>— Parkwise</p>`;
  return { subject: 'Reset your Parkwise password', text, html };
}

async function transportFor(config, env) {
  if (transportOverride) return transportOverride;
  const key = `${config.host}:${config.port}:${config.secure}:${config.user || ''}`;
  if (cachedTransport && cachedKey === key) return cachedTransport;
  const nodemailer = (await import('nodemailer')).default;
  cachedTransport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    requireTLS: !config.secure && String(env.SMTP_REQUIRE_TLS ?? 'true').toLowerCase() !== 'false',
    auth: config.user ? { user: config.user, pass: env.SMTP_PASS } : undefined,
    disableFileAccess: true,
    disableUrlAccess: true
  });
  cachedKey = key;
  return cachedTransport;
}

/** Resolves to { delivered, reason }. Never throws and never logs the token or credentials. */
export async function sendPasswordResetEmail({ to, name, rawToken, ttlMinutes }, { env = process.env, logger = console } = {}) {
  const config = mailerConfig(env);
  if (!config.configured && !transportOverride) {
    return { delivered: false, reason: 'not_configured' };
  }
  const link = passwordResetLink(config.appBaseUrl || 'http://localhost:5173', rawToken);
  const message = passwordResetEmail({ name, link, ttlMinutes });
  try {
    const transport = await transportFor(config, env);
    await transport.sendMail({ from: config.from || 'Parkwise <no-reply@localhost>', to, ...message });
    return { delivered: true, reason: null };
  } catch (error) {
    logger.error(`[mailer] password reset email was not delivered (${error?.code || error?.name || 'error'})`);
    return { delivered: false, reason: 'send_failed' };
  }
}

/** Runs a delivery without delaying the HTTP response, so timing does not reveal whether the account exists. */
export function trackDelivery(promise) {
  const tracked = Promise.resolve(promise).catch(() => {}).finally(() => pending.delete(tracked));
  pending.add(tracked);
  return tracked;
}

export async function flushDeliveries() {
  while (pending.size) await Promise.all([...pending]);
}
