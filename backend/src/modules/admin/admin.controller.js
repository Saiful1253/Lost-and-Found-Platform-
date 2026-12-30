const fs = require('fs');
const path = require('path');
const { query, withTransaction } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const proofUpload = require('../../middlewares/proof-upload.middleware');
const { requestBkashVerificationPayment } = require('../payments/bkash.service');
const { getLiveLocations: readLiveLocations, clearLiveLocations, publishDataChanged } = require('../../realtime/eventHub');
const { clearAuthCache, invalidateUser } = require('../../middlewares/auth.middleware');
const { invalidateCategories } = require('../categories/categories.controller');
const cache = require('../../utils/cache');
const {
  MAX_VISIBILITY_DAYS,
  ensureFoundVisibilitySetup,
  getFoundVisibilityDays,
  archiveExpiredFoundItems,
  setFoundVisibilityDays,
  setFoundItemVisibilityDays
} = require('../../utils/foundVisibility');

const listingStatuses = new Set(['draft', 'active', 'matched', 'returned', 'recovered', 'archived', 'removed']);
const dateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/;

function parseNonNegativeInteger(value, name) {
  if (!/^\d+$/.test(String(value))) throw new AppError(`${name} must be a non-negative integer`, 400);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new AppError(`${name} is outside the supported range`, 400);
  return parsed;
}

function parsePositiveInteger(value, name) {
  const parsed = parseNonNegativeInteger(value, name);
  if (parsed < 1) throw new AppError(`${name} must be a positive integer`, 400);
  return parsed;
}

function parseAdminListingFilters(queryParams) {
  const { status, search, category_id, date_from, date_to } = queryParams;
  const limitValue = queryParams.limit === undefined ? 25 : parsePositiveInteger(queryParams.limit, 'limit');
  const offsetValue = queryParams.offset === undefined ? 0 : parseNonNegativeInteger(queryParams.offset, 'offset');
  const categoryId = category_id === undefined || category_id === '' ? null : parsePositiveInteger(category_id, 'category_id');

  if (limitValue > 100) {
    throw new AppError('limit must be an integer between 1 and 100', 400);
  }
  if (status && !listingStatuses.has(status)) {
    throw new AppError('Invalid listing status', 400);
  }
  if (search !== undefined && typeof search !== 'string') {
    throw new AppError('search must be a string', 400);
  }
  if (typeof search === 'string' && search.length > 200) {
    throw new AppError('search must be 200 characters or fewer', 400);
  }
  for (const [name, value] of [['date_from', date_from], ['date_to', date_to]]) {
    if (value) {
      const parsed = new Date(`${value}T00:00:00Z`);
      if (!dateOnlyPattern.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        throw new AppError(`${name} must be a valid date (YYYY-MM-DD)`, 400);
      }
    }
  }
  if (date_from && date_to && date_from > date_to) {
    throw new AppError('date_from cannot be after date_to', 400);
  }

  return {
    status: status || null,
    search: search ? search.trim() : '',
    categoryId,
    dateFrom: date_from || null,
    dateTo: date_to || null,
    limit: limitValue,
    offset: offsetValue
  };
}

function addAdminListingFilters(filters, alias, dateColumn, searchColumns) {
  const params = [];
  const clauses = ['1=1'];
  const bind = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  if (filters.status) clauses.push(`${alias}.status = ${bind(filters.status)}`);
  if (filters.categoryId) clauses.push(`${alias}.category_id = ${bind(filters.categoryId)}`);
  if (filters.dateFrom) clauses.push(`${alias}.${dateColumn} >= ${bind(filters.dateFrom)}`);
  if (filters.dateTo) clauses.push(`${alias}.${dateColumn} <= ${bind(filters.dateTo)}`);
  if (filters.search) {
    const searchParam = bind(`%${filters.search}%`);
    clauses.push(`(${searchColumns.map((column) => `${column} ILIKE ${searchParam}`).join(' OR ')})`);
  }

  return { params, where: clauses.join(' AND '), bind };
}

/**
 * Dashboard summary counts for admin overview
 */
