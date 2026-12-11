# LostLink – Requirements Audit

Audit date: 2026-12-11
Scope: `backend/`, `admin/`, `finder/`, `item_owner/`, `database/`

Legend: **Implemented** = code exists and covers the requirement · **Partial** = some parts exist but key pieces are missing · **Missing** = no working implementation.

## Overall verdict

- **Database design: strong.** The schema covers users, categories, found items, lost reports, photos, location requests, claims, proofs, disputes, listing/message reports, chat permissions, conversations, messages, notifications, audit logs, platform settings and chatbot tables.
- **Backend API: broad but incomplete.** Auth, items, claims, chat, notifications and many admin reads exist. Several approval/moderation, edit/delete, chatbot and settings endpoints do not.
- **Admin panel: usable for monitoring and some moderation.** It can list data and approve/reject location and chat requests and claims. It cannot block users, edit/delete categories, action reports/disputes, or view proofs/messages.
- **Finder and Item Owner frontends: not built.** `finder/` and `item_owner/` are empty folders, so all end-user requirements currently have **no UI** even where the API exists.
- **Map:** coordinates were stored in the database but no map UI existed. A Leaflet/OpenStreetMap admin page and backend map endpoint were added in this change (see bottom).

---

## Admin functional requirements

| Requirement | Status | Evidence / gap |
|---|---|---|
| Log in securely | Implemented | `auth.controller.js` uses bcrypt + JWT; `admin/index.html` login page; role checked by `auth.middleware.js` and `admin-common.js`. |
| See all registered users and manage Finder/Item Owner accounts (block/delete) | Partial | `GET /admin/users` + `admin/users.html` list users. No block/deactivate or delete endpoint/button (`is_active` exists but is never updated by admin). |
| See all lost and found reports; approve/reject/remove fake ones | Partial | `GET /admin/found-items`, `GET /admin/lost-reports` + pages exist. No admin endpoint to change item status (approve/reject/remove) or delete posts. |
| Add, edit and remove item categories | Partial | Add + list only (`POST/GET /categories`, `admin/categories.html`). No update/delete endpoint or UI. |
| Check ownership claims and solve disputes | Partial | `GET /admin/claims`, `PATCH /claims/:id/status` (admin or finder), `admin/claims.html`, `POST /claims/:id/dispute`. Disputes can be opened but there is no resolve-dispute endpoint/UI, and admin cannot open the uploaded proof files (only `proof_count`). |
| Read private messages only when a user reports abuse or there is a dispute | Missing | No admin endpoint to view a conversation/messages or a reported message. `message_reports` rows appear in the pending queue as “Review only”. |
| Handle listings reported as fake/inappropriate | Partial | `POST /reports` creates `listing_reports`; pending queue shows them, but there is no action/dismiss endpoint and no automatic removal of the listing. |
| Keep track of pending and resolved cases | Partial | Pending queue is built from `v_admin_pending_cases` / `GET /admin/pending-cases`. No resolved-case history or resolution tracking for reports/disputes. |
| See dashboard statistics and reports | Partial | `GET /admin/summary` + `admin/overview.html` show counts. No report export or time-series reporting. |
| Manage chatbot and platform settings | Missing | `platform_settings` and `chatbot_settings` tables exist, but there are no general settings or chatbot APIs/UI. |
| Keep Finder details and found location hidden from Item Owners | Implemented (backend) | `v_public_found_items` masks `location_text`/coordinates until `is_location_public` is true and does not expose finder identity. |
| Review location requests; show location only after approval | Implemented (backend) | `POST /items/:id/request-location`; `PATCH /admin/location-requests/:id`; DB trigger `apply_location_approval` sets `is_location_public`. UI for end users is missing, admin queue exists. |

---

## Finder functional requirements

| Requirement | Status | Evidence / gap |
|---|---|---|
| Create account, log in, edit profile | Partial | API complete (`/auth/*`, `/users/profile`, avatar). `finder/` UI is empty. |
| Post found item with photos, name, category, description, date, place | Partial | `POST /items/found` supports one photo upload. No multi-photo support; no finder UI. |
| Choose the found place on a map | Missing | API accepts `latitude`/`longitude`, but there is no map picker anywhere. |
| Edit or delete own posts | Missing | No `PUT/DELETE /items/found/:id`. |
| See claims on their items and check proof | Missing | No endpoint that lists claims for the finder’s own items; no endpoint to read claim proofs. |
| Chat privately after admin permission | Partial | Permission + conversation + message APIs exist, approval gate enforced. No finder UI. |
| Get notifications about messages and claim updates | Partial | DB triggers create notifications; `GET /notifications` and mark-read exist. No finder UI. |
| Check status of posts | Partial | `found_items.status` exists; no endpoint/UI to change it. |
| Mark item as returned | Missing | No status-update endpoint (`returned` exists only as an enum value). |
| See old posts and claim history | Partial | `GET /claims/my` exists; no “my found items” endpoint. No UI. |
| Ask the AI chatbot for help | Missing | Chatbot tables only; no API and no UI. |

