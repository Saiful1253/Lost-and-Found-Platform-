const { AppError } = require('../../middlewares/error.middleware');

const BKASH_CONFIG = {
  MERCHANT_NAME: 'LostLink Admin',
  MERCHANT_NUMBER: '01841156753',
  FIXED_AMOUNT: 500,
  SANDBOX_URL: 'https://merchantdemo.sandbox.bka.sh/',
  HELPLINE: '16247'
};

/**
 * Mark a pending ownership verification claim as awaiting bKash payment
 * and notify the item owner.
 */
async function requestBkashVerificationPayment(client, { claim, adminId, reviewNote }) {
  if (claim.payment_status === 'paid') {
    throw new AppError('Payment has already been completed for this claim', 409);
  }

  const amount = BKASH_CONFIG.FIXED_AMOUNT;
  const paymentUrl = BKASH_CONFIG.SANDBOX_URL;

  await client.query(
    `UPDATE claims
     SET payment_status = 'payment_requested',
         payment_amount = $1,
         payment_url = $2,
         payment_requested_at = now(),
         reviewed_by = $3,
         review_note = COALESCE($4, review_note),
         updated_at = now()
     WHERE id = $5`,
    [amount, paymentUrl, adminId, reviewNote || null, claim.id]
  );

  await client.query(
    `INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
     VALUES ($1, 'claim_verified', $2, $3, 'found_item', $4)`,
    [
      claim.claimant_id,
      'bKash Payment Required for Verification',
      `Your ownership details for "${claim.item_title}" were verified by Admin. Complete bKash payment (BDT ${amount}) to Admin bKash ${BKASH_CONFIG.MERCHANT_NUMBER} via ${paymentUrl} to unlock chat & location.`,
      claim.found_item_id
    ]
  );

  await client.query(
    `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details)
     VALUES ($1, 'ownership_verification_payment_requested', 'ownership_verification', $2, $3)`,
    [
      adminId,
      claim.id,
      JSON.stringify({
        payment_amount: amount,
        payment_url: paymentUrl,
        merchant_number: BKASH_CONFIG.MERCHANT_NUMBER,
        review_note: reviewNote || null
      })
    ]
  );

  return {
    claim_id: claim.id,
    status: 'pending',
    payment_status: 'payment_requested',
    payment_amount: amount,
    payment_url: paymentUrl,
    merchant_number: BKASH_CONFIG.MERCHANT_NUMBER
  };
}

/**
 * Confirm bKash payment for a claim, mark ownership verified, and unlock chat & location.
 */
async function completeBkashVerificationPayment(client, { claimId, ownerId, trxId }) {
  const claimRes = await client.query(
    `SELECT c.id, c.claimant_id, c.found_item_id, c.status, c.payment_status, fi.finder_id, fi.title AS item_title
     FROM claims c
     JOIN found_items fi ON fi.id = c.found_item_id
     WHERE c.id = $1
     FOR UPDATE OF c, fi`,
    [claimId]
  );
  if (claimRes.rowCount === 0) throw new AppError('Claim not found', 404);
  const claim = claimRes.rows[0];
  if (claim.claimant_id !== ownerId) {
    throw new AppError('You are not authorized to complete payment for this claim', 403);
  }
  if (claim.status !== 'pending' || claim.payment_status !== 'payment_requested') {
    throw new AppError('Payment is not currently requested for this claim', 409);
  }

  const updated = await client.query(
    `UPDATE claims
     SET status = 'verified',
         payment_status = 'paid',
         payment_amount = $1,
         payment_reference = $2,
         paid_at = now(),
         updated_at = now()
     WHERE id = $3
     RETURNING *`,
    [BKASH_CONFIG.FIXED_AMOUNT, trxId, claimId]
  );

  const chatPermissions = await client.query(
    `UPDATE chat_permissions
     SET status = 'approved', reviewed_at = now(), updated_at = now()
     WHERE found_item_id = $1 AND owner_id = $2 AND status = 'pending'
     RETURNING id, finder_id, owner_id, found_item_id`,
    [claim.found_item_id, claim.claimant_id]
  );
  for (const permission of chatPermissions.rows) {
    await client.query(
      `INSERT INTO conversations (permission_id, finder_id, owner_id, found_item_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (permission_id) DO NOTHING`,
      [permission.id, permission.finder_id, permission.owner_id, permission.found_item_id]
    );
  }

  await client.query(
    `UPDATE location_requests
     SET status = 'approved', reviewed_at = now(), updated_at = now()
     WHERE found_item_id = $1 AND requester_id = $2 AND status = 'pending'`,
    [claim.found_item_id, claim.claimant_id]
  );
  await client.query(
    `UPDATE found_items
     SET status = CASE WHEN status = 'active' THEN 'matched' ELSE status END,
         is_location_public = EXISTS (
           SELECT 1 FROM location_requests
           WHERE found_item_id = $1 AND status = 'approved'
         ),
         updated_at = now()
     WHERE id = $1`,
    [claim.found_item_id]
  );

  await client.query(
    `INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
     VALUES
       ($1, 'claim_verified', 'Verification Successful (bKash Paid)', $2, 'found_item', $3),
       ($4, 'claim_verified', 'Owner Claim Verified', $5, 'found_item', $3)`,
    [
      claim.claimant_id,
      `bKash payment (${trxId}) confirmed for "${claim.item_title}". Your verification is complete and chat/location access is unlocked.`,
      claim.found_item_id,
      claim.finder_id,
      `An item owner completed bKash verification for "${claim.item_title}".`
    ]
  );

  return updated.rows[0];
}

module.exports = {
  BKASH_CONFIG,
  requestBkashVerificationPayment,
  completeBkashVerificationPayment
};
