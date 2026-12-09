const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../../config/db');
const { AppError } = require('../../middlewares/error.middleware');
const { sendSuccess } = require('../../utils/response');

const generateToken = (user) => {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET || 'secret',
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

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
      `SELECT id, full_name, email, password_hash, phone, role, is_active, is_verified
       FROM users WHERE email = $1`,
      [email.toLowerCase().trim()]
    );

    if (result.rowCount === 0) {
      return next(new AppError('Invalid email or password', 401));
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return next(new AppError('Your account has been deactivated. Please contact support.', 403));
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

const getMe = async (req, res) => {
  return sendSuccess(res, {
    message: 'Current user profile retrieved',
    data: { user: req.user }
  });
};

module.exports = {
  register,
  login,
  getMe
};