---

## Item Owner functional requirements

| Requirement | Status | Evidence / gap |
|---|---|---|
| Create account, log in, edit profile | Partial | API complete; `item_owner/` UI is empty. |
| Post lost item with photos, name, category, description, date, place | Partial | `POST /items/lost` supports one photo. No owner UI. |
| Choose the lost place on a map | Missing | Coordinates accepted only through the API; no map picker. |
| Search found items by name, category, location and date | Partial | `GET /items/found` supports text (`title/description`) and `category_id` only. No location/date filters, no UI. |
| Open a found item and see details | Partial | List endpoint exists; no dedicated detail endpoint; no UI. |
| Send a claim with proof | Partial | `POST /claims` + `POST /claims/:id/proofs` exist. No owner UI. |
| Chat privately after admin permission | Partial | Same chat APIs as finder; no owner UI. |
| Get notifications about messages and claim updates | Partial | Backend yes; no owner UI. |
| Track lost reports and claim status | Partial | `GET /claims/my` for claims; no “my lost reports” endpoint. No UI. |
| Edit or delete own lost reports | Missing | No `PUT/DELETE /items/lost/:id`. |
| Report fake or suspicious listings | Partial | `POST /reports` exists; no owner UI. |
| Mark item as recovered | Missing | No status-update endpoint. |
| See old reports and claim history | Partial | Claim history only; no lost-report history endpoint. No UI. |
| Ask the AI chatbot | Missing | No implementation. |
| See found post but not finder details/location | Implemented (backend) | Public view excludes finder identity and hides coordinates/location text until approved. |
| Ask admin for permission to see location | Partial | `POST /items/:id/request-location` exists; no owner UI. |

---

## Non-functional requirements

| Requirement | Status | Evidence / gap |
|---|---|---|
| Security: hashed passwords, secure login, role-based pages, protected chats/proofs | Partial | bcrypt hashing, JWT, `authenticate`/`authorize`, Helmet, CORS, parameterized SQL, upload MIME filter. Gaps: JWT falls back to `'secret'` when env is missing, no rate limiting, no email verification, no HTTPS enforcement, admin token stored in `localStorage`. |
| Performance: pages ≈3s, search <2s, ~500 concurrent users | Partial | GIN/trigram and filter indexes, connection pool (`max: 20`) exist. No load testing or query benchmarks; target is unverified. |
| Usability: simple design, easy first-time posting | Partial | Admin UI is clear and responsive. Finder/owner flows have no UI yet. |
| Reliability: correct saving, ownership checks, consistent records | Partial | FKs, item-creation transactions, chat-permission transaction, message-sender trigger. Claim status and dispute updates are not transactional/guarded; no state-machine rules. |
| Availability ≈99.5%/month | Missing | Only a `/health` endpoint. No deployment, monitoring, restart policy or uptime evidence. |
| Maintainability: clean code and DB, safe future additions | Partial | Modular backend and normalised schema. No automated tests; README status is out of date with actual gaps. |
| Compatibility: Chrome/Firefox/Edge, desktop/tablet/mobile | Partial | Admin CSS has responsive breakpoints. User frontends absent; no browser test evidence. |
| Backup and recovery: daily backup, restorable data | Missing | `backup_enabled` setting exists, but no backup script, scheduler, retention or restore procedure. |
| AI chatbot: useful answers, explains platform, replies in seconds | Missing | `chatbot_settings`/`chatbot_sessions`/`chatbot_messages` tables only. No AI service, API or UI. |
| Map: clear locations and accurate place selection | Partial → Improved | Lat/lng columns + constraints exist. An admin Leaflet/OpenStreetMap display was added (no API key). Finder/owner map picker and public map display still missing. |

---

## Highest-priority gaps (suggested next order)

1. Build the **Finder** and **Item Owner** frontends (or at minimum the post/claim/location/chat flows).
2. Add item lifecycle APIs + UI: edit/delete own post, mark `returned`/`recovered`, admin approve/reject/remove.
3. Add claim listing for finders, proof viewing for finder/admin, and dispute resolution.
4. Add admin user block/delete and category edit/delete.
5. Add report/message moderation actions and admin conversation review (only for reports/disputes).
6. Add platform/chatbot settings APIs + UI and the AI chatbot itself.
7. Add map picking and public location display for finder/owner pages.
8. Add automated tests, load testing, deployment/monitoring and DB backup/restore scripts.
9. Harden security: require `JWT_SECRET`, add rate limiting and email verification.

---

## Map addition (admin + backend, Leaflet)

Added:

- Backend `GET /api/v1/admin/map-points` – all found/lost reports that have coordinates, with reporter, category, date, status and location visibility.
- Admin `map.html` + `js/map.js` + `css/map.css` – Leaflet map using OpenStreetMap tiles, with blue found markers, orange lost markers, filters, popups and a clickable “Mapped Reports” table.
- “Map” link added to every admin sidebar.

No external map API key or billing account is required. The map needs an internet connection to load Leaflet from the CDN and OpenStreetMap tiles.
