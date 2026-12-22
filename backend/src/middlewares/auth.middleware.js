const jwt = require('jsonwebtoken');
const { AppError } = require('./error.middleware');
const { query } = require('../config/db');
const cache = require('../utils/cache');

const AUTH_CACHE_TTL_MS = 30000;
const authCacheKey = (id) => `auth:user:${id}`;

async function loadUser(id) {
  return cache.wrap(authCacheKey(id), AUTH_CACHE_TTL_MS, async () => {
    const result = await query(
      'SELECT id, full_name, email, role, is_active FROM users WHERE id = $1',
      [id]
    );
    return result.rows[0] || null;
  });
}

// Call after any change that affects login/role/is_active so cached auth rows
// do not outlive the change.
const invalidateUser = (id) => cache.del(authCacheKey(id));
const clearAuthCache = () => cache.clear('auth:user:');

/**
 * Middleware to authenticate requests via JWT
 */
const authenticate = async (req, res, next) => {
  try {
    let token = null;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return next(new AppError('Authentication required. Please provide a valid Bearer token.', 401));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');

    // Verify user still exists in database (short-lived cache avoids a DB
    // round-trip on every authenticated request).
    const user = await loadUser(decoded.id);

    if (!user) {
      return next(new AppError('User belonging to this token no longer exists.', 401));
    }

    if (!user.is_active) {
      return next(new AppError('Your account has been banned or deactivated. Contact support.', 403));
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return next(new AppError('Invalid token. Please log in again.', 401));
    }
    if (error.name === 'TokenExpiredError') {
      return next(new AppError('Token expired. Please log in again.', 401));
    }
    next(error);
  }
};

/**
 * Middleware to authorize user roles
 * @param  {...string} roles - e.g. 'admin', 'finder', 'item_owner'
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action.', 403));
    }
    next();
  };
};

module.exports = {
  authenticate,
  authorize,
  invalidateUser,
  clearAuthCache
};
