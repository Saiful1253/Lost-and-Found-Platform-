const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const bcrypt = require('bcryptjs');

/**
 * Get logged-in user's profile
 */
const getProfile = async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, full_name, email, phone, role, avatar_url, is_active, is_verified, last_login_at, created_at
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );
    if (result.rowCount === 0) return next(new AppError('User not found', 404));
    return sendSuccess(res, { data: result.rows[0] });
  } catch (error) { next(error); }
};

/**
 * Update logged-in user's profile (name/email/phone/avatar_url)
 */
const updateProfile = async (req, res, next) => {
  try {
    const { full_name, email, phone, avatar_url } = req.body;
    const userId = req.user.id;

    if (email) {
      const normalized = String(email).trim().toLowerCase();
      const emailOk = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(normalized);
      if (!emailOk) return next(new AppError('Please provide a valid email address', 400));
      const dup = await query('SELECT id FROM users WHERE email = $1 AND id <> $2', [normalized, userId]);
      if (dup.rowCount > 0) return next(new AppError('This email is already in use', 409));
    }

    const result = await query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           email = COALESCE($2, email),
           phone = COALESCE($3, phone),
           avatar_url = COALESCE($4, avatar_url),
           updated_at = now()
       WHERE id = $5
       RETURNING id, full_name, email, phone, role, avatar_url, is_active, is_verified, last_login_at, created_at, updated_at`,
      [
        full_name ? String(full_name).trim() : null,
        email ? String(email).trim().toLowerCase() : null,
        phone !== undefined ? (phone ? String(phone).trim() : null) : null,
        avatar_url !== undefined ? (avatar_url || null) : null,
        userId
      ]
    );

    return sendSuccess(res, { message: 'Profile updated successfully', data: result.rows[0] });
  } catch (error) { next(error); }
};

/**
 * Change logged-in user's password
 */
const changePassword = async (req, res, next) => {
  try {
    const { current_password, new_password } = req.body;
    if (!current_password || !new_password) {
      return next(new AppError('Current password and new password are required', 400));
    }
    if (String(new_password).length < 6) {
      return next(new AppError('New password must be at least 6 characters', 400));
    }

    const userRes = await query('SELECT id, password_hash FROM users WHERE id = $1', [req.user.id]);
    if (userRes.rowCount === 0) return next(new AppError('User not found', 404));

    const ok = await bcrypt.compare(String(current_password), userRes.rows[0].password_hash);
    if (!ok) return next(new AppError('Current password is incorrect', 400));

    const hash = await bcrypt.hash(String(new_password), 10);
    await query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [hash, req.user.id]);

    return sendSuccess(res, { message: 'Password changed successfully' });
  } catch (error) { next(error); }
};

/**
 * Upload profile avatar (image)
 */
const uploadAvatar = async (req, res, next) => {
  try {
    if (!req.file) return next(new AppError('Avatar image is required', 400));
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) {
      return next(new AppError('Only JPG, PNG, WEBP images are allowed', 400));
    }
    const avatarUrl = `/uploads/${req.file.filename}`;
    const result = await query(
      `UPDATE users SET avatar_url = $1, updated_at = now() WHERE id = $2
       RETURNING id, full_name, email, phone, role, avatar_url, is_active, is_verified, last_login_at, created_at, updated_at`,
      [avatarUrl, req.user.id]
    );
    return sendSuccess(res, { message: 'Profile picture updated successfully', data: result.rows[0] });
  } catch (error) { next(error); }
};

module.exports = { getProfile, updateProfile, changePassword, uploadAvatar };
