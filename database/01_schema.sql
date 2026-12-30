-- =====================================================================
-- LostLink - PostgreSQL Schema
-- Covers: DFD L1/L2 (D1-D6), functional + non-functional requirements
-- PostgreSQL 17
-- =====================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- password hashing (bcrypt)
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- fast text search on titles

-- ---------------------------------------------------------------------
-- ENUMS
-- ---------------------------------------------------------------------
CREATE TYPE user_role        AS ENUM ('admin', 'finder', 'item_owner');
CREATE TYPE listing_status   AS ENUM ('draft', 'active', 'matched', 'returned', 'recovered', 'archived', 'removed');
CREATE TYPE approval_status  AS ENUM ('pending', 'approved', 'rejected', 'expired');
CREATE TYPE claim_status     AS ENUM ('pending', 'verified', 'rejected', 'disputed', 'withdrawn');
CREATE TYPE moderation_status AS ENUM ('pending', 'reviewed', 'actioned', 'dismissed');
CREATE TYPE conversation_status AS ENUM ('open', 'closed');
CREATE TYPE target_type      AS ENUM ('found_item', 'lost_report', 'message');
CREATE TYPE notification_type AS ENUM (
  'claim_submitted', 'claim_verified', 'claim_rejected', 'dispute_opened',
  'new_message', 'chat_permission', 'location_permission',
  'report_update', 'post_status', 'system'
);

-- ---------------------------------------------------------------------
-- D1 : User & Category
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id             BIGSERIAL PRIMARY KEY,
  full_name      VARCHAR(120) NOT NULL,
  email          VARCHAR(255) NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  phone          VARCHAR(30),
  role           user_role NOT NULL DEFAULT 'finder',
  avatar_url     TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  is_verified    BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_email_format CHECK (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')
);
COMMENT ON COLUMN users.password_hash IS 'bcrypt/argon2 hash only - never store plaintext (NFR: Security)';

CREATE TABLE IF NOT EXISTS categories (
  id           SERIAL PRIMARY KEY,
  parent_id    INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name         VARCHAR(100) NOT NULL UNIQUE,
  slug         VARCHAR(120) NOT NULL UNIQUE,
  description  TEXT,
  icon_url     TEXT,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- D2 : Found_Item & Lost_Report
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS found_items (
  id                BIGSERIAL PRIMARY KEY,
  finder_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id       INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  title             VARCHAR(180) NOT NULL,
  description       TEXT,
  private_verification_note TEXT,
  private_verification_doc_url TEXT,
  private_verification_doc_type VARCHAR(50),
  date_found        DATE NOT NULL DEFAULT CURRENT_DATE,
  location_text     VARCHAR(255),
  latitude          NUMERIC(10,7),
  longitude         NUMERIC(10,7),
  status            listing_status NOT NULL DEFAULT 'active',
  is_location_public BOOLEAN NOT NULL DEFAULT FALSE, -- admin reveals after location request approval
  visibility_days   INTEGER,
  expires_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT found_items_lat CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT found_items_lng CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180)
);

CREATE TABLE IF NOT EXISTS lost_reports (
  id             BIGSERIAL PRIMARY KEY,
  owner_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id    INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  title          VARCHAR(180) NOT NULL,
  description    TEXT,
  date_lost      DATE NOT NULL DEFAULT CURRENT_DATE,
  location_text  VARCHAR(255),
  latitude       NUMERIC(10,7),
  longitude      NUMERIC(10,7),
  status         listing_status NOT NULL DEFAULT 'active',
  admin_match_note TEXT,
  matched_found_item_id BIGINT REFERENCES found_items(id) ON DELETE SET NULL,
  matched_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT lost_reports_lat CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT lost_reports_lng CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180)
);

CREATE TABLE IF NOT EXISTS item_photos (
  id             BIGSERIAL PRIMARY KEY,
  found_item_id  BIGINT REFERENCES found_items(id) ON DELETE CASCADE,
  lost_report_id BIGINT REFERENCES lost_reports(id) ON DELETE CASCADE,
  photo_url      TEXT NOT NULL,
  caption        VARCHAR(255),
  is_primary     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT item_photos_one_parent CHECK (
    (found_item_id IS NOT NULL) <> (lost_report_id IS NOT NULL)
  )
);

