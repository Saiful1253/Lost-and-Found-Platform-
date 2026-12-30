const fs = require('fs');
const { query, withTransaction } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const cache = require('../../utils/cache');
const { ensureFoundVisibilitySetup, archiveExpiredFoundItems } = require('../../utils/foundVisibility');

/**
 * Public catalog sort options. Keys are the only values accepted from the
 * client; anything else falls back to newest-first.
 */
const FOUND_ITEM_SORTS = {
  newest: 'fi.created_at DESC',
  oldest: 'fi.created_at ASC',
  date_desc: 'fi.date_found DESC, fi.created_at DESC',
  date_asc: 'fi.date_found ASC, fi.created_at ASC',
  title: 'fi.title ASC'
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const isValidDateOnly = (value) => {
  if (!DATE_ONLY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/**
 * Get public found items (summary only; no description/location leak).
 * Supports search, category, area text, date range and sort.
 */
const getFoundItems = async (req, res, next) => {
  try {
    const {
      search, category_id, location, date_from, date_to,
      sort = 'newest', limit = 20, offset = 0
    } = req.query;

    if (date_from && !isValidDateOnly(date_from)) {
      return next(new AppError('date_from must be a valid date (YYYY-MM-DD)', 400));
    }
    if (date_to && !isValidDateOnly(date_to)) {
      return next(new AppError('date_to must be a valid date (YYYY-MM-DD)', 400));
    }
    if (date_from && date_to && date_from > date_to) {
      return next(new AppError('date_from cannot be after date_to', 400));
    }

    const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 50);
    const safeOffset = Math.max(Number.parseInt(offset, 10) || 0, 0);
    const appliedSort = FOUND_ITEM_SORTS[sort] ? sort : 'newest';
    const orderBy = FOUND_ITEM_SORTS[appliedSort];

    let sql = `
      SELECT
        fi.id, fi.category_id, c.name AS category_name,
        fi.title, fi.date_found, fi.status, fi.created_at,
        COUNT(*) OVER() AS total_count,
        (SELECT photo_url FROM item_photos WHERE found_item_id = fi.id AND is_primary = TRUE LIMIT 1) AS primary_photo_url
      FROM found_items fi
      LEFT JOIN categories c ON c.id = fi.category_id
      WHERE fi.status IN ('active', 'matched')
        AND (fi.expires_at IS NULL OR fi.expires_at > now())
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

    if (location) {
      // Match the stored area text without ever returning it in the summary.
      params.push(`%${location}%`);
      sql += ` AND COALESCE(fi.location_text, '') ILIKE $${params.length}`;
    }

    if (date_from) {
      params.push(date_from);
      sql += ` AND fi.date_found >= $${params.length}`;
    }

    if (date_to) {
      params.push(date_to);
      sql += ` AND fi.date_found <= $${params.length}`;
    }

    params.push(safeLimit);
    sql += ` ORDER BY ${orderBy} LIMIT $${params.length}`;

    params.push(safeOffset);
    sql += ` OFFSET $${params.length}`;

    const cacheKey = 'items:found:' + [appliedSort,safeLimit,safeOffset,category_id||'',String(search||'').toLowerCase(),String(location||'').toLowerCase(),date_from||'',date_to||''].join(':');
    const payload = await cache.wrap(cacheKey, 15000, async () => {
      const result = await query(sql, params);
      const total = result.rowCount ? Number(result.rows[0].total_count) : 0;
      const rows = result.rows.map(({ total_count, ...row }) => row);
      return { data: rows, meta: { count: rows.length, total, limit: safeLimit, offset: safeOffset, sort: appliedSort } };
    });
    return sendSuccess(res, payload);
  } catch (error) {
    next(error);
  }
};

/**
 * Post a found item (with optional photo upload)
 */
const createFoundItem = async (req, res, next) => {
  try {
    await ensureFoundVisibilitySetup();
    const finder_id = req.user.id;
    const {
      category_id,
      title,
      description,
      private_verification_note,
      date_found,
      location_text,
      latitude,
      longitude
    } = req.body;

    if (!title) {
      return next(new AppError('Item title is required', 400));
    }

    const photoFiles = (req.files && Array.isArray(req.files.photo) && req.files.photo.length)
      ? req.files.photo
      : (req.file ? [req.file] : []);
    const docFile = (req.files && req.files.verification_doc && req.files.verification_doc[0]) || null;
    const cleanPrivateNote = private_verification_note ? String(private_verification_note).trim() : '';

    const item = await withTransaction(async (client) => {
      const itemRes = await client.query(
        `INSERT INTO found_items (
           finder_id, category_id, title, description,
           private_verification_note, private_verification_doc_url, private_verification_doc_type,
           date_found, location_text, latitude, longitude, visibility_days, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, NULL)
         RETURNING *`,
        [
          finder_id,
          category_id || null,
          title.trim(),
          description || null,
          cleanPrivateNote || null,
          docFile ? `private:${docFile.filename}` : null,
          docFile ? docFile.mimetype : null,
          date_found || new Date().toISOString().split('T')[0],
          location_text || null,
          latitude || null,
          longitude || null
        ]
      );

      const createdItem = itemRes.rows[0];

      if (photoFiles.length > 0) {
        const uploadedPhotos = [];
        for (let idx = 0; idx < photoFiles.length; idx += 1) {
          const photoUrl = `/uploads/${photoFiles[idx].filename}`;
          await client.query(
            `INSERT INTO item_photos (found_item_id, photo_url, is_primary)
             VALUES ($1, $2, $3)`,
            [createdItem.id, photoUrl, idx === 0]
          );
          uploadedPhotos.push(photoUrl);
        }
        createdItem.primary_photo_url = uploadedPhotos[0];
        createdItem.photos = uploadedPhotos;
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

    const cacheKey = 'items:lost:' + [parseInt(limit,10)||20, parseInt(offset,10)||0, category_id||'', String(search||'').toLowerCase()].join(':');
    const payload = await cache.wrap(cacheKey, 15000, async () => {
      const result = await query(sql, params);
      return { data: result.rows, meta: { count: result.rowCount } };
    });
    return sendSuccess(res, payload);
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
    const found_item_id = parseId(req.params.id);
    const requester_id = req.user.id;
    const { reason } = req.body;

    if (!found_item_id) return next(new AppError('Invalid item id', 400));

    const submission = await withTransaction(async (client) => {
      const item = await client.query(
        'SELECT id, finder_id, status FROM found_items WHERE id = $1 FOR SHARE',
        [found_item_id]
      );
      if (item.rowCount === 0) throw new AppError('Found item not found', 404);
      if (item.rows[0].finder_id === requester_id) {
        throw new AppError('You cannot request the location of your own item', 400);
      }
      if (item.rows[0].status !== 'active') {
        throw new AppError('Location requests are only available for active items', 409);
      }

      const existing = await client.query(
        `SELECT id, status,
                CASE WHEN reviewed_at IS NULL THEN 0
                     ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM
                       (reviewed_at + INTERVAL '10 seconds' - now()))))::int
                END AS retry_after_seconds
         FROM location_requests
         WHERE found_item_id = $1 AND requester_id = $2
         FOR UPDATE`,
        [found_item_id, requester_id]
      );

      if (existing.rowCount > 0) {
        const previous = existing.rows[0];
        if (previous.status === 'pending') {
          throw new AppError('Your location request is already pending', 409);
        }
        if (previous.status === 'approved') {
          throw new AppError('Location access has already been approved', 409);
        }
        if (previous.status === 'rejected' && previous.retry_after_seconds > 0) {
          throw new AppError(`You can request again in ${previous.retry_after_seconds} seconds`, 429);
        }

        const retry = await client.query(
          `UPDATE location_requests
           SET reason = $1, status = 'pending', reviewed_by = NULL, reviewed_at = NULL,
               review_note = NULL, created_at = now(), updated_at = now()
           WHERE id = $2
           RETURNING *`,
          [reason || null, previous.id]
        );
        return { data: retry.rows[0], resubmitted: true };
      }

      const created = await client.query(
        `INSERT INTO location_requests (found_item_id, requester_id, reason)
         VALUES ($1, $2, $3)
         ON CONFLICT (found_item_id, requester_id) DO NOTHING
         RETURNING *`,
        [found_item_id, requester_id, reason || null]
      );
      if (created.rowCount === 0) {
        throw new AppError('Your location request is already being reviewed', 409);
      }
      return { data: created.rows[0], resubmitted: false };
    });

    return sendSuccess(res, {
      statusCode: submission.resubmitted ? 200 : 201,
      message: submission.resubmitted
        ? 'Location request resubmitted for admin approval'
        : 'Location request submitted for admin approval',
      data: submission.data
    });
  } catch (error) {
    next(error);
  }
};

const requestOwnershipVerification = async (req, res, next) => {
  const foundItemId = parseId(req.params.id);
  const ownerId = req.user.id;
  const statement = String(req.body.statement || '').trim();
  const reason = String(req.body.reason || '').trim();
  const description = String(req.body.proof_description || '').trim().slice(0, 255);
  const discardProofUpload = async () => {
    if (req.file && req.file.path) {
      await fs.promises.unlink(req.file.path).catch((cleanupError) => {
        console.error('[Upload] Could not remove proof after failed submission:', cleanupError.message);
      });
    }
  };

  if (!foundItemId) {
    await discardProofUpload();
    return next(new AppError('Invalid item id', 400));
  }
  if (!statement || statement.length < 15) {
    await discardProofUpload();
    return next(new AppError('Describe unique ownership details in at least 15 characters', 400));
  }
  if (statement.length > 2000) {
    await discardProofUpload();
    return next(new AppError('Ownership statement must be 2000 characters or fewer', 400));
  }
  if (!reason) {
    await discardProofUpload();
    return next(new AppError('Explain why you need chat and location access', 400));
  }
  if (!description) {
    await discardProofUpload();
    return next(new AppError('Document description is required', 400));
  }
  if (reason.length > 1000) {
    await discardProofUpload();
    return next(new AppError('Access request reason must be 1000 characters or fewer', 400));
  }
  if (!req.file) {
    return next(new AppError('Upload an ownership proof file to continue', 400));
  }

  try {
    await ensureFoundVisibilitySetup();
    const submission = await withTransaction(async (client) => {
      const itemRes = await client.query(
        'SELECT id, finder_id, status, is_location_public FROM found_items WHERE id = $1 FOR UPDATE',
        [foundItemId]
      );
      if (itemRes.rowCount === 0) throw new AppError('Found item not found', 404);
      const item = itemRes.rows[0];
      if (item.finder_id === ownerId) {
        throw new AppError('You cannot request ownership of your own found item', 400);
      }
      if (item.status !== 'active') {
        throw new AppError('This item is not accepting ownership requests', 409);
      }

      const existingClaim = await client.query(
        `SELECT c.id, c.status,
          CASE WHEN c.reviewed_at IS NULL THEN 0
               ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM
                 (c.reviewed_at + INTERVAL '10 seconds' - now()))))::int
          END AS retry_after_seconds,
          (SELECT COUNT(*)::int FROM claim_proofs cp WHERE cp.claim_id = c.id) AS proof_count
         FROM claims c
         WHERE c.found_item_id = $1 AND c.claimant_id = $2
         FOR UPDATE`,
        [foundItemId, ownerId]
      );
      let claimId;
      if (existingClaim.rowCount > 0) {
        const claim = existingClaim.rows[0];
        if (claim.status === 'rejected') {
          if (claim.retry_after_seconds > 0) {
            throw new AppError(`You can request again in ${claim.retry_after_seconds} seconds`, 429);
          }
          claimId = claim.id;
          await client.query('DELETE FROM claim_proofs WHERE claim_id = $1', [claimId]);
          await client.query(
            `UPDATE claims
             SET statement = $1,
                 access_request_reason = $2,
                 status = 'pending',
                 reviewed_by = NULL,
                 reviewed_at = NULL,
                 review_note = NULL,
                 payment_status = 'not_requested',
                 payment_amount = NULL,
                 payment_reference = NULL,
                 payment_url = NULL,
                 payment_requested_at = NULL,
                 paid_at = NULL,
                 created_at = now(),
                 updated_at = now()
             WHERE id = $3`,
            [statement, reason || null, claimId]
          );
        } else if (claim.status !== 'pending') {
          throw new AppError(`Your existing claim is ${claim.status} and cannot be resubmitted`, 409);
        } else if (claim.proof_count > 0) {
          throw new AppError('Your ownership verification request is already pending', 409);
        } else {
          claimId = claim.id;
          await client.query(
            'UPDATE claims SET statement = $1, access_request_reason = $2, updated_at = now() WHERE id = $3',
            [statement, reason || null, claimId]
          );
        }
      } else {
        const createdClaim = await client.query(
          `INSERT INTO claims (found_item_id, claimant_id, statement, access_request_reason)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [foundItemId, ownerId, statement, reason || null]
        );
        claimId = createdClaim.rows[0].id;
      }

      await client.query(
        `INSERT INTO claim_proofs (claim_id, file_url, file_type, description)
         VALUES ($1, $2, $3, $4)`,
        [claimId, `private:${req.file.filename}`, req.file.mimetype, description || null]
      );

      const chatPermission = await client.query(
        `SELECT id, status FROM chat_permissions
         WHERE found_item_id = $1 AND owner_id = $2
         FOR UPDATE`,
        [foundItemId, ownerId]
      );
      if (chatPermission.rowCount === 0) {
        await client.query(
          `INSERT INTO chat_permissions (finder_id, owner_id, found_item_id, requested_by)
           VALUES ($1, $2, $3, $2)`,
          [item.finder_id, ownerId, foundItemId]
        );
      } else if (['rejected', 'expired'].includes(chatPermission.rows[0].status)) {
        await client.query(
          `UPDATE chat_permissions
           SET status = 'pending', requested_by = $1, reviewed_by = NULL,
               reviewed_at = NULL, review_note = NULL, created_at = now(), updated_at = now()
           WHERE id = $2`,
          [ownerId, chatPermission.rows[0].id]
        );
      }

      const locationRequest = await client.query(
        `SELECT id, status,
          CASE WHEN reviewed_at IS NULL THEN 0
               ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM
                 (reviewed_at + INTERVAL '10 seconds' - now()))))::int
          END AS retry_after_seconds
         FROM location_requests
         WHERE found_item_id = $1 AND requester_id = $2
         FOR UPDATE`,
        [foundItemId, ownerId]
      );
      if (locationRequest.rowCount === 0 && !item.is_location_public) {
        await client.query(
          `INSERT INTO location_requests (found_item_id, requester_id, reason)
           VALUES ($1, $2, $3)`,
          [foundItemId, ownerId, reason || null]
        );
      } else if (locationRequest.rowCount > 0) {
        const request = locationRequest.rows[0];
        if (request.status === 'pending' && !item.is_location_public) {
          await client.query(
            `UPDATE location_requests
             SET reason = $1, updated_at = now()
             WHERE id = $2`,
            [reason || null, request.id]
          );
        } else if (['rejected', 'expired'].includes(request.status) && !item.is_location_public) {
          if (request.retry_after_seconds > 0) {
            throw new AppError(`You can request again in ${request.retry_after_seconds} seconds`, 429);
          }
          await client.query(
            `UPDATE location_requests
             SET reason = $1, status = 'pending', reviewed_by = NULL, reviewed_at = NULL,
                 review_note = NULL, created_at = now(), updated_at = now()
             WHERE id = $2`,
            [reason || null, request.id]
          );
        }
      }

      await client.query(
        `INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
         VALUES ($1, 'claim_submitted', 'Ownership verification requested',
                 'An item owner submitted ownership evidence for your found item.',
                 'found_item', $2)`,
        [item.finder_id, foundItemId]
      );

      return { claim_id: claimId, found_item_id: foundItemId };
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Ownership, chat, and location requests sent together for Admin review',
      data: submission
    });
  } catch (error) {
    await discardProofUpload();
    return next(error);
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
    await ensureFoundVisibilitySetup();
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
         (
           fi.finder_id = $2
           OR EXISTS (
             SELECT 1 FROM claims c
             WHERE c.found_item_id = fi.id
               AND c.claimant_id = $2
               AND c.status = 'verified'
           )
         ) AS can_view_location,
         CASE WHEN fi.finder_id = $2 THEN fi.private_verification_note ELSE NULL END AS private_verification_note,
         CASE WHEN fi.finder_id = $2 THEN (fi.private_verification_doc_url IS NOT NULL) ELSE FALSE END AS has_private_verification_doc,
         CASE
           WHEN fi.finder_id = $2
             OR EXISTS (
               SELECT 1 FROM claims c
               WHERE c.found_item_id = fi.id
                 AND c.claimant_id = $2
                 AND c.status = 'verified'
             )
           THEN fi.location_text
         END AS location_text,
         (SELECT lr.status::text FROM location_requests lr
           WHERE lr.found_item_id = fi.id AND lr.requester_id = $2
           ORDER BY lr.created_at DESC LIMIT 1) AS location_request_status,
         (SELECT lr.reviewed_at + INTERVAL '10 seconds' FROM location_requests lr
           WHERE lr.found_item_id = fi.id AND lr.requester_id = $2
             AND lr.status IN ('rejected', 'expired') AND lr.reviewed_at IS NOT NULL
           ORDER BY lr.created_at DESC LIMIT 1) AS location_request_retry_at,
         (SELECT c.reviewed_at + INTERVAL '10 seconds' FROM claims c
           WHERE c.found_item_id = fi.id AND c.claimant_id = $2
             AND c.status = 'rejected' AND c.reviewed_at IS NOT NULL
           ORDER BY c.created_at DESC LIMIT 1) AS my_claim_retry_at,
         (SELECT c.id FROM claims c
           WHERE c.found_item_id = fi.id AND c.claimant_id = $2
           ORDER BY c.created_at DESC LIMIT 1) AS my_claim_id,
         (SELECT c.status::text FROM claims c
           WHERE c.found_item_id = fi.id AND c.claimant_id = $2
           ORDER BY c.created_at DESC LIMIT 1) AS my_claim_status,
         (SELECT c.payment_status FROM claims c
           WHERE c.found_item_id = fi.id AND c.claimant_id = $2
           ORDER BY c.created_at DESC LIMIT 1) AS my_claim_payment_status,
         (SELECT c.payment_amount FROM claims c
           WHERE c.found_item_id = fi.id AND c.claimant_id = $2
           ORDER BY c.created_at DESC LIMIT 1) AS my_claim_payment_amount,
         (SELECT c.payment_url FROM claims c
           WHERE c.found_item_id = fi.id AND c.claimant_id = $2
           ORDER BY c.created_at DESC LIMIT 1) AS my_claim_payment_url,
         (SELECT c.payment_reference FROM claims c
           WHERE c.found_item_id = fi.id AND c.claimant_id = $2
           ORDER BY c.created_at DESC LIMIT 1) AS my_claim_payment_reference,
         (SELECT cp.status::text FROM chat_permissions cp
           WHERE cp.found_item_id = fi.id AND cp.owner_id = $2
           ORDER BY cp.created_at DESC LIMIT 1) AS chat_permission_status,
         (SELECT c2.id FROM conversations c2
           JOIN chat_permissions cp2 ON cp2.id = c2.permission_id
           WHERE cp2.found_item_id = fi.id AND cp2.owner_id = $2 AND cp2.status = 'approved'
           ORDER BY c2.created_at DESC LIMIT 1) AS chat_conversation_id,
         (SELECT COALESCE(json_agg(
                   json_build_object('id', p.id, 'photo_url', p.photo_url, 'is_primary', p.is_primary)
                   ORDER BY p.is_primary DESC, p.id
                 ), '[]'::json)
          FROM item_photos p WHERE p.found_item_id = fi.id) AS photos
       FROM found_items fi
       LEFT JOIN categories c ON c.id = fi.category_id
       WHERE fi.id = $1 AND (fi.status <> 'removed' OR fi.finder_id = $2)
         AND (
           (fi.status IN ('active', 'matched') AND (fi.expires_at IS NULL OR fi.expires_at > now()))
           OR fi.finder_id = $2
         )`,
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
 * Reveal exact coordinates only to the finder who posted the item or after an
 * admin approved the item location (is_location_public).
 */
const getFoundItemLocation = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return next(new AppError('Invalid item id', 400));
    }

    const result = await query(
      `SELECT fi.id, fi.latitude::float8 AS latitude, fi.longitude::float8 AS longitude,
              fi.is_location_public, (fi.finder_id = $2) AS is_own,
              (
                fi.finder_id = $2
                OR EXISTS (
                  SELECT 1 FROM claims c
                  WHERE c.found_item_id = fi.id
                    AND c.claimant_id = $2
                    AND c.status = 'verified'
                )
              ) AS can_view_location
       FROM found_items fi
       WHERE fi.id = $1 AND (fi.status <> 'removed' OR fi.finder_id = $2)
         AND (
           (fi.status IN ('active', 'matched') AND (fi.expires_at IS NULL OR fi.expires_at > now()))
           OR fi.finder_id = $2
         )`,
      [id, req.user.id]
    );

    if (result.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }

    const item = result.rows[0];
    if (!item.can_view_location) {
      return next(new AppError('Exact location is hidden until an admin verifies your ownership claim', 403));
    }
    if (item.latitude === null || item.longitude === null) {
      return next(new AppError('This listing has no saved map pin', 404));
    }

    return sendSuccess(res, {
      data: {
        latitude: item.latitude,
        longitude: item.longitude,
        is_location_public: item.is_location_public,
        is_own: item.is_own
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get the finder's own found posts
 */
const getFoundItemsMine = async (req, res, next) => {
  try {
    await ensureFoundVisibilitySetup();
    const finderId = req.user.id;
    const result = await query(
      `SELECT
         fi.*, c.name AS category_name,
         (fi.private_verification_doc_url IS NOT NULL) AS has_private_verification_doc,
         (SELECT photo_url FROM item_photos
          WHERE found_item_id = fi.id AND is_primary = TRUE LIMIT 1) AS primary_photo_url,
         (SELECT COUNT(*)::int FROM claims cl WHERE cl.found_item_id = fi.id) AS claim_count
       FROM found_items fi
       LEFT JOIN categories c ON c.id = fi.category_id
       WHERE fi.finder_id = $1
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

    const { category_id, title, description, private_verification_note, date_found, location_text, latitude, longitude } = req.body;
    if (!title || !String(title).trim()) {
      return next(new AppError('Item title is required', 400));
    }

    const lat = latitude === '' || latitude === undefined || latitude === null ? null : Number(latitude);
    const lng = longitude === '' || longitude === undefined || longitude === null ? null : Number(longitude);
    if ((lat !== null && Number.isNaN(lat)) || (lng !== null && Number.isNaN(lng))) {
      return next(new AppError('Latitude and longitude must be numbers', 400));
    }

    const hasPrivateNote = Object.prototype.hasOwnProperty.call(req.body, 'private_verification_note');
    const cleanPrivateNote = hasPrivateNote
      ? (private_verification_note ? String(private_verification_note).trim() : null)
      : undefined;

    const result = await query(
      `UPDATE found_items
       SET category_id = $1,
           title = $2,
           description = $3,
           private_verification_note = CASE WHEN $4::boolean THEN $5 ELSE private_verification_note END,
           date_found = COALESCE($6, date_found),
           location_text = $7,
           latitude = $8,
           longitude = $9,
           updated_at = now()
       WHERE id = $10
       RETURNING *`,
      [
        category_id || null,
        String(title).trim(),
        description || null,
        hasPrivateNote,
        cleanPrivateNote === undefined ? null : cleanPrivateNote,
        date_found || null,
        location_text || null,
        lat,
        lng,
        id
      ]
    );

    const photoFiles = (req.files && Array.isArray(req.files.photo) && req.files.photo.length)
      ? req.files.photo
      : (req.file ? [req.file] : []);

    if (photoFiles.length > 0) {
      const existingPhotos = await query(
        'SELECT COUNT(*)::int AS count FROM item_photos WHERE found_item_id = $1',
        [id]
      );
      const existingCount = existingPhotos.rows[0].count;
      if (existingCount + photoFiles.length > 5) {
        return next(new AppError(`You can have at most 5 photos per found item (currently ${existingCount})`, 400));
      }
      for (let idx = 0; idx < photoFiles.length; idx += 1) {
        const photoUrl = `/uploads/${photoFiles[idx].filename}`;
        await query(
          `INSERT INTO item_photos (found_item_id, photo_url, is_primary)
           VALUES ($1, $2, $3)`,
          [id, photoUrl, existingCount === 0 && idx === 0]
        );
      }
    }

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

    const result = await withTransaction(async (client) => {
      const owner = await client.query(
        'SELECT id, finder_id, status FROM found_items WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (owner.rowCount === 0) throw new AppError('Found item not found', 404);
      if (owner.rows[0].finder_id !== req.user.id) {
        throw new AppError('You can only update your own found posts', 403);
      }
      if (!['active', 'matched'].includes(owner.rows[0].status)) {
        throw new AppError('Only an active post can be marked as returned', 400);
      }

      const verifiedClaim = await client.query(
        `SELECT id FROM claims WHERE found_item_id = $1 AND status = 'verified' LIMIT 1`,
        [id]
      );
      if (verifiedClaim.rowCount === 0) {
        throw new AppError('Verify an ownership claim before confirming the handover', 409);
      }

      const updated = await client.query(
        `UPDATE found_items SET status = 'returned', updated_at = now()
         WHERE id = $1 RETURNING *`,
        [id]
      );
      return updated.rows[0];
    });

    return sendSuccess(res, { message: 'Item handover confirmed and marked as returned', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * Get the item owner's own lost reports
 */
const getLostReportsMine = async (req, res, next) => {
  try {
    await ensureFoundVisibilitySetup();
    const ownerId = req.user.id;
    const result = await query(
      `SELECT
         lr.*, c.name AS category_name,
         mfi.title AS matched_found_item_title,
         (SELECT photo_url FROM item_photos
          WHERE lost_report_id = lr.id AND is_primary = TRUE LIMIT 1) AS primary_photo_url
       FROM lost_reports lr
       LEFT JOIN categories c ON c.id = lr.category_id
       LEFT JOIN found_items mfi ON mfi.id = lr.matched_found_item_id
       WHERE lr.owner_id = $1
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

    const result = await withTransaction(async (client) => {
      const owner = await client.query(
        'SELECT id, owner_id, status FROM lost_reports WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (owner.rowCount === 0) throw new AppError('Lost report not found', 404);
      if (owner.rows[0].owner_id !== req.user.id) {
        throw new AppError('You can only update your own lost reports', 403);
      }
      if (!['active', 'matched'].includes(owner.rows[0].status)) {
        throw new AppError('Only an active report can be marked as recovered', 400);
      }

      const updated = await client.query(
        `UPDATE lost_reports SET status = 'recovered', updated_at = now()
         WHERE id = $1 RETURNING *`,
        [id]
      );
      return updated.rows[0];
    });

    return sendSuccess(res, { message: 'Report marked as recovered', data: result });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getFoundItems,
  getFoundItemById,
  getFoundItemLocation,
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
  requestLocation,
  requestOwnershipVerification
};
