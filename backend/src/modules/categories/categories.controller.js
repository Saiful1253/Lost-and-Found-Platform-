const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const cache = require('../../utils/cache');

const CATEGORIES_CACHE_KEY = 'categories:active';
const CATEGORIES_CACHE_TTL_MS = 60000;
const invalidateCategories = () => {
  cache.clear('categories:');
  cache.del('ai:categories-summary');
};

function validateCategoryName(name) {
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 100) {
    throw new AppError('Category name must be between 1 and 100 characters', 400);
  }
}

function validateCategorySlug(slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug.trim().toLowerCase())) {
    throw new AppError('Slug must use lowercase letters, numbers, and hyphens', 400);
  }
  if (slug.trim().length > 120) {
    throw new AppError('Category slug must be 120 characters or fewer', 400);
  }
}

function slugBase(name) {
  const slug = name.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
    .replace(/-+$/g, '');
  return slug || 'category';
}

async function createUniqueSlug(name, excludeId) {
  const base = slugBase(name);
  for (let suffix = 1; suffix <= Number.MAX_SAFE_INTEGER; suffix += 1) {
    const tail = suffix === 1 ? '' : `-${suffix}`;
    const candidate = `${base.slice(0, 120 - tail.length).replace(/-+$/g, '')}${tail}`;
    const params = [candidate];
    let sql = 'SELECT 1 FROM categories WHERE slug = $1';
    if (excludeId != null) {
      params.push(excludeId);
      sql += ' AND id <> $2';
    }
    sql += ' LIMIT 1';
    const result = await query(sql, params);
    if (!result.rowCount) return candidate;
  }
  throw new AppError('Could not generate a unique category slug', 500);
}

function handleCategoryWriteError(error, next) {
  if (error.code === '23505') {
    return next(new AppError('A category with this name or slug already exists', 409));
  }
  return next(error);
}

/**
 * Get all active categories
 */
const getAllCategories = async (req, res, next) => {
  try {
    const rows = await cache.wrap(CATEGORIES_CACHE_KEY, CATEGORIES_CACHE_TTL_MS, async () => {
      const result = await query(
        `SELECT id, parent_id, name, slug, description, icon_url, is_active
         FROM categories
         WHERE is_active = TRUE
         ORDER BY name ASC`
      );
      return result.rows;
    });
    return sendSuccess(res, { data: rows });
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
    validateCategoryName(name);
    const categorySlug = slug == null || (typeof slug === 'string' && !slug.trim())
      ? await createUniqueSlug(name)
      : slug;
    validateCategorySlug(categorySlug);
    if (description != null && (typeof description !== 'string' || description.length > 1000)) {
      throw new AppError('Description must be 1000 characters or fewer', 400);
    }

    const result = await query(
      `INSERT INTO categories (name, slug, description, parent_id, icon_url)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [name.trim(), categorySlug.trim().toLowerCase(), description ? description.trim() : null, parent_id || null, icon_url || null]
    );
    invalidateCategories();

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Category created successfully',
      data: result.rows[0]
    });
  } catch (error) {
    handleCategoryWriteError(error, next);
  }
};

const updateCategory = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new AppError('Invalid category ID', 400);

    const fields = [];
    const values = [];
    const addField = (column, value) => {
      values.push(value);
      fields.push(`${column} = $${values.length}`);
    };

    const hasName = Object.prototype.hasOwnProperty.call(req.body, 'name');
    const hasSlug = Object.prototype.hasOwnProperty.call(req.body, 'slug');
    if (hasName) {
      validateCategoryName(req.body.name);
      addField('name', req.body.name.trim());
    }
    if (hasSlug || hasName) {
      const categorySlug = hasSlug
        ? req.body.slug
        : await createUniqueSlug(req.body.name, id);
      validateCategorySlug(categorySlug);
      addField('slug', categorySlug.trim().toLowerCase());
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'description')) {
      const description = req.body.description;
      if (description != null && (typeof description !== 'string' || description.length > 1000)) {
        throw new AppError('Description must be 1000 characters or fewer', 400);
      }
      addField('description', description ? description.trim() : null);
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'is_active')) {
      if (typeof req.body.is_active !== 'boolean') throw new AppError('is_active must be a boolean', 400);
      addField('is_active', req.body.is_active);
    }
    if (!fields.length) throw new AppError('No category changes were provided', 400);

    fields.push('updated_at = NOW()');
    values.push(id);
    const result = await query(
      `UPDATE categories SET ${fields.join(', ')}
       WHERE id = $${values.length}
       RETURNING id, name, slug, description, icon_url, is_active, created_at`,
      values
    );
    if (!result.rowCount) throw new AppError('Category not found', 404);
    invalidateCategories();
    return sendSuccess(res, { message: 'Category updated successfully', data: result.rows[0] });
  } catch (error) {
    handleCategoryWriteError(error, next);
  }
};

const deleteCategory = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new AppError('Invalid category ID', 400);
    const result = await query('DELETE FROM categories WHERE id = $1 RETURNING id', [id]);
    if (!result.rowCount) throw new AppError('Category not found', 404);
    invalidateCategories();
    return sendSuccess(res, { message: 'Category deleted successfully', data: { id } });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  invalidateCategories
};