-- ---------------------------------------------------------------------
-- D3 : Location_Request
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS location_requests (
  id             BIGSERIAL PRIMARY KEY,
  found_item_id  BIGINT NOT NULL REFERENCES found_items(id) ON DELETE CASCADE,
  requester_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason         TEXT,
  status         approval_status NOT NULL DEFAULT 'pending',
  reviewed_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at    TIMESTAMPTZ,
  review_note    TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT location_requests_unique_pending UNIQUE (found_item_id, requester_id)
);

-- ---------------------------------------------------------------------
-- D4 : Claim & Report
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS claims (
  id             BIGSERIAL PRIMARY KEY,
  found_item_id  BIGINT NOT NULL REFERENCES found_items(id) ON DELETE CASCADE,
  claimant_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  statement      TEXT NOT NULL,
  access_request_reason TEXT,
  status         claim_status NOT NULL DEFAULT 'pending',
  payment_status VARCHAR(30) NOT NULL DEFAULT 'not_requested',
  payment_amount NUMERIC(10,2),
  payment_reference VARCHAR(120),
  payment_url    TEXT,
  payment_requested_at TIMESTAMPTZ,
  paid_at        TIMESTAMPTZ,
  reviewed_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at    TIMESTAMPTZ,
  review_note    TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT claims_one_per_item_owner UNIQUE (found_item_id, claimant_id)
);

