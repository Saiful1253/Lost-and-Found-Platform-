const nodemailer = require('nodemailer');

const DEFAULT_HOST = 'smtp.gmail.com';
const DEFAULT_PORT = 465;

const getConfig = () => {
  const user = String(process.env.MAIL_USER || '').trim();
  const pass = String(process.env.MAIL_PASS || '').replace(/\s+/g, '');
  if (!user || !pass) return null;

  const port = Number(process.env.MAIL_PORT || DEFAULT_PORT) || DEFAULT_PORT;
  const secure = String(process.env.MAIL_SECURE || 'true') === 'true' || port === 465;
  const host = String(process.env.MAIL_HOST || DEFAULT_HOST).trim() || DEFAULT_HOST;
  const from = String(process.env.MAIL_FROM || '').trim() || `LostLink <${user}>`;

  return { host, port, secure, user, pass, from };
};

let cached = { key: '', transporter: null };

const getTransporter = () => {
  const config = getConfig();
  if (!config) return null;

  const key = JSON.stringify(config);
  if (cached.transporter && cached.key === key) {
    return { transporter: cached.transporter, config };
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
  });

  cached = { key, transporter };
  return { transporter, config };
};

const isConfigured = () => Boolean(getConfig());

const sendMail = async ({ to, subject, text, html }) => {
  const active = getTransporter();
  if (!active) return { sent: false, reason: 'not_configured' };

  await active.transporter.sendMail({
    from: active.config.from,
    to,
    subject,
    text,
    html,
  });
  return { sent: true };
};

const buildResetHtml = (resetUrl, expiresIn) => `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a;">
    <h2 style="margin:0 0 8px;">Reset your LostLink password</h2>
    <p style="color:#475569;line-height:1.6;margin:0 0 20px;">
      We received a request to reset the password for your LostLink account.
      Click the button below to choose a new password.
    </p>
    <p style="text-align:center;margin:0 0 24px;">
      <a href="${resetUrl}"
         style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;
                padding:12px 24px;border-radius:8px;font-weight:600;">
        Reset Password
      </a>
    </p>
    <p style="color:#64748b;font-size:13px;line-height:1.6;margin:0 0 20px;">
      This link expires in ${expiresIn}.
    </p>
    <p style="color:#94a3b8;font-size:12px;line-height:1.6;margin:0;">
      If you didn't request a password reset, you can safely ignore this email.
    </p>
  </div>
`;

const sendPasswordResetEmail = async (to, resetUrl, { expiresIn = '15 minutes' } = {}) =>
  sendMail({
    to,
    subject: 'Reset your LostLink password',
    text: `Reset your LostLink password (expires in ${expiresIn}): ${resetUrl}`,
    html: buildResetHtml(resetUrl, expiresIn),
  });

module.exports = {
  isConfigured,
  sendMail,
  sendPasswordResetEmail,
};