const getSummary = async (req, res, next) => {
  try {
    const analyticsPeriods = {
      day: {
        start: "date_trunc('day', now())",
        end: "date_trunc('hour', now())",
        step: "INTERVAL '1 hour'",
        bucket: "date_trunc('hour', created_at)",
        labelFormat: 'FMHH12 AM'
      },
      week: {
        start: "date_trunc('day', now()) - INTERVAL '6 days'",
        end: "date_trunc('day', now())",
        step: "INTERVAL '1 day'",
        bucket: "date_trunc('day', created_at)",
        labelFormat: 'Dy'
      },
      month: {
        start: "date_trunc('day', now()) - INTERVAL '29 days'",
        end: "date_trunc('day', now())",
        step: "INTERVAL '1 day'",
        bucket: "date_trunc('day', created_at)",
        labelFormat: 'FMDD Mon'
      },
      year: {
        start: "date_trunc('month', now()) - INTERVAL '11 months'",
        end: "date_trunc('month', now())",
        step: "INTERVAL '1 month'",
        bucket: "date_trunc('month', created_at)",
        labelFormat: 'Mon YY'
      }
    };
    const requestedPeriod = req.query.period;
    const periodKey = Object.prototype.hasOwnProperty.call(analyticsPeriods, requestedPeriod)
      ? requestedPeriod
      : 'week';
    const period = analyticsPeriods[periodKey];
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
        (SELECT COUNT(*)::int FROM location_requests) AS total_location_requests,
        (SELECT COUNT(*)::int FROM location_requests WHERE status = 'pending') AS pending_location_requests,
        (SELECT COUNT(*)::int FROM location_requests WHERE status IN ('pending', 'approved', 'rejected')) AS location_requests_in_queue,
        (SELECT COUNT(*)::int FROM chat_permissions) AS total_chat_permissions,
        (SELECT COUNT(*)::int FROM chat_permissions WHERE status = 'pending') AS pending_chat_permissions,
        (SELECT COUNT(*)::int FROM listing_reports) AS total_listing_reports,
        (SELECT COUNT(*)::int FROM listing_reports WHERE status = 'pending') AS pending_listing_reports,
        (SELECT COUNT(*)::int FROM message_reports) AS total_message_reports,
        (SELECT COUNT(*)::int FROM message_reports WHERE status = 'pending') AS pending_message_reports,
        (SELECT COUNT(*)::int FROM disputes) AS total_disputes,
        (SELECT COUNT(*)::int FROM disputes WHERE status = 'open') AS open_disputes,
        (SELECT COUNT(*)::int FROM categories) AS total_categories,
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'label', to_char(buckets.bucket_start, '${period.labelFormat}'),
              'lost_reports', COALESCE(lost.lost_count, 0),
              'found_items', COALESCE(found.found_count, 0)
            )
            ORDER BY buckets.bucket_start
          )
          FROM generate_series(
            ${period.start},
            ${period.end},
            ${period.step}
          ) AS buckets(bucket_start)
          LEFT JOIN (
            SELECT ${period.bucket} AS bucket_start, COUNT(*)::int AS lost_count
            FROM lost_reports
            WHERE created_at >= ${period.start} AND created_at <= now()
            GROUP BY 1
          ) lost ON lost.bucket_start = buckets.bucket_start
          LEFT JOIN (
            SELECT ${period.bucket} AS bucket_start, COUNT(*)::int AS found_count
            FROM found_items
            WHERE created_at >= ${period.start} AND created_at <= now()
            GROUP BY 1
          ) found ON found.bucket_start = buckets.bucket_start
        ), '[]'::json) AS analytics_activity
    `;
    const result = await cache.wrap(`admin:summary:${periodKey}`, 10000, () => query(sql));
    return sendSuccess(res, { data: { ...result.rows[0], analytics_period: periodKey } });
  } catch (error) {
    next(error);
  }
};

/**
 * Get all pending review cases with enriched details
 */
const getPendingCases = async (req, res, next) => {
  try {
    await ensureFoundVisibilitySetup();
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
          c.statement AS statement,
          COALESCE(
            NULLIF(BTRIM(c.access_request_reason), ''),
            NULLIF(BTRIM(lr.reason), '')
          ) AS access_request_reason,
          CONCAT_WS(E'\n\n',
            'Ownership statement: ' || c.statement,
            CASE WHEN COALESCE(NULLIF(BTRIM(c.access_request_reason), ''), NULLIF(BTRIM(lr.reason), '')) IS NOT NULL
              THEN 'Access request reason: ' || COALESCE(NULLIF(BTRIM(c.access_request_reason), ''), NULLIF(BTRIM(lr.reason), '')) END
          ) AS detail,
          (SELECT COUNT(*)::int FROM claim_proofs cp WHERE cp.claim_id = c.id) AS proof_count,
          c.status = 'pending'
            AND EXISTS (SELECT 1 FROM claim_proofs cp WHERE cp.claim_id = c.id) AS verification_bundle,
          c.payment_status
        FROM claims c
        JOIN found_items fi ON fi.id = c.found_item_id
        JOIN users u ON u.id = c.claimant_id
        JOIN users finder ON finder.id = fi.finder_id
        LEFT JOIN location_requests lr
          ON lr.found_item_id = c.found_item_id
          AND lr.requester_id = c.claimant_id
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
          NULL::text AS statement,
          NULL::text AS access_request_reason,
          lr.reason,
          0::int AS proof_count,
          FALSE AS verification_bundle,
          NULL::varchar AS payment_status
        FROM location_requests lr
        JOIN found_items fi ON fi.id = lr.found_item_id
        JOIN users u ON u.id = lr.requester_id
        JOIN users finder ON finder.id = fi.finder_id
        WHERE lr.status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM claims c
            WHERE c.found_item_id = lr.found_item_id
              AND c.claimant_id = lr.requester_id
              AND c.status = 'pending'
              AND EXISTS (SELECT 1 FROM claim_proofs cp WHERE cp.claim_id = c.id)
          )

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
          NULL::text,
          NULL::text,
          cp.review_note,
          0::int AS proof_count,
          FALSE AS verification_bundle,
          NULL::varchar AS payment_status
        FROM chat_permissions cp
        JOIN found_items fi ON fi.id = cp.found_item_id
        JOIN users u ON u.id = cp.requested_by
        JOIN users finder ON finder.id = cp.finder_id
        WHERE cp.status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM claims c
            WHERE c.found_item_id = cp.found_item_id
              AND c.claimant_id = cp.owner_id
              AND c.status = 'pending'
              AND EXISTS (SELECT 1 FROM claim_proofs proof WHERE proof.claim_id = c.id)
          )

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
          NULL::text,
          NULL::text,
          COALESCE(r.details, r.reason) AS detail,
          0::int AS proof_count,
          FALSE AS verification_bundle,
          NULL::varchar AS payment_status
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
          NULL::text,
          NULL::text,
          COALESCE(mr.details, mr.reason),
          0::int,
          FALSE,
          NULL::varchar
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
          NULL::text,
          NULL::text,
          d.reason,
          0::int,
          FALSE,
          NULL::varchar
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
    const totalPending = result.rows.filter((row) =>
      ['pending', 'disputed', 'open'].includes(row.status)
    ).length;
    return sendSuccess(res, {
      data: result.rows,
      meta: { total_pending: totalPending, total_cases: result.rowCount }
    });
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
 * Ban or unban a user account (toggles users.is_active)
 */
const updateUserStatus = async (req, res, next) => {
  try {
    const userId = parsePositiveInteger(req.params.id, 'user id');
    const { is_active } = req.body || {};
    if (typeof is_active !== 'boolean') {
      throw new AppError('is_active must be a boolean', 400);
    }
    if (userId === Number(req.user.id) && !is_active) {
      throw new AppError('You cannot ban your own admin account', 400);
    }

    const existingRes = await query(
      'SELECT id, full_name, email, role, is_active FROM users WHERE id = $1',
      [userId]
    );
    if (existingRes.rowCount === 0) {
      throw new AppError('User not found', 404);
    }
    const existing = existingRes.rows[0];
    if (existing.role === 'admin' && !is_active) {
      throw new AppError('Admin accounts cannot be banned', 400);
    }

    const updatedRes = await query(
      `UPDATE users
       SET is_active = $1, updated_at = now()
       WHERE id = $2
       RETURNING id, full_name, email, phone, role, is_active, is_verified, last_login_at, created_at`,
      [is_active, userId]
    );

    await query(
      `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, 'user', $3, $4)`,
      [
        req.user.id,
        is_active ? 'unban_user' : 'ban_user',
        userId,
        JSON.stringify({ email: existing.email, role: existing.role, is_active })
      ]
    );

    invalidateUser(userId);
    cache.clear('admin:');

    return sendSuccess(res, {
      message: is_active ? 'User unbanned successfully' : 'User banned successfully',
      data: updatedRes.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List found items with finder details for admin
 */
const getFoundItemsAdmin = async (req, res, next) => {
  try {
    await archiveExpiredFoundItems();
    const filters = parseAdminListingFilters(req.query);
    const listingFilters = addAdminListingFilters(
      filters,
      'fi',
      'date_found',
      ['fi.title', "COALESCE(fi.description, '')", "COALESCE(fi.private_verification_note, '')", 'u.full_name', 'u.email', "COALESCE(u.phone, '')", "COALESCE(fi.location_text, '')"]
    );
    const { params, bind } = listingFilters;
    let where = listingFilters.where;
    let claimsMin = null;
    let claimsMax = null;
    if (req.query.claims_min !== undefined && req.query.claims_min !== '') {
      claimsMin = Number(req.query.claims_min);
      if (!Number.isInteger(claimsMin) || claimsMin < 0) throw new AppError('claims_min must be a non-negative integer', 400);
    }
    if (req.query.claims_max !== undefined && req.query.claims_max !== '') {
      claimsMax = Number(req.query.claims_max);
      if (!Number.isInteger(claimsMax) || claimsMax < 0) throw new AppError('claims_max must be a non-negative integer', 400);
    }
    if (claimsMin !== null && claimsMax !== null && claimsMin > claimsMax) {
      throw new AppError('claims_min cannot be greater than claims_max', 400);
    }
    const claimsCount = '(SELECT COUNT(*)::int FROM claims cl WHERE cl.found_item_id = fi.id)';
    if (claimsMin !== null) where += ` AND ${claimsCount} >= ${bind(claimsMin)}`;
    if (claimsMax !== null) where += ` AND ${claimsCount} <= ${bind(claimsMax)}`;
    const listParams = [...params];
    listParams.push(filters.limit, filters.offset);
    const countSql = `
      SELECT COUNT(*)::int AS total
      FROM found_items fi
      JOIN users u ON u.id = fi.finder_id
      WHERE ${where}
    `;
    const sql = `
      SELECT
        fi.id, fi.title, fi.description, fi.private_verification_note,
        (fi.private_verification_doc_url IS NOT NULL) AS has_private_verification_doc,
        fi.date_found, fi.location_text, fi.latitude, fi.longitude,
        fi.status, fi.is_location_public, fi.visibility_days, fi.expires_at, fi.created_at,
        fi.finder_id, u.full_name AS finder_name, u.email AS finder_email, u.phone AS finder_phone,
        c.name AS category_name,
        ${claimsCount} AS claims_count,
        (SELECT photo_url FROM item_photos ip WHERE ip.found_item_id = fi.id AND ip.is_primary = TRUE LIMIT 1) AS primary_photo_url
      FROM found_items fi
      JOIN users u ON u.id = fi.finder_id
      LEFT JOIN categories c ON c.id = fi.category_id
      WHERE ${where}
      ORDER BY fi.created_at DESC
      LIMIT $${listParams.length - 1} OFFSET $${listParams.length}
    `;
    const [result, countResult] = await Promise.all([query(sql, listParams), query(countSql, params)]);
    return sendSuccess(res, {
      data: result.rows,
      meta: { count: result.rowCount, total: countResult.rows[0].total, limit: filters.limit, offset: filters.offset }
    });
  } catch (error) {
    next(error);
  }
};

const getCategoriesAdmin = async (req, res, next) => {
  try {
    const result = await query(
      'SELECT id, name, slug, description, icon_url, is_active, created_at FROM categories ORDER BY id ASC'
    );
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
    const filters = parseAdminListingFilters(req.query);
    const { params, where } = addAdminListingFilters(
      filters,
      'lr',
      'date_lost',
      ['lr.title', "COALESCE(lr.description, '')", 'u.full_name', 'u.email', "COALESCE(u.phone, '')", "COALESCE(lr.location_text, '')"]
    );
    const listParams = [...params, filters.limit, filters.offset];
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
      WHERE ${where}
      ORDER BY lr.created_at DESC
      LIMIT $${listParams.length - 1} OFFSET $${listParams.length}
    `;
    const countSql = `
      SELECT COUNT(*)::int AS total
      FROM lost_reports lr
      JOIN users u ON u.id = lr.owner_id
      WHERE ${where}
    `;
    const [result, countResult] = await Promise.all([query(sql, listParams), query(countSql, params)]);
    return sendSuccess(res, {
      data: result.rows,
      meta: { count: result.rowCount, total: countResult.rows[0].total, limit: filters.limit, offset: filters.offset }
    });
  } catch (error) {
    next(error);
  }
};

