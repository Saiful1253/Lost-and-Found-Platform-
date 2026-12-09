const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Get all active categories
 */
const getAllCategories = async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, parent_id, name, slug, description, icon_url, is_active
       FROM categories
       WHERE is_active = TRUE
       ORDER BY name ASC`
    );
    return sendSuccess(res, { data: result.rows });
  } catch (error) {
    next(error);
  }
};

/**
 * Create a new category (Admin only)
 */
const createCategory = async (req, res, next) => {
  try {
    const { name, slug, description, parent_id, icon_url } = req.body;
    if (!name || !slug) {
      return next(new AppError('Category name and slug are required', 400));
    }

    const result = await query(
      `INSERT INTO categories (name, slug, description, parent_id, icon_url)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [name.trim(), slug.trim().toLowerCase(), description || null, parent_id || null, icon_url || null]
    );

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Category created successfully',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllCategories,
  createCategory
};