CREATE TABLE IF NOT EXISTS claim_proofs (
  id           BIGSERIAL PRIMARY KEY,
  claim_id     BIGINT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  file_url     TEXT NOT NULL,
  file_type    VARCHAR(50),
  description  VARCHAR(255),
  uploaded_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS disputes (
  id             BIGSERIAL PRIMARY KEY,
  claim_id       BIGINT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  raised_by      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason         TEXT NOT NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolved_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at    TIMESTAMPTZ,
  resolution_note TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS listing_reports (
  id           BIGSERIAL PRIMARY KEY,
  reporter_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type  target_type NOT NULL,
  target_id    BIGINT NOT NULL,
  reason       VARCHAR(100) NOT NULL,
  details      TEXT,
  status       moderation_status NOT NULL DEFAULT 'pending',
  handled_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  handled_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- D5 : Chat & Message (admin-approved only)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_permissions (
  id            BIGSERIAL PRIMARY KEY,
  finder_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  found_item_id BIGINT REFERENCES found_items(id) ON DELETE CASCADE,
  requested_by  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        approval_status NOT NULL DEFAULT 'pending',
  reviewed_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  review_note   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chat_permissions_distinct_users CHECK (finder_id <> owner_id),
  CONSTRAINT chat_permissions_unique UNIQUE (finder_id, owner_id, found_item_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id            BIGSERIAL PRIMARY KEY,
  permission_id BIGINT NOT NULL UNIQUE REFERENCES chat_permissions(id) ON DELETE CASCADE,
  finder_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  found_item_id BIGINT REFERENCES found_items(id) ON DELETE SET NULL,
  status        conversation_status NOT NULL DEFAULT 'open',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id              BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body            TEXT NOT NULL CHECK (length(btrim(body)) > 0),
  is_read         BOOLEAN NOT NULL DEFAULT FALSE,
  is_reported     BOOLEAN NOT NULL DEFAULT FALSE,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at         TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS message_reports (
  id          BIGSERIAL PRIMARY KEY,
  message_id  BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  reporter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      VARCHAR(100) NOT NULL,
  details     TEXT,
  status      moderation_status NOT NULL DEFAULT 'pending',
  handled_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  handled_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- D6 : Notification
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id                BIGSERIAL PRIMARY KEY,
  user_id           BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type              notification_type NOT NULL,
  title             VARCHAR(180) NOT NULL,
  body              TEXT,
  related_type      target_type,
  related_id        BIGINT,
  is_read           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Admin / platform / AI chatbot
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id          BIGSERIAL PRIMARY KEY,
  admin_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action      VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id   BIGINT,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS platform_settings (
  key         VARCHAR(100) PRIMARY KEY,
  value       JSONB NOT NULL,
  description TEXT,
  updated_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chatbot_sessions (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT REFERENCES users(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS chatbot_messages (
  id         BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES chatbot_sessions(id) ON DELETE CASCADE,
  sender     VARCHAR(10) NOT NULL CHECK (sender IN ('user', 'bot')),
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Indexes (NFR: Performance - search < 2s, 500 concurrent users)
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_users_role_active        ON users (role, is_active);
CREATE INDEX IF NOT EXISTS idx_found_items_search       ON found_items USING gin ((title || ' ' || coalesce(description,'')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_found_items_filters      ON found_items (status, category_id, date_found DESC);
CREATE INDEX IF NOT EXISTS idx_found_items_finder       ON found_items (finder_id);
CREATE INDEX IF NOT EXISTS idx_found_items_location     ON found_items (latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_lost_reports_search      ON lost_reports USING gin ((title || ' ' || coalesce(description,'')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_lost_reports_filters     ON lost_reports (status, category_id, date_lost DESC);
CREATE INDEX IF NOT EXISTS idx_lost_reports_owner       ON lost_reports (owner_id);
CREATE INDEX IF NOT EXISTS idx_location_requests_status ON location_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_location_requests_requester ON location_requests (requester_id);
CREATE INDEX IF NOT EXISTS idx_claims_item              ON claims (found_item_id);
CREATE INDEX IF NOT EXISTS idx_claims_claimant          ON claims (claimant_id);
CREATE INDEX IF NOT EXISTS idx_claims_status            ON claims (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_disputes_status          ON disputes (status);
CREATE INDEX IF NOT EXISTS idx_listing_reports_status   ON listing_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_permissions_status  ON chat_permissions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conversation    ON messages (conversation_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_message_reports_status   ON message_reports (status);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created       ON audit_logs (created_at DESC);

-- Fast primary-photo lookups used by every listing query
CREATE INDEX IF NOT EXISTS idx_item_photos_found_primary  ON item_photos (found_item_id, is_primary) WHERE found_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_item_photos_lost_primary   ON item_photos (lost_report_id, is_primary) WHERE lost_report_id IS NOT NULL;
-- Trigram indexes for ILIKE '%term%' catalog searches
CREATE INDEX IF NOT EXISTS idx_found_items_title_trgm     ON found_items USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_found_items_location_trgm  ON found_items USING gin (location_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_lost_reports_title_trgm    ON lost_reports USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_lost_reports_desc_trgm     ON lost_reports USING gin (description gin_trgm_ops);
-- Newest-first catalog ordering
CREATE INDEX IF NOT EXISTS idx_found_items_status_created ON found_items (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lost_reports_status_created ON lost_reports (status, created_at DESC);
-- Item detail, chat and conversation lookups
CREATE INDEX IF NOT EXISTS idx_chat_permissions_item_owner ON chat_permissions (found_item_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_messages_unread             ON messages (conversation_id, is_read, sender_id);
CREATE INDEX IF NOT EXISTS idx_conversations_participants  ON conversations (finder_id, owner_id);

-- ---------------------------------------------------------------------
-- Triggers: updated_at, chat participant validation, notifications
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated ON users;
CREATE TRIGGER trg_users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_categories_updated ON categories;
CREATE TRIGGER trg_categories_updated BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_found_items_updated ON found_items;
CREATE TRIGGER trg_found_items_updated BEFORE UPDATE ON found_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_lost_reports_updated ON lost_reports;
CREATE TRIGGER trg_lost_reports_updated BEFORE UPDATE ON lost_reports FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_location_requests_updated ON location_requests;
CREATE TRIGGER trg_location_requests_updated BEFORE UPDATE ON location_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_claims_updated ON claims;
CREATE TRIGGER trg_claims_updated BEFORE UPDATE ON claims FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_chat_permissions_updated ON chat_permissions;
CREATE TRIGGER trg_chat_permissions_updated BEFORE UPDATE ON chat_permissions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_conversations_updated ON conversations;
CREATE TRIGGER trg_conversations_updated BEFORE UPDATE ON conversations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Only the two approved participants may write a message
CREATE OR REPLACE FUNCTION validate_message_sender() RETURNS trigger AS $$
DECLARE c conversations%ROWTYPE;
BEGIN
  SELECT * INTO c FROM conversations WHERE id = NEW.conversation_id;
  IF NEW.sender_id NOT IN (c.finder_id, c.owner_id) THEN
    RAISE EXCEPTION 'Sender is not a participant of this conversation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_validate_message_sender ON messages;
CREATE TRIGGER trg_validate_message_sender BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION validate_message_sender();

CREATE OR REPLACE FUNCTION notify_new_message() RETURNS trigger AS $$
DECLARE c conversations%ROWTYPE; recipient BIGINT;
BEGIN
  SELECT * INTO c FROM conversations WHERE id = NEW.conversation_id;
  recipient := CASE WHEN NEW.sender_id = c.finder_id THEN c.owner_id ELSE c.finder_id END;
  INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
  VALUES (recipient, 'new_message', 'New message', left(NEW.body, 140), 'found_item', c.found_item_id);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_notify_new_message ON messages;
CREATE TRIGGER trg_notify_new_message AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION notify_new_message();

CREATE OR REPLACE FUNCTION notify_claim_decision() RETURNS trigger AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('verified','rejected','disputed') THEN
    INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
    VALUES (NEW.claimant_id,
            (CASE NEW.status WHEN 'verified' THEN 'claim_verified' WHEN 'rejected' THEN 'claim_rejected' ELSE 'dispute_opened' END)::notification_type,
            'Claim update', 'Your claim is now ' || NEW.status, 'found_item', NEW.found_item_id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_notify_claim_decision ON claims;
CREATE TRIGGER trg_notify_claim_decision AFTER UPDATE ON claims FOR EACH ROW EXECUTE FUNCTION notify_claim_decision();

CREATE OR REPLACE FUNCTION notify_permission_decision() RETURNS trigger AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('approved','rejected') THEN
    INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
    VALUES (NEW.requested_by, 'chat_permission', 'Chat permission ' || NEW.status,
            'Your request was ' || NEW.status, 'found_item', NEW.found_item_id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_notify_chat_permission ON chat_permissions;
CREATE TRIGGER trg_notify_chat_permission AFTER UPDATE ON chat_permissions FOR EACH ROW EXECUTE FUNCTION notify_permission_decision();

-- Revealing a location also marks the found item's location public
CREATE OR REPLACE FUNCTION apply_location_approval() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
    UPDATE found_items SET is_location_public = TRUE WHERE id = NEW.found_item_id;
    INSERT INTO notifications (user_id, type, title, body, related_type, related_id)
    VALUES (NEW.requester_id, 'location_permission', 'Location approved',
            'You can now view the item location', 'found_item', NEW.found_item_id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_apply_location_approval ON location_requests;
CREATE TRIGGER trg_apply_location_approval AFTER UPDATE ON location_requests FOR EACH ROW EXECUTE FUNCTION apply_location_approval();

-- ---------------------------------------------------------------------
-- Views: privacy + admin reporting
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_public_found_items AS
SELECT fi.id, fi.title, fi.description, fi.date_found,
       c.name AS category, fi.status, fi.created_at,
       CASE WHEN fi.is_location_public THEN fi.location_text ELSE 'Hidden - request access' END AS location_text,
       CASE WHEN fi.is_location_public THEN fi.latitude END AS latitude,
       CASE WHEN fi.is_location_public THEN fi.longitude END AS longitude
FROM found_items fi
LEFT JOIN categories c ON c.id = fi.category_id
WHERE fi.status IN ('active', 'matched');

CREATE OR REPLACE VIEW v_admin_pending_cases AS
SELECT 'claim' AS case_type, id, status::text AS status, created_at, found_item_id AS item_id, claimant_id AS user_id FROM claims WHERE status IN ('pending','disputed')
UNION ALL
SELECT 'location_request', id, status::text, created_at, found_item_id, requester_id FROM location_requests WHERE status = 'pending'
UNION ALL
SELECT 'chat_permission', id, status::text, created_at, found_item_id, requested_by FROM chat_permissions WHERE status = 'pending'
UNION ALL
SELECT 'listing_report', id, status::text, created_at, target_id, reporter_id FROM listing_reports WHERE status = 'pending'
UNION ALL
SELECT 'message_report', id, status::text, created_at, message_id, reporter_id FROM message_reports WHERE status = 'pending'
UNION ALL
SELECT 'dispute', id, status, created_at, claim_id, raised_by FROM disputes WHERE status = 'open';

