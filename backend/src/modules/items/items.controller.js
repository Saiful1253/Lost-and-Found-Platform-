const { query, withTransaction } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Get public found items (uses v_public_found_items view)
 */
const getFoundItems = async (req, res, next) => {
  try {
    const { search, category_id, limit = 20, offset = 0 } = req.query;
    let sql = `
      SELECT
        v.id, fi.category_id, v.category AS category_name,
        v.title, v.description, v.date_found, v.location_text,
        v.latitude, v.longitude, v.status, v.created_at,
        (SELECT photo_url FROM item_photos WHERE found_item_id = v.id AND is_primary = TRUE LIMIT 1) AS primary_photo_url
      FROM v_public_found_items v
      JOIN found_items fi ON fi.id = v.id
      WHERE v.status = 'active'
    `;
    const params = [];

    if (category_id) {
      params.push(category_id);
      sql += ` AND fi.category_id = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      sql += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
    }

    params.push(parseInt(limit, 10));
    sql += ` ORDER BY v.created_at DESC LIMIT $${params.length}`;

    params.push(parseInt(offset, 10));
    sql += ` OFFSET $${params.length}`;

    const result = await query(sql, params);
    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * Post a found item (with optional photo upload)
 */
const createFoundItem = async (req, res, next) => {
  try {
    const finder_id = req.user.id;
    const { category_id, title, description, date_found, location_text, latitude, longitude } = req.body;

    if (!title) {
      return next(new AppError('Item title is required', 400));
    }

    const item = await withTransaction(async (client) => {
      const itemRes = await client.query(
        `INSERT INTO found_items (finder_id, category_id, title, description, date_found, location_text, latitude, longitude)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          finder_id,
          category_id || null,
          title.trim(),
          description || null,
          date_found || new Date().toISOString().split('T')[0],
          location_text || null,
          latitude || null,
          longitude || null
        ]
      );

      const createdItem = itemRes.rows[0];

      if (req.file) {
        const photoUrl = `/uploads/${req.file.filename}`;
        await client.query(
          `INSERT INTO item_photos (found_item_id, photo_url, is_primary)
           VALUES ($1, $2, TRUE)`,
          [createdItem.id, photoUrl]
        );
        createdItem.primary_photo_url = photoUrl;
      }

      return createdItem;
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Found item reported successfully',
      data: item
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get active lost reports
 */
const getLostReports = async (req, res, next) => {
  try {
    const { search, category_id, limit = 20, offset = 0 } = req.query;
    let sql = `
      SELECT lr.*, c.name AS category_name,
             (SELECT photo_url FROM item_photos WHERE lost_report_id = lr.id AND is_primary = TRUE LIMIT 1) AS primary_photo_url
      FROM lost_reports lr
      LEFT JOIN categories c ON lr.category_id = c.id
      WHERE lr.status = 'active'
    `;
    const params = [];

    if (category_id) {
      params.push(category_id);
      sql += ` AND lr.category_id = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      sql += ` AND (lr.title ILIKE $${params.length} OR lr.description ILIKE $${params.length})`;
    }

    params.push(parseInt(limit, 10));
    sql += ` ORDER BY lr.created_at DESC LIMIT $${params.length}`;

    params.push(parseInt(offset, 10));
    sql += ` OFFSET $${params.length}`;

    const result = await query(sql, params);
    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * Submit a lost report (with optional photo upload)
 */
const createLostReport = async (req, res, next) => {
  try {
    const owner_id = req.user.id;
    const { category_id, title, description, date_lost, location_text, latitude, longitude } = req.body;

    if (!title) {
      return next(new AppError('Lost report title is required', 400));
    }

    const report = await withTransaction(async (client) => {
      const reportRes = await client.query(
        `INSERT INTO lost_reports (owner_id, category_id, title, description, date_lost, location_text, latitude, longitude)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          owner_id,
          category_id || null,
          title.trim(),
          description || null,
          date_lost || new Date().toISOString().split('T')[0],
          location_text || null,
          latitude || null,
          longitude || null
        ]
      );

      const createdReport = reportRes.rows[0];

      if (req.file) {
        const photoUrl = `/uploads/${req.file.filename}`;
        await client.query(
          `INSERT INTO item_photos (lost_report_id, photo_url, is_primary)
           VALUES ($1, $2, TRUE)`,
          [createdReport.id, photoUrl]
        );
        createdReport.primary_photo_url = photoUrl;
      }

      return createdReport;
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Lost report submitted successfully',
      data: report
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Request exact location reveal for a found item
 */
const requestLocation = async (req, res, next) => {
  try {
    const found_item_id = req.params.id;
    const requester_id = req.user.id;
    const { reason } = req.body;

    const itemRes = await query('SELECT id FROM found_items WHERE id = $1', [found_item_id]);
    if (itemRes.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }

    const result = await query(
      `INSERT INTO location_requests (found_item_id, requester_id, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (found_item_id, requester_id) DO NOTHING
       RETURNING *`,
      [found_item_id, requester_id, reason || null]
    );

    if (result.rowCount === 0) {
      return next(new AppError('You have already requested location access for this item', 409));
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Location request submitted for admin approval',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getFoundItems,
  createFoundItem,
  getLostReports,
  createLostReport,
  requestLocation
};
