const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { query } = require('../../config/db');
const { AppError } = require('../../middlewares/error.middleware');
const { sendSuccess } = require('../../utils/response');
const { sendPasswordResetEmail } = require('../../utils/mailer');

const JWT_SECRET = process.env.JWT_SECRET || 'secret';
const RESET_TOKEN_TTL = process.env.RESET_TOKEN_TTL || '15m';

const generateToken = (user) => {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

// Ties a reset token to the current password hash: once the password changes,
// the token stops working, making it effectively single-use.
const passwordFingerprint = (passwordHash) =>
  crypto.createHmac('sha256', JWT_SECRET).update(passwordHash).digest('hex');

const register = async (req, res, next) => {
  try {
    const { full_name, email, password, phone, role } = req.body;

    if (!full_name || !email || !password) {
      return next(new AppError('Full name, email, and password are required', 400));
    }

    const assignedRole = role === 'admin' ? 'finder' : (role || 'finder'); // Admin creation should be restricted

    // Check existing email
    const existing = await query('SELECT id FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    if (existing.rowCount > 0) {
      return next(new AppError('Email is already registered', 409));
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const result = await query(
      `INSERT INTO users (full_name, email, password_hash, phone, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, full_name, email, phone, role, is_active, is_verified, created_at`,
      [full_name.trim(), email.toLowerCase().trim(), passwordHash, phone || null, assignedRole]
    );

    const newUser = result.rows[0];
    const token = generateToken(newUser);

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Registration successful',
      data: { user: newUser, token }
    });
  } catch (error) {
    next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return next(new AppError('Please provide email and password', 400));
    }

    const result = await query(
      `SELECT id, full_name, email, password_hash, phone, role, avatar_url, is_active, is_verified
       FROM users WHERE email = $1`,
      [email.toLowerCase().trim()]
    );

    if (result.rowCount === 0) {
      return next(new AppError('Invalid email or password', 401));
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return next(new AppError('Your account has been banned. Please contact support or sign up with a different email.', 403));
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return next(new AppError('Invalid email or password', 401));
    }

    // Update last_login_at
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);

    delete user.password_hash;
    const token = generateToken(user);

    return sendSuccess(res, {
      message: 'Login successful',
      data: { user, token }
    });
  } catch (error) {
    next(error);
  }
};

const forgotPassword = async (req, res, next) => {
  try {
    const email = String(req.body.email || '').toLowerCase().trim();
    if (!email) {
      return next(new AppError('Please provide your email address', 400));
    }

    // Same response whether or not the account exists, to avoid email enumeration.
    const genericMessage = 'If an account with that email exists, a password reset link has been sent.';

    const result = await query(
      'SELECT id, email, password_hash FROM users WHERE email = $1 AND is_active = TRUE',
      [email]
    );

    if (result.rowCount === 0) {
      return sendSuccess(res, { message: genericMessage });
    }

    const user = result.rows[0];
    const resetToken = jwt.sign(
      { id: user.id, purpose: 'password_reset', chk: passwordFingerprint(user.password_hash) },
      JWT_SECRET,
      { expiresIn: RESET_TOKEN_TTL }
    );

    // The request may come from the admin, finder or item-owner panel. Each
    // panel has its own reset page, so the link must point back to the panel
    // that asked for it.
    const panelOrigins = {
      admin: process.env.ADMIN_ORIGIN || 'http://localhost:5500',
      finder: process.env.FINDER_ORIGIN || 'http://localhost:5501',
      item_owner: process.env.OWNER_ORIGIN || 'http://localhost:5502'
    };
    const panel = ['finder', 'item_owner'].includes(req.body.panel) ? req.body.panel : 'admin';
    const resetUrl = panel === 'admin'
      ? `${panelOrigins.admin}/index.html?reset=${resetToken}`
      : `${panelOrigins[panel]}/reset-password.html?token=${resetToken}`;

    // Try to email the link. If SMTP isn't configured or the send fails we
    // fall back to logging it, and expose the token only in non-production.
    let delivered = false;
    try {
      const result = await sendPasswordResetEmail(user.email, resetUrl, { expiresIn: RESET_TOKEN_TTL });
      delivered = result.sent;
    } catch (mailErr) {
      console.error('[Password Reset] Email send failed:', mailErr.message);
    }

    if (!delivered) {
      console.error(`[Password Reset] Email was not sent for ${user.email}. Check the SMTP settings.`);
      console.log(`[Password Reset] Link for ${user.email}: ${resetUrl}`);
    }

    // The reset link is only delivered by email; never return the token in the
    // API response, so the new-password form can only be opened from the email.
    return sendSuccess(res, { message: genericMessage });
  } catch (error) {
    next(error);
  }
};

const resetPassword = async (req, res, next) => {
  try {
    const { token, password } = req.body;
    if (!token || !password) {
      return next(new AppError('Reset token and new password are required', 400));
    }
    if (String(password).length < 6) {
      return next(new AppError('New password must be at least 6 characters', 400));
    }

    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch (err) {
      return next(new AppError('This reset link is invalid or has expired', 400));
    }

    if (payload.purpose !== 'password_reset' || !payload.id) {
      return next(new AppError('This reset link is invalid or has expired', 400));
    }

    const result = await query(
      'SELECT id, password_hash, is_active FROM users WHERE id = $1',
      [payload.id]
    );
    if (result.rowCount === 0) {
      return next(new AppError('This reset link is invalid or has expired', 400));
    }

    const user = result.rows[0];
    if (!user.is_active) {
      return next(new AppError('This account has been deactivated. Please contact support.', 403));
    }
    if (payload.chk !== passwordFingerprint(user.password_hash)) {
      return next(new AppError('This reset link is invalid or has expired', 400));
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    await query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [passwordHash, user.id]);

    return sendSuccess(res, { message: 'Password reset successful. You can now sign in with your new password.' });
  } catch (error) {
    next(error);
  }
};

const getMe = async (req, res) => {
  return sendSuccess(res, {
    message: 'Current user profile retrieved',
    data: { user: req.user }
  });
};

module.exports = {
  register,
  login,
  forgotPassword,
  resetPassword,
  getMe
};
