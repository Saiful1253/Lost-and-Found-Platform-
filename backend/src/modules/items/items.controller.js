const { query, withTransaction } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Get public found items (summary only; no description/location leak).
 */
const getFoundItems = async (req, res, next) => {
  try {
    const { search, category_id, limit = 20, offset = 0 } = req.query;
    let sql = `
      SELECT
        fi.id, fi.category_id, c.name AS category_name,
        fi.title, fi.date_found, fi.status, fi.created_at,
        COUNT(*) OVER() AS total_count,
        (SELECT photo_url FROM item_photos WHERE found_item_id = fi.id AND is_primary = TRUE LIMIT 1) AS primary_photo_url
      FROM found_items fi
      LEFT JOIN categories c ON c.id = fi.category_id
      WHERE fi.status = 'active'
    `;
    const params = [];

    if (category_id) {
      params.push(category_id);
      sql += ` AND fi.category_id = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      sql += ` AND fi.title ILIKE $${params.length}`;
    }

    params.push(parseInt(limit, 10));
    sql += ` ORDER BY fi.created_at DESC LIMIT $${params.length}`;

    params.push(parseInt(offset, 10));
    sql += ` OFFSET $${params.length}`;

    const result = await query(sql, params);
    const total = result.rowCount ? Number(result.rows[0].total_count) : 0;
    const rows = result.rows.map(({ total_count, ...row }) => row);
    return sendSuccess(res, { data: rows, meta: { count: rows.length, total } });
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

/**
 * Parse a positive integer route id
 */
const parseId = (value) => {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
};

/**
 * Get a single found item (login required, no finder identity, location masked)
 */
const getFoundItemById = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return next(new AppError('Invalid item id', 400));
    }

    const result = await query(
      `SELECT
         fi.id, fi.category_id, c.name AS category_name,
         fi.title, fi.description, fi.date_found, fi.status,
         fi.is_location_public, fi.created_at,
         (fi.finder_id = $2) AS is_own,
         CASE WHEN fi.is_location_public OR fi.finder_id = $2 THEN fi.location_text END AS location_text,
         (SELECT COALESCE(json_agg(
                   json_build_object('id', p.id, 'photo_url', p.photo_url, 'is_primary', p.is_primary)
                   ORDER BY p.is_primary DESC, p.id
                 ), '[]'::json)
          FROM item_photos p WHERE p.found_item_id = fi.id) AS photos
       FROM found_items fi
       LEFT JOIN categories c ON c.id = fi.category_id
       WHERE fi.id = $1 AND fi.status <> 'removed'
         AND (fi.status IN ('active', 'matched') OR fi.finder_id = $2)`,
      [id, req.user.id]
    );

    if (result.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }

    const item = result.rows[0];
    const photos = Array.isArray(item.photos) ? item.photos : [];
    const primary = photos.find((p) => p.is_primary) || photos[0];
    item.photos = photos;
    item.primary_photo_url = primary ? primary.photo_url : null;

    return sendSuccess(res, { data: item });
  } catch (error) {
    next(error);
  }
};

/**
 * Get the finder's own found posts
 */
const getFoundItemsMine = async (req, res, next) => {
  try {
    const finderId = req.user.id;
    const result = await query(
      `SELECT
         fi.*, c.name AS category_name,
         (SELECT photo_url FROM item_photos
          WHERE found_item_id = fi.id AND is_primary = TRUE LIMIT 1) AS primary_photo_url,
         (SELECT COUNT(*)::int FROM claims cl WHERE cl.found_item_id = fi.id) AS claim_count
       FROM found_items fi
       LEFT JOIN categories c ON c.id = fi.category_id
       WHERE fi.finder_id = $1 AND fi.status <> 'removed'
       ORDER BY fi.created_at DESC`,
      [finderId]
    );

    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * Edit the finder's own found item
 */
const updateFoundItem = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return next(new AppError('Invalid item id', 400));
    }

    const owner = await query(
      'SELECT id, finder_id, status FROM found_items WHERE id = $1',
      [id]
    );
    if (owner.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }
    if (owner.rows[0].finder_id !== req.user.id) {
      return next(new AppError('You can only edit your own found posts', 403));
    }
    if (!['active', 'matched'].includes(owner.rows[0].status)) {
      return next(new AppError('This post can no longer be edited', 400));
    }

    const verified = await query(
      `SELECT id FROM claims WHERE found_item_id = $1 AND status = 'verified' LIMIT 1`,
      [id]
    );
    if (verified.rowCount > 0) {
      return next(new AppError('A verified claim exists, so this post cannot be edited', 400));
    }

    const { category_id, title, description, date_found, location_text, latitude, longitude } = req.body;
    if (!title || !String(title).trim()) {
      return next(new AppError('Item title is required', 400));
    }

    const lat = latitude === '' || latitude === undefined || latitude === null ? null : Number(latitude);
    const lng = longitude === '' || longitude === undefined || longitude === null ? null : Number(longitude);
    if ((lat !== null && Number.isNaN(lat)) || (lng !== null && Number.isNaN(lng))) {
      return next(new AppError('Latitude and longitude must be numbers', 400));
    }

    const result = await query(
      `UPDATE found_items
       SET category_id = $1,
           title = $2,
           description = $3,
           date_found = COALESCE($4, date_found),
           location_text = $5,
           latitude = $6,
           longitude = $7,
           updated_at = now()
       WHERE id = $8
       RETURNING *`,
      [
        category_id || null,
        String(title).trim(),
        description || null,
        date_found || null,
        location_text || null,
        lat,
        lng,
        id
      ]
    );

    return sendSuccess(res, { message: 'Found item updated', data: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

/**
 * Remove the finder's own found item (soft delete)
 */
const deleteFoundItem = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return next(new AppError('Invalid item id', 400));
    }

    const owner = await query('SELECT id, finder_id FROM found_items WHERE id = $1', [id]);
    if (owner.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }
    if (owner.rows[0].finder_id !== req.user.id) {
      return next(new AppError('You can only remove your own found posts', 403));
    }

    const verified = await query(
      `SELECT id FROM claims WHERE found_item_id = $1 AND status = 'verified' LIMIT 1`,
      [id]
    );
    if (verified.rowCount > 0) {
      return next(new AppError('A verified claim exists, so this post cannot be removed', 400));
    }

    await query(
      `UPDATE found_items SET status = 'removed', updated_at = now() WHERE id = $1`,
      [id]
    );

    return sendSuccess(res, { message: 'Found item removed' });
  } catch (error) {
    next(error);
  }
};

/**
 * Change the finder's own found item status (active -> returned)
 */
const updateFoundItemStatus = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return next(new AppError('Invalid item id', 400));
    }

    if (req.body.status !== 'returned') {
      return next(new AppError('Status can only be set to returned', 400));
    }

    const owner = await query('SELECT id, finder_id, status FROM found_items WHERE id = $1', [id]);
    if (owner.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }
    if (owner.rows[0].finder_id !== req.user.id) {
      return next(new AppError('You can only update your own found posts', 403));
    }
    if (!['active', 'matched'].includes(owner.rows[0].status)) {
      return next(new AppError('Only an active post can be marked as returned', 400));
    }

    const result = await query(
      `UPDATE found_items SET status = 'returned', updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id]
    );

    return sendSuccess(res, { message: 'Item marked as returned', data: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

/**
 * Get the item owner's own lost reports
 */
const getLostReportsMine = async (req, res, next) => {
  try {
    const ownerId = req.user.id;
    const result = await query(
      `SELECT
         lr.*, c.name AS category_name,
         (SELECT photo_url FROM item_photos
          WHERE lost_report_id = lr.id AND is_primary = TRUE LIMIT 1) AS primary_photo_url
       FROM lost_reports lr
       LEFT JOIN categories c ON c.id = lr.category_id
       WHERE lr.owner_id = $1 AND lr.status <> 'removed'
       ORDER BY lr.created_at DESC`,
      [ownerId]
    );

    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * Edit the item owner's own lost report
 */
const updateLostReport = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return next(new AppError('Invalid report id', 400));
    }

    const owner = await query('SELECT id, owner_id, status FROM lost_reports WHERE id = $1', [id]);
    if (owner.rowCount === 0) {
      return next(new AppError('Lost report not found', 404));
    }
    if (owner.rows[0].owner_id !== req.user.id) {
      return next(new AppError('You can only edit your own lost reports', 403));
    }
    if (!['active', 'matched'].includes(owner.rows[0].status)) {
      return next(new AppError('This report can no longer be edited', 400));
    }

    const { category_id, title, description, date_lost, location_text, latitude, longitude } = req.body;
    if (!title || !String(title).trim()) {
      return next(new AppError('Report title is required', 400));
    }

    const lat = latitude === '' || latitude === undefined || latitude === null ? null : Number(latitude);
    const lng = longitude === '' || longitude === undefined || longitude === null ? null : Number(longitude);
    if ((lat !== null && Number.isNaN(lat)) || (lng !== null && Number.isNaN(lng))) {
      return next(new AppError('Latitude and longitude must be numbers', 400));
    }

    const result = await query(
      `UPDATE lost_reports
       SET category_id = $1,
           title = $2,
           description = $3,
           date_lost = COALESCE($4, date_lost),
           location_text = $5,
           latitude = $6,
           longitude = $7,
           updated_at = now()
       WHERE id = $8
       RETURNING *`,
      [
        category_id || null,
        String(title).trim(),
        description || null,
        date_lost || null,
        location_text || null,
        lat,
        lng,
        id
      ]
    );

    return sendSuccess(res, { message: 'Lost report updated', data: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

/**
 * Remove the item owner's own lost report (soft delete)
 */
const deleteLostReport = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return next(new AppError('Invalid report id', 400));
    }

    const owner = await query('SELECT id, owner_id FROM lost_reports WHERE id = $1', [id]);
    if (owner.rowCount === 0) {
      return next(new AppError('Lost report not found', 404));
    }
    if (owner.rows[0].owner_id !== req.user.id) {
      return next(new AppError('You can only remove your own lost reports', 403));
    }

    await query(
      `UPDATE lost_reports SET status = 'removed', updated_at = now() WHERE id = $1`,
      [id]
    );

    return sendSuccess(res, { message: 'Lost report removed' });
  } catch (error) {
    next(error);
  }
};

/**
 * Change the item owner's own lost report status (active -> recovered)
 */
const updateLostReportStatus = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return next(new AppError('Invalid report id', 400));
    }

    if (req.body.status !== 'recovered') {
      return next(new AppError('Status can only be set to recovered', 400));
    }

    const owner = await query('SELECT id, owner_id, status FROM lost_reports WHERE id = $1', [id]);
    if (owner.rowCount === 0) {
      return next(new AppError('Lost report not found', 404));
    }
    if (owner.rows[0].owner_id !== req.user.id) {
      return next(new AppError('You can only update your own lost reports', 403));
    }
    if (!['active', 'matched'].includes(owner.rows[0].status)) {
      return next(new AppError('Only an active report can be marked as recovered', 400));
    }

    const result = await query(
      `UPDATE lost_reports SET status = 'recovered', updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id]
    );

    return sendSuccess(res, { message: 'Report marked as recovered', data: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getFoundItems,
  getFoundItemById,
  getFoundItemsMine,
  createFoundItem,
  updateFoundItem,
  deleteFoundItem,
  updateFoundItemStatus,
  getLostReports,
  getLostReportsMine,
  createLostReport,
  updateLostReport,
  deleteLostReport,
  updateLostReportStatus,
  requestLocation
};
