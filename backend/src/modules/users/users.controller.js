const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const bcrypt = require('bcryptjs');
const {
  startLiveLocationSession: createLiveLocationSession,
  setLiveLocation,
  removeLiveLocation
} = require('../../realtime/eventHub');
const { invalidateUser } = require('../../middlewares/auth.middleware');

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
    const { full_name, phone, avatar_url } = req.body;
    const userId = req.user.id;

    const hasAvatar = Object.prototype.hasOwnProperty.call(req.body, 'avatar_url');

    // Email is the login ID and is intentionally immutable, so it is never
    // updated here even if the client sends a new value.
    const result = await query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           phone = COALESCE($2, phone),
           avatar_url = CASE WHEN $5 THEN $3 ELSE avatar_url END,
           updated_at = now()
       WHERE id = $4
       RETURNING id, full_name, email, phone, role, avatar_url, is_active, is_verified, last_login_at, created_at, updated_at`,
      [
        full_name ? String(full_name).trim() : null,
        phone !== undefined ? (phone ? String(phone).trim() : null) : null,
        hasAvatar ? (avatar_url || null) : null,
        userId,
        hasAvatar
      ]
    );

    if (full_name) invalidateUser(userId);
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

const updateLiveLocation = (req, res, next) => {
  const { latitude, longitude, share_session_id: shareSessionId } = req.body || {};
  if (
    typeof shareSessionId !== 'string' ||
    !/^[a-f0-9]{48}$/.test(shareSessionId) ||
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return next(new AppError('Valid latitude and longitude are required', 400));
  }

  if (!setLiveLocation(req.user, latitude, longitude, shareSessionId)) {
    return next(new AppError('Location sharing has been stopped. Start sharing again to continue.', 409));
  }
  return sendSuccess(res, { message: 'Live location updated' });
};

const startLiveLocationSharing = (req, res) => {
  const shareSessionId = createLiveLocationSession(req.user.id);
  return sendSuccess(res, { data: { share_session_id: shareSessionId } });
};

const stopLiveLocationSharing = (req, res) => {
  removeLiveLocation(req.user.id);
  return sendSuccess(res, { message: 'Live location sharing stopped' });
};

module.exports = {
  getProfile,
  updateProfile,
  changePassword,
  uploadAvatar,
  startLiveLocationSharing,
  updateLiveLocation,
  stopLiveLocationSharing
};
