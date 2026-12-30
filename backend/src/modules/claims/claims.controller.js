const path = require('path');
const fs = require('fs');
const { query } = require('../../config/db');
const { sendSuccess } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const proofUpload = require('../../middlewares/proof-upload.middleware');
const { confirmBkashPayment } = require('../payments/payments.controller');

const parseId = (value) => {
  if (!/^\d+$/.test(String(value || ''))) return null;
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const CLAIM_ACCESS_SQL = `
  SELECT c.*, fi.title AS item_title, fi.status AS item_status, fi.finder_id,
         u.full_name AS claimant_name,
         EXISTS (SELECT 1 FROM claim_proofs cp WHERE cp.claim_id = c.id)
         AND c.status = 'pending' AS verification_bundle
  FROM claims c
  JOIN found_items fi ON c.found_item_id = fi.id
  JOIN users u ON u.id = c.claimant_id
  WHERE c.id = $1
`;

async function loadClaimOrThrow(id, next) {
  const result = await query(CLAIM_ACCESS_SQL, [id]);
  if (result.rowCount === 0) {
    next(new AppError('Claim not found', 404));
    return null;
  }
  return result.rows[0];
}

function canAccessClaim(claim, user) {
  return user.role === 'admin' || claim.claimant_id === user.id || claim.finder_id === user.id;
}

async function removeUploadedProof(file) {
  if (!file || !file.path) return;
  try {
    await fs.promises.unlink(file.path);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('[Upload] Could not remove rejected proof file:', error.message);
    }
  }
}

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

    const itemRes = await query('SELECT id, finder_id, status FROM found_items WHERE id = $1', [found_item_id]);
    if (itemRes.rowCount === 0) {
      return next(new AppError('Found item not found', 404));
    }
    if (!['active', 'matched'].includes(itemRes.rows[0].status)) {
      return next(new AppError('This found item is not accepting claims', 409));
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

    // Notify the finder that a claim needs review (best-effort, non-blocking).
    query(
      `INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
       VALUES ($1, 'claim_submitted', 'New claim received',
               'Someone submitted a claim for your found item. Review it when you can.',
               'found_item', $2)`,
      [itemRes.rows[0].finder_id, found_item_id]
    ).catch(() => {});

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
      `SELECT c.*, fi.title AS item_title, fi.status AS item_status,
              (SELECT COUNT(*)::int FROM claim_proofs cp WHERE cp.claim_id = c.id) AS proof_count
       FROM claims c
       JOIN found_items fi ON c.found_item_id = fi.id
       WHERE c.claimant_id = $1
       ORDER BY c.created_at DESC`,
      [claimant_id]
    );

    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * Claims received by a finder for items they posted.
 */
