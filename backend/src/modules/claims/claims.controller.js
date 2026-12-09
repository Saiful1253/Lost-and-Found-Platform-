const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Submit a claim for a found item
 */
const submitClaim = async (req, res, next) => {
  try {
    const claimant_id = req.user.id;
    const { found_item_id, statement } = req.body;

    if (!found_item_id || !statement) {
      return next(new AppError('Found item ID and claim statement are required', 400));
    }

    const itemRes = await query('SELECT id, finder_id FROM found_items WHERE id = $1', [found_item_id]);
    if (itemRes.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }
    if (itemRes.rows[0].finder_id === claimant_id) {
      return next(new AppError('You cannot claim an item you reported as found', 400));
    }

    const existing = await query(
      'SELECT id FROM claims WHERE found_item_id = $1 AND claimant_id = $2',
      [found_item_id, claimant_id]
    );
    if (existing.rowCount > 0) {
      return next(new AppError('You have already submitted a claim for this item', 409));
    }

    const result = await query(
      `INSERT INTO claims (found_item_id, claimant_id, statement)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [found_item_id, claimant_id, statement.trim()]
    );

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Claim submitted successfully for review',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get logged-in user's claims
 */
const getMyClaims = async (req, res, next) => {
  try {
    const claimant_id = req.user.id;
    const result = await query(
      `SELECT c.*, fi.title AS item_title, fi.status AS item_status
       FROM claims c
       JOIN found_items fi ON c.found_item_id = fi.id
       WHERE c.claimant_id = $1
       ORDER BY c.created_at DESC`,
      [claimant_id]
    );

    return sendSuccess(res, { data: result.rows });
  } catch (error) {
    next(error);
  }
};

/**
 * Upload proof file for a claim
 */
const uploadClaimProof = async (req, res, next) => {
  try {
    const claim_id = req.params.id;
    const user_id = req.user.id;
    const { description } = req.body;

    if (!req.file) {
      return next(new AppError('Proof file is required', 400));
    }

    const claimRes = await query('SELECT id, claimant_id FROM claims WHERE id = $1', [claim_id]);
    if (claimRes.rowCount === 0) {
      return next(new AppError('Claim not found', 404));
    }
    if (claimRes.rows[0].claimant_id !== user_id && req.user.role !== 'admin') {
      return next(new AppError('You are not authorized to upload proof for this claim', 403));
    }

    const fileUrl = `/uploads/${req.file.filename}`;
    const result = await query(
      `INSERT INTO claim_proofs (claim_id, file_url, file_type, description)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [claim_id, fileUrl, req.file.mimetype, description || null]
    );

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Claim proof uploaded successfully',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Review claim status (Admin or Item Finder)
 */
const updateClaimStatus = async (req, res, next) => {
  try {
    const claim_id = req.params.id;
    const reviewer_id = req.user.id;
    const { status, review_note } = req.body;

    if (!['verified', 'rejected'].includes(status)) {
      return next(new AppError('Status must be either verified or rejected', 400));
    }

    const claimRes = await query(
      `SELECT c.id, fi.finder_id
       FROM claims c
       JOIN found_items fi ON c.found_item_id = fi.id
       WHERE c.id = $1`,
      [claim_id]
    );

    if (claimRes.rowCount === 0) {
      return next(new AppError('Claim not found', 404));
    }

    const isFinder = claimRes.rows[0].finder_id === reviewer_id;
    if (req.user.role !== 'admin' && !isFinder) {
      return next(new AppError('Only admin or the item finder can review this claim', 403));
    }

    const result = await query(
      `UPDATE claims
       SET status = $1,
           reviewed_by = $2,
           reviewed_at = now(),
           review_note = COALESCE($3, review_note),
           updated_at = now()
       WHERE id = $4
       RETURNING *`,
      [status, reviewer_id, review_note || null, claim_id]
    );

    return sendSuccess(res, {
      message: `Claim marked as ${status}`,
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Open a dispute on a claim
 */
const openDispute = async (req, res, next) => {
  try {
    const claim_id = req.params.id;
    const raised_by = req.user.id;
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return next(new AppError('Dispute reason is required', 400));
    }

    const claimRes = await query('SELECT id FROM claims WHERE id = $1', [claim_id]);
    if (claimRes.rowCount === 0) {
      return next(new AppError('Claim not found', 404));
    }

    const result = await query(
      `INSERT INTO disputes (claim_id, raised_by, reason)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [claim_id, raised_by, reason.trim()]
    );

    await query(
      `UPDATE claims SET status = 'disputed', updated_at = now() WHERE id = $1`,
      [claim_id]
    );

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Dispute opened successfully',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  submitClaim,
  getMyClaims,
  uploadClaimProof,
  updateClaimStatus,
  openDispute
};
