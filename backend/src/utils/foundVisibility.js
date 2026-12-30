const { query, withTransaction } = require('../config/db');
const cache = require('./cache');

const SETTING_KEY = 'found_item_visibility_days';
const DEFAULT_VISIBILITY_DAYS = 30;
const MAX_VISIBILITY_DAYS = 3650;

let setupPromise = null;

/**
 * Ensure the expires_at column and default platform_settings row exist.
 */
function ensureFoundVisibilitySetup() {
  if (!setupPromise) {
    setupPromise = (async () => {
      await query('ALTER TABLE found_items ADD COLUMN IF NOT EXISTS visibility_days INTEGER');
      await query('ALTER TABLE found_items ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ');
      await query('ALTER TABLE found_items ADD COLUMN IF NOT EXISTS private_verification_note TEXT');
      await query('ALTER TABLE found_items ADD COLUMN IF NOT EXISTS private_verification_doc_url TEXT');
      await query('ALTER TABLE found_items ADD COLUMN IF NOT EXISTS private_verification_doc_type VARCHAR(50)');
      await query('ALTER TABLE lost_reports ADD COLUMN IF NOT EXISTS admin_match_note TEXT');
      await query('ALTER TABLE lost_reports ADD COLUMN IF NOT EXISTS matched_found_item_id BIGINT REFERENCES found_items(id) ON DELETE SET NULL');
      await query('ALTER TABLE lost_reports ADD COLUMN IF NOT EXISTS matched_at TIMESTAMPTZ');
      await query("ALTER TABLE claims ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) NOT NULL DEFAULT 'not_requested'");
      await query('ALTER TABLE claims ADD COLUMN IF NOT EXISTS access_request_reason TEXT');
      await query('ALTER TABLE claims ADD COLUMN IF NOT EXISTS payment_amount NUMERIC(10,2)');
      await query('ALTER TABLE claims ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(120)');
      await query('ALTER TABLE claims ADD COLUMN IF NOT EXISTS payment_url TEXT');
      await query('ALTER TABLE claims ADD COLUMN IF NOT EXISTS payment_requested_at TIMESTAMPTZ');
      await query('ALTER TABLE claims ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ');
      await query(
        `INSERT INTO platform_settings (key, value, description)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (key) DO NOTHING`,
        [
          SETTING_KEY,
          JSON.stringify(DEFAULT_VISIBILITY_DAYS),
          'Days a found item remains visible in public catalogs before auto-archiving (0 = never expire)'
        ]
      );
      await query('CREATE INDEX IF NOT EXISTS idx_item_photos_found_primary ON item_photos (found_item_id, is_primary) WHERE found_item_id IS NOT NULL');
      await query('CREATE INDEX IF NOT EXISTS idx_item_photos_lost_primary ON item_photos (lost_report_id, is_primary) WHERE lost_report_id IS NOT NULL');
      await query('CREATE INDEX IF NOT EXISTS idx_found_items_status_created ON found_items (status, created_at DESC)');
      await query('CREATE INDEX IF NOT EXISTS idx_lost_reports_status_created ON lost_reports (status, created_at DESC)');
      await query('CREATE INDEX IF NOT EXISTS idx_chat_permissions_item_owner ON chat_permissions (found_item_id, owner_id)');
      await query('CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages (conversation_id, is_read, sender_id)');
      await query('CREATE INDEX IF NOT EXISTS idx_conversations_participants ON conversations (finder_id, owner_id)');
      await query('CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, is_read, created_at DESC)');
      await query('CREATE INDEX IF NOT EXISTS idx_claim_proofs_claim_id ON claim_proofs (claim_id)');
      await query('CREATE INDEX IF NOT EXISTS idx_disputes_claim_status ON disputes (claim_id, status)');
      await query('CREATE INDEX IF NOT EXISTS idx_location_requests_item_requester ON location_requests (found_item_id, requester_id, created_at DESC)');
      await query('CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC)');
    })().catch((err) => {
      setupPromise = null;
      throw err;
    });
  }
  return setupPromise;
}