const getReceivedClaims = async (req, res, next) => {
  try {
    const finder_id = req.user.id;
    const result = await query(
      `SELECT c.id, c.found_item_id, c.statement, c.status, c.review_note,
              c.reviewed_at, c.created_at,
              fi.title AS item_title, fi.status AS item_status,
              u.full_name AS claimant_name,
              (SELECT COUNT(*)::int FROM claim_proofs cp WHERE cp.claim_id = c.id) AS proof_count
       FROM claims c
       JOIN found_items fi ON c.found_item_id = fi.id
       JOIN users u ON u.id = c.claimant_id
       WHERE fi.finder_id = $1
       ORDER BY
         CASE c.status WHEN 'pending' THEN 0 WHEN 'disputed' THEN 1 ELSE 2 END,
         c.created_at DESC`,
      [finder_id]
    );

    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

/**
 * Upload proof file for a claim (claimant owner or admin).
 */
const uploadClaimProof = async (req, res, next) => {
  try {
    const claim_id = parseId(req.params.id);
    const user_id = req.user.id;
    const { description } = req.body;

    if (!claim_id) {
      await removeUploadedProof(req.file);
      return next(new AppError('Invalid claim id', 400));
    }
    if (!req.file) {
      return next(new AppError('Proof file is required', 400));
    }

    const claim = await loadClaimOrThrow(claim_id, next);
    if (!claim) {
      await removeUploadedProof(req.file);
      return;
    }

    if (claim.claimant_id !== user_id && req.user.role !== 'admin') {
      await removeUploadedProof(req.file);
      return next(new AppError('You are not authorized to upload proof for this claim', 403));
    }
    if (['verified', 'rejected'].includes(claim.status)) {
      await removeUploadedProof(req.file);
      return next(new AppError('Proof cannot be added after a decision has been made', 409));
    }

    const result = await query(
      `INSERT INTO claim_proofs (claim_id, file_url, file_type, description)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [claim_id, `private:${req.file.filename}`, req.file.mimetype, description || null]
    );

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Claim proof uploaded successfully',
      data: result.rows[0]
    });
  } catch (error) {
    await removeUploadedProof(req.file);
    next(error);
  }
};

/**
 * List proofs for a claim (claimant, finder of the item, or admin).
 */
const getClaimProofs = async (req, res, next) => {
  try {
    const claim_id = parseId(req.params.id);
    if (!claim_id) return next(new AppError('Invalid claim id', 400));

    const claim = await loadClaimOrThrow(claim_id, next);
    if (!claim) return;

    if (!canAccessClaim(claim, req.user)) {
      return next(new AppError('You are not authorized to view these proofs', 403));
    }

    const result = await query(
      `SELECT cp.id, cp.claim_id, cp.file_url, cp.file_type, cp.description, cp.uploaded_at,
              u.full_name AS uploaded_by_name,
              u.email AS uploaded_by_email,
              u.role::text AS uploaded_by_role
       FROM claim_proofs cp
       JOIN claims c ON c.id = cp.claim_id
       JOIN users u ON u.id = c.claimant_id
       WHERE cp.claim_id = $1
       ORDER BY cp.uploaded_at ASC`,
      [claim_id]
    );

    return sendSuccess(res, { data: result.rows, meta: { count: result.rowCount } });
  } catch (error) {
    next(error);
  }
};

const getClaimProofFile = async (req, res, next) => {
  try {
    const claim_id = parseId(req.params.id);
    const proof_id = parseId(req.params.proofId);
    if (!claim_id || !proof_id) return next(new AppError('Invalid proof id', 400));

    const claim = await loadClaimOrThrow(claim_id, next);
    if (!claim) return;
    if (!canAccessClaim(claim, req.user)) {
      return next(new AppError('You are not authorized to view these proofs', 403));
    }

    const result = await query(
      'SELECT file_url, file_type FROM claim_proofs WHERE id = $1 AND claim_id = $2',
      [proof_id, claim_id]
    );
    if (result.rowCount === 0) return next(new AppError('Proof file not found', 404));

    const fileUrl = result.rows[0].file_url;
    const fileName = fileUrl.startsWith('private:')
      ? fileUrl.slice('private:'.length)
      : path.basename(fileUrl);
    if (!fileName || path.basename(fileName) !== fileName) {
      return next(new AppError('Proof file not found', 404));
    }

    const directory = fileUrl.startsWith('private:')
      ? proofUpload.directory
      : path.resolve(__dirname, '../../../uploads');
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type(result.rows[0].file_type || 'application/octet-stream');
    return res.sendFile(path.join(directory, fileName), (error) => {
      if (error) next(error);
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Review claim status (Admin or Item Finder).
 */
const updateClaimStatus = async (req, res, next) => {
  try {
    const claim_id = parseId(req.params.id);
    const reviewer_id = req.user.id;
    const { status, review_note } = req.body;

    if (!claim_id) return next(new AppError('Invalid claim id', 400));
    if (!['verified', 'rejected'].includes(status)) {
      return next(new AppError('Status must be either verified or rejected', 400));
    }

    const claim = await loadClaimOrThrow(claim_id, next);
    if (!claim) return;

    const isFinder = claim.finder_id === reviewer_id;
    if (req.user.role !== 'admin' && !isFinder) {
      return next(new AppError('Only admin or the item finder can review this claim', 403));
    }
    const bundle = await query(
      `SELECT
         c.status = 'pending'
         AND EXISTS (SELECT 1 FROM claim_proofs cp WHERE cp.claim_id = c.id) AS is_verification_bundle
       FROM claims c
       WHERE c.id = $1`,
      [claim_id]
    );
    if (bundle.rows[0] && bundle.rows[0].is_verification_bundle) {
      return next(new AppError(
        req.user.role === 'admin'
          ? 'Review this combined request from Admin Pending Actions'
          : 'This ownership request is awaiting Admin document review',
        409
      ));
    }
    if (claim.status === 'verified' || claim.status === 'rejected') {
      return next(new AppError(`This claim has already been ${claim.status}`, 409));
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
 * Open a dispute on a claim (claimant or finder of the item).
 */
const openDispute = async (req, res, next) => {
  try {
    const claim_id = parseId(req.params.id);
    const raised_by = req.user.id;
    const { reason } = req.body;

    if (!claim_id) return next(new AppError('Invalid claim id', 400));
    if (!reason || !reason.trim()) {
      return next(new AppError('Dispute reason is required', 400));
    }

    const claim = await loadClaimOrThrow(claim_id, next);
    if (!claim) return;

    const isParty = claim.claimant_id === raised_by || claim.finder_id === raised_by;
    if (!isParty && req.user.role !== 'admin') {
      return next(new AppError('Only the claimant or the finder can open a dispute', 403));
    }
    if (claim.status === 'disputed') {
      return next(new AppError('A dispute is already open for this claim', 409));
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

    // The DB trigger already notifies the claimant, so only notify the finder
    // when the claimant opened the dispute (best-effort).
    if (claim.claimant_id === raised_by) {
      query(
        `INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
         VALUES ($1, 'dispute_opened', 'Claim dispute opened',
                 'A dispute was opened for a claim. An admin will review it.',
                 'found_item', $2)`,
        [claim.finder_id, claim.found_item_id]
      ).catch(() => {});
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Dispute opened successfully',
      data: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Claim detail (claimant, finder of item, or admin).
 */
const getClaimById = async (req, res, next) => {
  try {
    const claim_id = parseId(req.params.id);
    if (!claim_id) return next(new AppError('Invalid claim id', 400));

    const claim = await loadClaimOrThrow(claim_id, next);
    if (!claim) return;

    if (!canAccessClaim(claim, req.user)) {
      return next(new AppError('You are not authorized to view this claim', 403));
    }

    const proofs = await query(
      `SELECT id, claim_id, file_url, file_type, description, uploaded_at
       FROM claim_proofs WHERE claim_id = $1 ORDER BY uploaded_at ASC`,
      [claim_id]
    );

    // Finder identity stays internal; the claimant only sees their own id
    // and never the id of the user who reviewed the claim.
    var publicClaim = { ...claim };
    delete publicClaim.finder_id;
    if (claim.claimant_id !== req.user.id && req.user.role !== 'admin') {
      delete publicClaim.claimant_id;
    } else if (claim.claimant_id === req.user.id && req.user.role !== 'admin') {
      delete publicClaim.reviewed_by;
    }

    return sendSuccess(res, { data: { ...publicClaim, proofs: proofs.rows } });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  submitClaim,
  getMyClaims,
  getReceivedClaims,
  getClaimById,
  uploadClaimProof,
  getClaimProofs,
  getClaimProofFile,
  updateClaimStatus,
  openDispute,
  confirmBkashPayment
};
