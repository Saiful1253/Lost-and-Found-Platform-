const { query, withTransaction } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Dashboard summary counts for admin overview
 */
const getSummary = async (req, res, next) => {
  try {
    const sql = `
      SELECT
        (SELECT COUNT(*)::int FROM users) AS total_users,
        (SELECT COUNT(*)::int FROM users WHERE role = 'finder') AS total_finders,
        (SELECT COUNT(*)::int FROM users WHERE role = 'item_owner') AS total_owners,
        (SELECT COUNT(*)::int FROM users WHERE role = 'admin') AS total_admins,
        (SELECT COUNT(*)::int FROM found_items) AS total_found_items,
        (SELECT COUNT(*)::int FROM found_items WHERE status = 'active') AS active_found_items,
        (SELECT COUNT(*)::int FROM lost_reports) AS total_lost_reports,
        (SELECT COUNT(*)::int FROM lost_reports WHERE status = 'active') AS active_lost_reports,
        (SELECT COUNT(*)::int FROM claims) AS total_claims,
        (SELECT COUNT(*)::int FROM claims WHERE status = 'pending') AS pending_claims,
        (SELECT COUNT(*)::int FROM claims WHERE status = 'verified') AS verified_claims,
        (SELECT COUNT(*)::int FROM claims WHERE status = 'rejected') AS rejected_claims,
        (SELECT COUNT(*)::int FROM claims WHERE status = 'disputed') AS disputed_claims,
        (SELECT COUNT(*)::int FROM location_requests WHERE status = 'pending') AS pending_location_requests,
        (SELECT COUNT(*)::int FROM chat_permissions WHERE status = 'pending') AS pending_chat_permissions,
        (SELECT COUNT(*)::int FROM listing_reports WHERE status = 'pending') AS pending_listing_reports,
        (SELECT COUNT(*)::int FROM message_reports WHERE status = 'pending') AS pending_message_reports,
        (SELECT COUNT(*)::int FROM disputes WHERE status = 'open') AS open_disputes,
        (SELECT COUNT(*)::int FROM categories) AS total_categories
    `;
    const result = await query(sql);
    return sendSuccess(res, { data: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

/**
 * Get all pending review cases with enriched details
 */
const getPendingCases = async (req, res, next) => {
  try {
    const sql = `
      SELECT * FROM (
        SELECT
          'claim' AS case_type,
          c.id,
          c.status::text AS status,
          c.created_at,
          c.found_item_id AS item_id,
          c.claimant_id AS user_id,
          fi.title AS item_title,
          u.full_name AS user_name,
          u.email AS user_email,
          u.role::text AS user_role,
          finder.full_name AS finder_name,
          finder.email AS finder_email,
          c.statement AS detail
        FROM claims c
        JOIN found_items fi ON fi.id = c.found_item_id
        JOIN users u ON u.id = c.claimant_id
        JOIN users finder ON finder.id = fi.finder_id
        WHERE c.status IN ('pending','disputed')

        UNION ALL

        SELECT
          'location_request',
          lr.id,
          lr.status::text,
          lr.created_at,
          lr.found_item_id,
          lr.requester_id,
          fi.title,
          u.full_name,
          u.email,
          u.role::text,
          finder.full_name,
          finder.email,
          lr.reason
        FROM location_requests lr
        JOIN found_items fi ON fi.id = lr.found_item_id
        JOIN users u ON u.id = lr.requester_id
        JOIN users finder ON finder.id = fi.finder_id
        WHERE lr.status = 'pending'

        UNION ALL

        SELECT
          'chat_permission',
          cp.id,
          cp.status::text,
          cp.created_at,
          cp.found_item_id,
          cp.requested_by,
          fi.title,
          u.full_name,
          u.email,
          u.role::text,
          finder.full_name,
          finder.email,
          cp.review_note
        FROM chat_permissions cp
        JOIN found_items fi ON fi.id = cp.found_item_id
        JOIN users u ON u.id = cp.requested_by
        JOIN users finder ON finder.id = cp.finder_id
        WHERE cp.status = 'pending'

        UNION ALL

        SELECT
          'listing_report',
          r.id,
          r.status::text,
          r.created_at,
          r.target_id,
          r.reporter_id,
          COALESCE(fi.title, lrpt.title, 'N/A') AS item_title,
          u.full_name,
          u.email,
          u.role::text,
          NULL::varchar AS finder_name,
          NULL::varchar AS finder_email,
          COALESCE(r.details, r.reason) AS detail
        FROM listing_reports r
        JOIN users u ON u.id = r.reporter_id
        LEFT JOIN found_items fi ON r.target_type = 'found_item' AND fi.id = r.target_id
        LEFT JOIN lost_reports lrpt ON r.target_type = 'lost_report' AND lrpt.id = r.target_id
        WHERE r.status = 'pending'

        UNION ALL

        SELECT
          'message_report',
          mr.id,
          mr.status::text,
          mr.created_at,
          mr.message_id,
          mr.reporter_id,
          CONCAT('Message #', mr.message_id) AS item_title,
          u.full_name,
          u.email,
          u.role::text,
          NULL::varchar,
          NULL::varchar,
          COALESCE(mr.details, mr.reason)
        FROM message_reports mr
        JOIN users u ON u.id = mr.reporter_id
        WHERE mr.status = 'pending'

        UNION ALL

        SELECT
          'dispute',
          d.id,
          d.status::text,
          d.created_at,
          d.claim_id,
          d.raised_by,
          fi.title,
          u.full_name,
          u.email,
          u.role::text,
          finder.full_name,
          finder.email,
          d.reason
        FROM disputes d
        JOIN users u ON u.id = d.raised_by
        JOIN claims c ON c.id = d.claim_id
        JOIN found_items fi ON fi.id = c.found_item_id
        JOIN users finder ON finder.id = fi.finder_id
        WHERE d.status = 'open'
      ) t
      ORDER BY created_at DESC
    `;
    const result = await query(sql);
    return sendSuccess(res, { data: result.rows, meta: { total_pending: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * List users for admin (finders/owners/admins) with basic activity counts
 */
const getUsers = async (req, res, next) => {
  try {
    const { role, search, limit = 100, offset = 0 } = req.query;
    const params = [];
    let where = 'WHERE 1=1';
    if (role) { params.push(role); where += ` AND u.role = $${params.length}`; }
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR COALESCE(u.phone,'') ILIKE $${params.length})`;
    }
    params.push(parseInt(limit, 10));
    params.push(parseInt(offset, 10));
    const sql = `
      SELECT
        u.id, u.full_name, u.email, u.phone, u.role, u.is_active, u.is_verified, u.last_login_at, u.created_at,
        (SELECT COUNT(*)::int FROM found_items fi WHERE fi.finder_id = u.id) AS found_items_count,
        (SELECT COUNT(*)::int FROM lost_reports lr WHERE lr.owner_id = u.id) AS lost_reports_count,
        (SELECT COUNT(*)::int FROM claims c WHERE c.claimant_id = u.id) AS claims_count
      FROM users u
      ${where}
      ORDER BY u.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;
    const result = await query(sql, params);
    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * List found items with finder details for admin
 */
const getFoundItemsAdmin = async (req, res, next) => {
  try {
    const { status, search, limit = 100, offset = 0 } = req.query;
    const params = [];
    let where = 'WHERE 1=1';
    if (status) { params.push(status); where += ` AND fi.status = $${params.length}`; }
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (fi.title ILIKE $${params.length} OR COALESCE(fi.description,'') ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length})`;
    }
    params.push(parseInt(limit, 10));
    params.push(parseInt(offset, 10));
    const sql = `
      SELECT
        fi.id, fi.title, fi.description, fi.date_found, fi.location_text, fi.latitude, fi.longitude,
        fi.status, fi.is_location_public, fi.created_at,
        fi.finder_id, u.full_name AS finder_name, u.email AS finder_email, u.phone AS finder_phone,
        c.name AS category_name,
        (SELECT COUNT(*)::int FROM claims cl WHERE cl.found_item_id = fi.id) AS claims_count,
        (SELECT photo_url FROM item_photos ip WHERE ip.found_item_id = fi.id AND ip.is_primary = TRUE LIMIT 1) AS primary_photo_url
      FROM found_items fi
      JOIN users u ON u.id = fi.finder_id
      LEFT JOIN categories c ON c.id = fi.category_id
      ${where}
      ORDER BY fi.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;
    const result = await query(sql, params);
    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * List lost reports with owner details for admin
 */
const getLostReportsAdmin = async (req, res, next) => {
  try {
    const { status, search, limit = 100, offset = 0 } = req.query;
    const params = [];
    let where = 'WHERE 1=1';
    if (status) { params.push(status); where += ` AND lr.status = $${params.length}`; }
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (lr.title ILIKE $${params.length} OR COALESCE(lr.description,'') ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length})`;
    }
    params.push(parseInt(limit, 10));
    params.push(parseInt(offset, 10));
    const sql = `
      SELECT
        lr.id, lr.title, lr.description, lr.date_lost, lr.location_text, lr.latitude, lr.longitude,
        lr.status, lr.created_at,
        lr.owner_id, u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,
        c.name AS category_name,
        (SELECT photo_url FROM item_photos ip WHERE ip.lost_report_id = lr.id AND ip.is_primary = TRUE LIMIT 1) AS primary_photo_url
      FROM lost_reports lr
      JOIN users u ON u.id = lr.owner_id
      LEFT JOIN categories c ON c.id = lr.category_id
      ${where}
      ORDER BY lr.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;
    const result = await query(sql, params);
    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * List claims with item/finder/claimant details for admin
 */
const getClaimsAdmin = async (req, res, next) => {
  try {
    const { status, limit = 100, offset = 0 } = req.query;
    const params = [];
    let where = 'WHERE 1=1';
    if (status) { params.push(status); where += ` AND c.status = $${params.length}`; }
    params.push(parseInt(limit, 10));
    params.push(parseInt(offset, 10));
    const sql = `
      SELECT
        c.id, c.status, c.statement, c.review_note, c.created_at, c.reviewed_at,
        c.found_item_id, fi.title AS item_title, fi.status AS item_status,
        c.claimant_id, claimant.full_name AS claimant_name, claimant.email AS claimant_email, claimant.phone AS claimant_phone,
        fi.finder_id, finder.full_name AS finder_name, finder.email AS finder_email,
        reviewer.full_name AS reviewed_by_name,
        (SELECT COUNT(*)::int FROM claim_proofs cp WHERE cp.claim_id = c.id) AS proof_count
      FROM claims c
      JOIN found_items fi ON fi.id = c.found_item_id
      JOIN users claimant ON claimant.id = c.claimant_id
      JOIN users finder ON finder.id = fi.finder_id
      LEFT JOIN users reviewer ON reviewer.id = c.reviewed_by
      ${where}
      ORDER BY c.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;
    const result = await query(sql, params);
    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * Map points: every found item / lost report that has saved coordinates.
 * Admin-only, so exact locations are always returned.
 */
const getMapPoints = async (req, res, next) => {
  try {
    const [found, lost] = await Promise.all([
      query(`
        SELECT
          fi.id, 'found' AS type, fi.title, fi.status::text AS status,
          fi.date_found AS item_date, fi.location_text,
          fi.latitude::float8 AS latitude, fi.longitude::float8 AS longitude,
          fi.is_location_public, u.full_name AS reporter_name, u.email AS reporter_email,
          c.name AS category_name
        FROM found_items fi
        JOIN users u ON u.id = fi.finder_id
        LEFT JOIN categories c ON c.id = fi.category_id
        WHERE fi.latitude IS NOT NULL AND fi.longitude IS NOT NULL
        ORDER BY fi.created_at DESC
      `),
      query(`
        SELECT
          lr.id, 'lost' AS type, lr.title, lr.status::text AS status,
          lr.date_lost AS item_date, lr.location_text,
          lr.latitude::float8 AS latitude, lr.longitude::float8 AS longitude,
          NULL::boolean AS is_location_public, u.full_name AS reporter_name,
          u.email AS reporter_email, c.name AS category_name
        FROM lost_reports lr
        JOIN users u ON u.id = lr.owner_id
        LEFT JOIN categories c ON c.id = lr.category_id
        WHERE lr.latitude IS NOT NULL AND lr.longitude IS NOT NULL
        ORDER BY lr.created_at DESC
      `)
    ]);

    return sendSuccess(res, {
      data: { found: found.rows, lost: lost.rows },
      meta: { found: found.rowCount, lost: lost.rowCount }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Approve or reject a chat permission request
 */
const reviewChatPermission = async (req, res, next) => {
  try {
    const permissionId = req.params.id;
    const adminId = req.user.id;
    const { status, review_note } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return next(new AppError('Status must be approved or rejected', 400));
    }

    const updated = await withTransaction(async (client) => {
      const permRes = await client.query(
        `UPDATE chat_permissions
         SET status = $1, reviewed_by = $2, reviewed_at = now(), review_note = COALESCE($3, review_note), updated_at = now()
         WHERE id = $4
         RETURNING *`,
        [status, adminId, review_note || null, permissionId]
      );

      if (permRes.rowCount === 0) {
        throw new AppError('Chat permission request not found', 404);
      }

      const perm = permRes.rows[0];

      if (status === 'approved') {
        await client.query(
          `INSERT INTO conversations (permission_id, finder_id, owner_id, found_item_id)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (permission_id) DO NOTHING`,
          [perm.id, perm.finder_id, perm.owner_id, perm.found_item_id]
        );
      }

      await client.query(
        `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'chat_permission', $3, $4)`,
        [adminId, `chat_permission_${status}`, perm.id, JSON.stringify({ review_note: review_note || null })]
      );

      return perm;
    });

    return sendSuccess(res, {
      message: `Chat permission ${status}`,
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Approve or reject a location reveal request
 */
const reviewLocationRequest = async (req, res, next) => {
  try {
    const requestId = req.params.id;
    const adminId = req.user.id;
    const { status, review_note } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return next(new AppError('Status must be approved or rejected', 400));
    }

    const result = await query(
      `UPDATE location_requests
       SET status = $1, reviewed_by = $2, reviewed_at = now(), review_note = COALESCE($3, review_note), updated_at = now()
       WHERE id = $4
       RETURNING *`,
      [status, adminId, review_note || null, requestId]
    );

    if (result.rowCount === 0) {
      return next(new AppError('Location request not found', 404));
    }

    await query(
      `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, 'location_request', $3, $4)`,
      [adminId, `location_request_${status}`, requestId, JSON.stringify({ review_note: review_note || null })]
    );

    return sendSuccess(res, {
      message: `Location request ${status}`,
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get audit logs
 */
const getAuditLogs = async (req, res, next) => {
  try {
    const { limit = 100, offset = 0 } = req.query;
    const result = await query(
      `SELECT a.*, u.full_name AS admin_name, u.email AS admin_email
       FROM audit_logs a
       LEFT JOIN users u ON a.admin_id = u.id
       ORDER BY a.created_at DESC
       LIMIT $1 OFFSET $2`,
      [parseInt(limit, 10), parseInt(offset, 10)]
    );

    return sendSuccess(res, { data: result.rows });
  } catch (error) {
    next(error);
  }
};

/**
 * Factory reset: delete platform data but keep current admin account.
 */
const factoryReset = async (req, res, next) => {
  try {
    const adminId = req.user.id;
    const { confirm } = req.body || {};
    if (confirm !== 'FACTORY_RESET') {
      return next(new AppError('Confirmation text must be FACTORY_RESET', 400));
    }

    await withTransaction(async (client) => {
      // Delete dependent data first; keep current admin account/profile/password.
      await client.query(`DELETE FROM chatbot_messages`);
      await client.query(`DELETE FROM chatbot_sessions`);
      await client.query(`DELETE FROM notifications`);
      await client.query(`DELETE FROM message_reports`);
      await client.query(`DELETE FROM messages`);
      await client.query(`DELETE FROM conversations`);
      await client.query(`DELETE FROM chat_permissions`);
      await client.query(`DELETE FROM listing_reports`);
      await client.query(`DELETE FROM disputes`);
      await client.query(`DELETE FROM claim_proofs`);
      await client.query(`DELETE FROM claims`);
      await client.query(`DELETE FROM location_requests`);
      await client.query(`DELETE FROM item_photos`);
      await client.query(`DELETE FROM lost_reports`);
      await client.query(`DELETE FROM found_items`);
      await client.query(`DELETE FROM audit_logs`);
      await client.query(`DELETE FROM categories`);
      await client.query(`DELETE FROM users WHERE id <> $1`, [adminId]);
      // keep platform_settings/chatbot_settings as settings/config
    });

    return sendSuccess(res, { message: 'Factory reset completed. Platform data was deleted (current admin kept).' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getSummary,
  getPendingCases,
  getUsers,
  getFoundItemsAdmin,
  getLostReportsAdmin,
  getClaimsAdmin,
  getMapPoints,
  reviewChatPermission,
  reviewLocationRequest,
  getAuditLogs,
  factoryReset
};