function parseVisibilityDays(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return DEFAULT_VISIBILITY_DAYS;
  return Math.min(Math.floor(num), MAX_VISIBILITY_DAYS);
}

/**
 * Read the configured found-item public catalog visibility duration in days.
 */
async function getFoundVisibilityDays(client) {
  await ensureFoundVisibilitySetup();
  const run = client ? client.query.bind(client) : query;
  const res = await run(
    'SELECT value FROM platform_settings WHERE key = $1',
    [SETTING_KEY]
  );
  if (!res.rowCount) return DEFAULT_VISIBILITY_DAYS;
  return parseVisibilityDays(res.rows[0].value);
}

/**
 * Automatically archive active/matched found items whose visibility window has elapsed.
 */
async function archiveExpiredFoundItems() {
  await ensureFoundVisibilitySetup();
  const result = await query(
    `UPDATE found_items
     SET status = 'archived', updated_at = now()
     WHERE status IN ('active', 'matched')
       AND expires_at IS NOT NULL
       AND expires_at <= now()`
  );

  if (result.rowCount > 0) {
    cache.clear('items:');
    cache.clear('admin:');
  }

  return result.rowCount;
}

/**
 * Update the visibility duration (in days), recalculate active found items' expiry,
 * and immediately archive any that are now expired.
 */
async function setFoundVisibilityDays(days, adminId) {
  await ensureFoundVisibilitySetup();
  const cleanDays = Math.floor(Number(days));

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO platform_settings (key, value, description, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, $4, now())
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()`,
      [
        SETTING_KEY,
        JSON.stringify(cleanDays),
        'Days a found item remains visible in public catalogs before auto-archiving (0 = never expire)',
        adminId || null
      ]
    );

    if (cleanDays > 0) {
      await client.query(
        `UPDATE found_items
         SET visibility_days = $1,
             expires_at = created_at + make_interval(days => $1)
         WHERE status IN ('active', 'matched')`,
        [cleanDays]
      );
    } else {
      await client.query(
        `UPDATE found_items
         SET visibility_days = 0,
             expires_at = NULL
         WHERE status IN ('active', 'matched')`
      );
    }
  });

  const archivedCount = await archiveExpiredFoundItems();
  cache.clear('items:');
  cache.clear('admin:');

  return {
    found_item_visibility_days: cleanDays,
    archived_count: archivedCount
  };
}

/**
 * Set public catalog visibility duration (in days) for a single found item.
 * Setting days > 0 reactivates an expired/archived item and starts a fresh window from now.
 */
async function setFoundItemVisibilityDays(itemId, days) {
  await ensureFoundVisibilitySetup();
  const cleanDays = Math.floor(Number(days));

  const updated = await withTransaction(async (client) => {
    const currentRes = await client.query(
      'SELECT id, status FROM found_items WHERE id = $1 FOR UPDATE',
      [itemId]
    );
    if (!currentRes.rowCount) return null;

    const currentStatus = currentRes.rows[0].status;
    if (currentStatus === 'returned') {
      const err = new Error('A resolved found item cannot change catalog visibility');
      err.statusCode = 409;
      throw err;
    }

    const nextStatus = currentStatus === 'archived' && cleanDays > 0 ? 'active' : currentStatus;
    const result = await client.query(
      `UPDATE found_items
       SET visibility_days = $1,
           expires_at = CASE WHEN $1::int > 0 THEN now() + make_interval(days => $1::int) ELSE NULL END,
           status = $2,
           updated_at = now()
       WHERE id = $3
       RETURNING id, status, visibility_days, expires_at, updated_at`,
      [cleanDays, nextStatus, itemId]
    );
    return result.rows[0];
  });

  if (updated) {
    cache.clear('items:');
    cache.clear('admin:');
  }
  return updated;
}

module.exports = {
  SETTING_KEY,
  DEFAULT_VISIBILITY_DAYS,
  MAX_VISIBILITY_DAYS,
  ensureFoundVisibilitySetup,
  getFoundVisibilityDays,
  archiveExpiredFoundItems,
  setFoundVisibilityDays,
  setFoundItemVisibilityDays
};
