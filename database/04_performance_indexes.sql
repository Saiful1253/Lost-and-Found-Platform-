-- =====================================================================
-- LostLink - Performance indexes (fast API responses)
-- Safe to run repeatedly. Apply to an existing database with:
--   $env:PGPASSWORD='postgres'
--   $p="C:\Program Files\PostgreSQL\17\bin\psql.exe"
--   & $p -h localhost -U postgres -d lostlink_db -f 04_performance_indexes.sql
-- =====================================================================

-- Listing queries fetch the primary photo with a correlated subquery on every
-- row. These two indexes turn that into an index lookup instead of a scan.
CREATE INDEX IF NOT EXISTS idx_item_photos_found_primary
  ON item_photos (found_item_id, is_primary) WHERE found_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_item_photos_lost_primary
  ON item_photos (lost_report_id, is_primary) WHERE lost_report_id IS NOT NULL;

-- Catalog text search uses ILIKE '%term%' on these columns. The existing
-- combined title+description trigram index is not used by those predicates.
CREATE INDEX IF NOT EXISTS idx_found_items_title_trgm
  ON found_items USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_found_items_location_trgm
  ON found_items USING gin (location_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_lost_reports_title_trgm
  ON lost_reports USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_lost_reports_desc_trgm
  ON lost_reports USING gin (description gin_trgm_ops);

-- Newest-first listing ordering (the default sort on all catalogs).
CREATE INDEX IF NOT EXISTS idx_found_items_status_created
  ON found_items (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lost_reports_status_created
  ON lost_reports (status, created_at DESC);

-- Per-item detail and conversation lookups.
CREATE INDEX IF NOT EXISTS idx_chat_permissions_item_owner
  ON chat_permissions (found_item_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_messages_unread
  ON messages (conversation_id, is_read, sender_id);
CREATE INDEX IF NOT EXISTS idx_conversations_participants
  ON conversations (finder_id, owner_id);

-- Notifications, claims, proofs, disputes, location requests & audit logs.
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claim_proofs_claim_id
  ON claim_proofs (claim_id);
CREATE INDEX IF NOT EXISTS idx_disputes_claim_status
  ON disputes (claim_id, status);
CREATE INDEX IF NOT EXISTS idx_location_requests_item_requester
  ON location_requests (found_item_id, requester_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON audit_logs (created_at DESC);