const getFoundItemAdminDetails = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, 'found item id');
    const result = await query(
      `SELECT fi.id, fi.title, fi.description, fi.private_verification_note,
              (fi.private_verification_doc_url IS NOT NULL) AS has_private_verification_doc,
              fi.private_verification_doc_type,
              fi.date_found, fi.location_text, fi.latitude, fi.longitude,
              fi.status, fi.is_location_public, fi.created_at, fi.updated_at,
              fi.finder_id, u.full_name AS finder_name, u.email AS finder_email, u.phone AS finder_phone,
              c.name AS category_name,
              (SELECT COUNT(*)::int FROM claims cl WHERE cl.found_item_id = fi.id) AS claims_count,
              COALESCE((SELECT json_agg(json_build_object(
                'id', ip.id, 'photo_url', ip.photo_url, 'caption', ip.caption, 'is_primary', ip.is_primary
              ) ORDER BY ip.is_primary DESC, ip.id) FROM item_photos ip WHERE ip.found_item_id = fi.id), '[]'::json) AS photos
       FROM found_items fi
       JOIN users u ON u.id = fi.finder_id
       LEFT JOIN categories c ON c.id = fi.category_id
       WHERE fi.id = $1`,
      [id]
    );
    if (result.rowCount === 0) return next(new AppError('Found item not found', 404));
    return sendSuccess(res, { data: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

const getLostReportAdminDetails = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, 'lost report id');
    const result = await query(
      `SELECT lr.id, lr.title, lr.description, lr.date_lost, lr.location_text, lr.latitude, lr.longitude,
              lr.status, lr.created_at, lr.updated_at,
              lr.owner_id, u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,
              c.name AS category_name,
              COALESCE((SELECT json_agg(json_build_object(
                'id', ip.id, 'photo_url', ip.photo_url, 'caption', ip.caption, 'is_primary', ip.is_primary
              ) ORDER BY ip.is_primary DESC, ip.id) FROM item_photos ip WHERE ip.lost_report_id = lr.id), '[]'::json) AS photos
       FROM lost_reports lr
       JOIN users u ON u.id = lr.owner_id
       LEFT JOIN categories c ON c.id = lr.category_id
       WHERE lr.id = $1`,
      [id]
    );
    if (result.rowCount === 0) return next(new AppError('Lost report not found', 404));
    return sendSuccess(res, { data: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

const updateAdminListingStatus = (table, entityName) => async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, `${entityName} id`);
    const { status } = req.body || {};
    const allowedStatuses = table === 'found_items'
      ? ['removed', 'active', 'matched']
      : ['removed', 'active'];
    if (!allowedStatuses.includes(status)) {
      return next(new AppError(`Status must be one of: ${allowedStatuses.join(', ')}`, 400));
    }
    const updated = await withTransaction(async (client) => {
      const current = await client.query(`SELECT status FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
      if (current.rowCount === 0) throw new AppError(`${entityName} not found`, 404);
      const currentStatus = current.rows[0].status;
      const reactivatableStatuses = table === 'found_items'
        ? ['removed', 'archived', 'active', 'matched']
        : ['removed', 'archived', 'active'];
      if (status === 'active' && !reactivatableStatuses.includes(currentStatus)) {
        throw new AppError('Only a deactivated listing can be reactivated', 409);
      }
      if (status === 'matched' && !['active', 'matched'].includes(currentStatus)) {
        throw new AppError('Only an active found item can be marked as claimed', 409);
      }
      if (status === 'removed' && ['recovered', 'returned'].includes(currentStatus)) {
        throw new AppError('A recovered or resolved listing cannot be deactivated', 409);
      }
      let result;
      if (table === 'found_items' && status === 'active') {
        result = await client.query(
          `UPDATE found_items
           SET status = $1,
               expires_at = CASE WHEN COALESCE(visibility_days, 0) > 0 THEN now() + make_interval(days => visibility_days) ELSE NULL END,
               updated_at = now()
           WHERE id = $2
           RETURNING id, status, visibility_days, expires_at, updated_at`,
          [status, id]
        );
      } else {
        result = await client.query(
          `UPDATE ${table} SET status = $1, updated_at = now() WHERE id = $2 RETURNING id, status, updated_at`,
          [status, id]
        );
      }
      return result.rows[0];
    });
    return sendSuccess(res, { message: `${entityName} status updated`, data: updated });
  } catch (error) {
    next(error);
  }
};

const updateFoundItemAdminStatus = updateAdminListingStatus('found_items', 'Found item');
const updateLostReportAdminStatus = updateAdminListingStatus('lost_reports', 'Lost report');

const deleteAdminListing = (table, entityName) => async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, `${entityName} id`);
    const entityType = table === 'found_items' ? 'found_item' : 'lost_report';
    const updated = await withTransaction(async (client) => {
      const current = await client.query(`SELECT status FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
      if (current.rowCount === 0) throw new AppError(`${entityName} not found`, 404);
      const result = await client.query(
        `UPDATE ${table} SET status = 'archived', updated_at = now()
         WHERE id = $1 RETURNING id, status, updated_at`,
        [id]
      );
      await client.query(
        `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, $3, $4, $5)`,
        [req.user.id, `${entityType}_archived`, entityType, id,
          JSON.stringify({ previous_status: current.rows[0].status })]
      );
      return result.rows[0];
    });
    return sendSuccess(res, {
      message: `${entityName} archived. Records and overview history were kept.`,
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

const deleteFoundItemAdmin = deleteAdminListing('found_items', 'Found item');
const deleteLostReportAdmin = deleteAdminListing('lost_reports', 'Lost report');

/**
 * List claims with item/finder/claimant details for admin
 */
const getClaimsAdmin = async (req, res, next) => {
  try {
    await ensureFoundVisibilitySetup();
    const { status, limit = 100, offset = 0, found_item_id } = req.query;
    const params = [];
    let where = 'WHERE 1=1';
    if (status) { params.push(status); where += ` AND c.status = $${params.length}`; }
    if (found_item_id !== undefined && found_item_id !== '') {
      const foundItemId = parsePositiveInteger(found_item_id, 'found_item_id');
      params.push(foundItemId);
      where += ` AND c.found_item_id = $${params.length}`;
    }
    params.push(parseInt(limit, 10));
    params.push(parseInt(offset, 10));
    const sql = `
      SELECT
        c.id, c.status, c.statement, c.review_note, c.created_at, c.reviewed_at,
        c.payment_status, c.payment_amount, c.payment_reference, c.payment_url, c.payment_requested_at, c.paid_at,
        COALESCE(
          NULLIF(BTRIM(c.access_request_reason), ''),
          (SELECT NULLIF(BTRIM(lr.reason), '') FROM location_requests lr
            WHERE lr.found_item_id = c.found_item_id AND lr.requester_id = c.claimant_id
            ORDER BY lr.created_at DESC LIMIT 1)
        ) AS access_request_reason,
        c.found_item_id, fi.title AS item_title, fi.status AS item_status,
        fi.private_verification_note AS item_verification_note,
        (fi.private_verification_doc_url IS NOT NULL) AS item_has_verification_doc,
        c.claimant_id, claimant.full_name AS claimant_name, claimant.email AS claimant_email, claimant.phone AS claimant_phone,
        fi.finder_id, finder.full_name AS finder_name, finder.email AS finder_email,
        reviewer.full_name AS reviewed_by_name,
        COALESCE(cp_agg.proof_count, 0) AS proof_count,
        c.status = 'pending'
          AND COALESCE(cp_agg.proof_count, 0) > 0 AS verification_bundle
      FROM claims c
      JOIN found_items fi ON fi.id = c.found_item_id
      JOIN users claimant ON claimant.id = c.claimant_id
      JOIN users finder ON finder.id = fi.finder_id
      LEFT JOIN users reviewer ON reviewer.id = c.reviewed_by
      LEFT JOIN (
        SELECT claim_id, COUNT(*)::int AS proof_count
        FROM claim_proofs
        GROUP BY claim_id
      ) cp_agg ON cp_agg.claim_id = c.id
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

const getLiveLocations = (req, res) => {
  const locations = readLiveLocations();
  return sendSuccess(res, { data: locations, meta: { count: locations.length } });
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
    const requestId = parsePositiveInteger(req.params.id, 'location request id');
    const adminId = req.user.id;
    const { status, review_note } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return next(new AppError('Status must be approved or rejected', 400));
    }

    const updated = await withTransaction(async (client) => {
      const current = await client.query(
        'SELECT id, found_item_id FROM location_requests WHERE id = $1 FOR UPDATE',
        [requestId]
      );
      if (current.rowCount === 0) throw new AppError('Location request not found', 404);

      const result = await client.query(
        `UPDATE location_requests
         SET status = $1, reviewed_by = $2, reviewed_at = now(),
             review_note = COALESCE($3, review_note), updated_at = now()
         WHERE id = $4
         RETURNING *`,
        [status, adminId, review_note || null, requestId]
      );

      await client.query(
        'SELECT id FROM found_items WHERE id = $1 FOR UPDATE',
        [current.rows[0].found_item_id]
      );
      await client.query(
        `UPDATE found_items
         SET is_location_public = EXISTS (
           SELECT 1 FROM location_requests
           WHERE found_item_id = $1 AND status = 'approved'
         ), updated_at = now()
         WHERE id = $1`,
        [current.rows[0].found_item_id]
      );

      await client.query(
        `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'location_request', $3, $4)`,
        [adminId, `location_request_${status}`, requestId, JSON.stringify({ review_note: review_note || null })]
      );
      return result.rows[0];
    });

    return sendSuccess(res, {
      message: `Location request ${status}`,
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

const reviewOwnershipVerification = async (req, res, next) => {
  try {
    const claimId = parsePositiveInteger(req.params.claimId, 'claim id');
    const adminId = req.user.id;
    const { status, review_note, payment_amount } = req.body;
    if (!['approved', 'rejected', 'payment_requested'].includes(status)) {
      return next(new AppError('Status must be approved, rejected, or payment_requested', 400));
    }

    const result = await withTransaction(async (client) => {
      const claimResult = await client.query(
        `SELECT c.id, c.claimant_id, c.found_item_id, c.status, c.payment_status, fi.finder_id, fi.title AS item_title
         FROM claims c
         JOIN found_items fi ON fi.id = c.found_item_id
         WHERE c.id = $1
         FOR UPDATE OF c, fi`,
        [claimId]
      );
      if (claimResult.rowCount === 0) throw new AppError('Ownership request not found', 404);
      const claim = claimResult.rows[0];
      if (claim.status !== 'pending') {
        throw new AppError('This ownership request is no longer pending', 409);
      }

      const proofCount = await client.query(
        'SELECT COUNT(*)::int AS count FROM claim_proofs WHERE claim_id = $1',
        [claimId]
      );
      if (proofCount.rows[0].count < 1) {
        throw new AppError('Ownership proof is required before Admin review', 409);
      }

      if (status === 'payment_requested') {
        return requestBkashVerificationPayment(client, {
          claim,
          adminId,
          reviewNote: review_note
        });
      }

      const claimStatus = status === 'approved' ? 'verified' : 'rejected';
      await client.query(
        `UPDATE claims
         SET status = $1, reviewed_by = $2, reviewed_at = now(),
             review_note = COALESCE($3, review_note), updated_at = now()
         WHERE id = $4`,
        [claimStatus, adminId, review_note || null, claimId]
      );

      const chatPermissions = await client.query(
        `UPDATE chat_permissions
         SET status = $1, reviewed_by = $2, reviewed_at = now(),
             review_note = COALESCE($3, review_note), updated_at = now()
         WHERE found_item_id = $4 AND owner_id = $5 AND status = 'pending'
         RETURNING id, finder_id, owner_id, found_item_id`,
        [status, adminId, review_note || null, claim.found_item_id, claim.claimant_id]
      );

      if (status === 'approved') {
        for (const permission of chatPermissions.rows) {
          await client.query(
            `INSERT INTO conversations (permission_id, finder_id, owner_id, found_item_id)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (permission_id) DO NOTHING`,
            [permission.id, permission.finder_id, permission.owner_id, permission.found_item_id]
          );
        }
      }

      await client.query(
        `UPDATE location_requests
         SET status = $1, reviewed_by = $2, reviewed_at = now(),
             review_note = COALESCE($3, review_note), updated_at = now()
         WHERE found_item_id = $4 AND requester_id = $5 AND status = 'pending'`,
        [status, adminId, review_note || null, claim.found_item_id, claim.claimant_id]
      );
      await client.query(
        `UPDATE found_items
         SET is_location_public = EXISTS (
           SELECT 1 FROM location_requests
           WHERE found_item_id = $1 AND status = 'approved'
         ), updated_at = now()
         WHERE id = $1`,
        [claim.found_item_id]
      );
      await client.query(
        `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'ownership_verification', $3, $4)`,
        [adminId, `ownership_verification_${status}`, claimId, JSON.stringify({ review_note: review_note || null })]
      );

      return { claim_id: claimId, status: claimStatus };
    });

    return sendSuccess(res, {
      message: `Ownership, chat, and location requests ${status}`,
      data: result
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

    const adminAvatarRes = await query('SELECT avatar_url FROM users WHERE id = $1', [adminId]);
    const keepFile = adminAvatarRes.rows[0] && adminAvatarRes.rows[0].avatar_url
      ? path.basename(adminAvatarRes.rows[0].avatar_url)
      : null;

    const cleanDir = async (dir, preserve) => {
      try {
        const entries = await fs.promises.readdir(dir);
        await Promise.all(entries.map((name) => {
          if (name === '.gitkeep' || (preserve && name === preserve)) return null;
          return fs.promises.unlink(path.join(dir, name)).catch(() => {});
        }));
      } catch (_) {}
    };

    await Promise.all([
      cleanDir(path.resolve(__dirname, '../../../uploads'), keepFile),
      cleanDir(proofUpload.directory, null)
    ]);

    clearLiveLocations();
    clearAuthCache();
    invalidateCategories();
    cache.clear();
    publishDataChanged();
    return sendSuccess(res, { message: 'Factory reset completed. All platform data was deleted (current admin kept).' });
  } catch (error) {
    next(error);
  }
};

/**
 * Get configurable platform settings (currently found-item public catalog visibility days).
 */
const getPlatformSettings = async (req, res, next) => {
  try {
    const found_item_visibility_days = await getFoundVisibilityDays();
    return sendSuccess(res, {
      data: { found_item_visibility_days }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update configurable platform settings.
 */
const updatePlatformSettings = async (req, res, next) => {
  try {
    const { found_item_visibility_days } = req.body || {};
    if (found_item_visibility_days === undefined || found_item_visibility_days === null || found_item_visibility_days === '') {
      return next(new AppError('found_item_visibility_days is required', 400));
    }
    const parsedDays = parseNonNegativeInteger(found_item_visibility_days, 'Visibility days');
    if (parsedDays > MAX_VISIBILITY_DAYS) {
      return next(new AppError(`Visibility days must be ${MAX_VISIBILITY_DAYS} or less`, 400));
    }

    const updated = await setFoundVisibilityDays(parsedDays, req.user.id);
    return sendSuccess(res, {
      message: 'Platform settings updated',
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Set public catalog visibility duration (in days) for a specific found item.
 */
const updateFoundItemVisibilityDays = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, 'Found item id');
    const { days } = req.body || {};
    if (days === undefined || days === null || days === '') {
      return next(new AppError('days is required', 400));
    }
    const parsedDays = parseNonNegativeInteger(days, 'Visibility days');
    if (parsedDays > MAX_VISIBILITY_DAYS) {
      return next(new AppError(`Visibility days must be ${MAX_VISIBILITY_DAYS} or less`, 400));
    }

    const updated = await setFoundItemVisibilityDays(id, parsedDays);
    if (!updated) {
      return next(new AppError('Found item not found', 404));
    }

    return sendSuccess(res, {
      message: parsedDays === 0
        ? `Found item #${id} set to unlimited catalog visibility`
        : `Found item #${id} catalog visibility set to ${parsedDays} day(s)`,
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Notify a lost report's owner that a matching item was found by admin (or in catalog).
 */
const notifyLostReportOwner = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, 'Lost report id');
    const { message, found_item_id, mark_matched = true } = req.body || {};

    let parsedFoundItemId = null;
    if (found_item_id !== undefined && found_item_id !== null && String(found_item_id).trim() !== '') {
      parsedFoundItemId = parsePositiveInteger(found_item_id, 'Found item id');
    }

    const customMsg = typeof message === 'string' ? message.trim() : '';
    if (customMsg.length > 1000) {
      return next(new AppError('Message must be 1000 characters or less', 400));
    }

    const result = await withTransaction(async (client) => {
      const reportRes = await client.query(
        'SELECT id, owner_id, title, status FROM lost_reports WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (!reportRes.rowCount) {
        throw new AppError('Lost report not found', 404);
      }
      const report = reportRes.rows[0];

      let foundItem = null;
      if (parsedFoundItemId) {
        const fiRes = await client.query(
          'SELECT id, title FROM found_items WHERE id = $1',
          [parsedFoundItemId]
        );
        if (!fiRes.rowCount) {
          throw new AppError(`Found item #${parsedFoundItemId} not found`, 404);
        }
        foundItem = fiRes.rows[0];
      }

      const rawTitle = `Possible match for your lost item: ${report.title}`;
      const title = rawTitle.length > 180 ? `${rawTitle.slice(0, 177)}...` : rawTitle;
      const baseBody = customMsg ||
        `Good news! An admin found a possible match for your lost report "${report.title}". Please check the Found Items catalog or contact the admin.`;
      const body = foundItem
        ? `${baseBody}\nMatched Found Item: #${foundItem.id} — ${foundItem.title}`
        : baseBody;

      const noteRes = await client.query(
        `INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
         VALUES ($1, 'report_update', $2, $3, $4, $5)
         RETURNING id, created_at`,
        [
          report.owner_id,
          title,
          body,
          foundItem ? 'found_item' : 'lost_report',
          foundItem ? foundItem.id : report.id
        ]
      );

      let nextStatus = report.status;
      const shouldMarkMatched = mark_matched !== false && ['active', 'matched'].includes(report.status);
      if (shouldMarkMatched) nextStatus = 'matched';

      await client.query(
        `UPDATE lost_reports
         SET status = $1,
             admin_match_note = $2,
             matched_found_item_id = $3,
             matched_at = now(),
             updated_at = now()
         WHERE id = $4`,
        [nextStatus, baseBody, foundItem ? foundItem.id : null, report.id]
      );

      return {
        report_id: report.id,
        status: nextStatus,
        notification_id: noteRes.rows[0].id
      };
    });

    cache.clear('admin:');
    return sendSuccess(res, {
      message: `Notification sent to item owner for lost report #${id}`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const getFoundItemVerificationDoc = async (req, res, next) => {
  try {
    const id = parsePositiveInteger(req.params.id, 'found item id');
    const result = await query(
      'SELECT private_verification_doc_url, private_verification_doc_type FROM found_items WHERE id = $1',
      [id]
    );
    if (result.rowCount === 0 || !result.rows[0].private_verification_doc_url) {
      return next(new AppError('Verification document not found', 404));
    }

    const fileUrl = result.rows[0].private_verification_doc_url;
    const fileName = fileUrl.startsWith('private:')
      ? fileUrl.slice('private:'.length)
      : path.basename(fileUrl);
    if (!fileName || path.basename(fileName) !== fileName) {
      return next(new AppError('Verification document not found', 404));
    }

    const directory = fileUrl.startsWith('private:')
      ? proofUpload.directory
      : path.resolve(__dirname, '../../../uploads');
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type(result.rows[0].private_verification_doc_type || 'application/octet-stream');
    return res.sendFile(path.join(directory, fileName), (error) => {
      if (error) next(error);
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getSummary,
  getPendingCases,
  getUsers,
  updateUserStatus,
  getCategoriesAdmin,
  getFoundItemsAdmin,
  getLostReportsAdmin,
  getFoundItemAdminDetails,
  getFoundItemVerificationDoc,
  getLostReportAdminDetails,
  updateFoundItemAdminStatus,
  updateLostReportAdminStatus,
  notifyLostReportOwner,
  updateFoundItemVisibilityDays,
  deleteFoundItemAdmin,
  deleteLostReportAdmin,
  getClaimsAdmin,
  getMapPoints,
  getLiveLocations,
  reviewChatPermission,
  reviewLocationRequest,
  reviewOwnershipVerification,
  getAuditLogs,
  getPlatformSettings,
  updatePlatformSettings,
  factoryReset
};
