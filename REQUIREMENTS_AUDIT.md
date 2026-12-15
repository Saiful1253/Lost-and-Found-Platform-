# LostLink â€“ Requirements Audit

Audit date: 2026-12-14
Scope: `backend/`, `admin/`, `finder/`, `item_owner/`, `database/`

Legend: **Implemented** = code exists and covers the requirement Â· **Partial** = some parts exist but key pieces are missing Â· **Missing** = no working implementation.

## Overall verdict

- **Database design: strong.** The schema covers users, categories, found items, lost reports, photos, location requests, claims, proofs, disputes, listing/message reports, chat permissions, conversations, messages, notifications, audit logs, platform settings and chatbot tables.
- **Backend API: broad but incomplete.** Auth, items, claims, chat, notifications and many admin reads exist. Several approval/moderation, edit/delete, chatbot and settings endpoints do not.
- **Admin panel: usable for monitoring and some moderation.** It can list data and approve/reject location and chat requests and claims. It cannot block users, edit/delete categories, action reports/disputes, or view proofs/messages.
- **Finder and Item Owner frontends: built through Phase 3.** `finder/` (5501) and `item_owner/` (5502) now have a public-first catalog with area/date/sort filters, auth pages, dashboards, profiles, notifications, post forms with a Leaflet map picker, my-posts management, and a gated detail page with claim, chat request, location request and report actions. Claims inbox and chat conversation pages are still pending.
- **Map:** Leaflet/OpenStreetMap is now used in the admin map and in both post forms (no API key). Exact coordinates still stay off the public/owner pages until an admin approves a location request.

---

## Admin functional requirements

| Requirement | Status | Evidence / gap |
|---|---|---|
| Log in securely | Implemented | `auth.controller.js` uses bcrypt + JWT; `admin/index.html` login page; role checked by `auth.middleware.js` and `admin-common.js`. |
| See all registered users and manage Finder/Item Owner accounts (block/delete) | Partial | `GET /admin/users` + `admin/users.html` list users. No block/deactivate or delete endpoint/button (`is_active` exists but is never updated by admin). |
| See all lost and found reports; approve/reject/remove fake ones | Partial | `GET /admin/found-items`, `GET /admin/lost-reports` + pages exist. No admin endpoint to change item status (approve/reject/remove) or delete posts. |
| Add, edit and remove item categories | Partial | Add + list only (`POST/GET /categories`, `admin/categories.html`). No update/delete endpoint or UI. |
| Check ownership claims and solve disputes | Partial | `GET /admin/claims`, `PATCH /claims/:id/status` (admin or finder), `admin/claims.html`, `POST /claims/:id/dispute`. Disputes can be opened but there is no resolve-dispute endpoint/UI, and admin cannot open the uploaded proof files (only `proof_count`). |
| Read private messages only when a user reports abuse or there is a dispute | Missing | No admin endpoint to view a conversation/messages or a reported message. `message_reports` rows appear in the pending queue as â€œReview onlyâ€. |
| Handle listings reported as fake/inappropriate | Partial | `POST /reports` creates `listing_reports`; pending queue shows them, but there is no action/dismiss endpoint and no automatic removal of the listing. |
| Keep track of pending and resolved cases | Partial | Pending queue is built from `v_admin_pending_cases` / `GET /admin/pending-cases`. No resolved-case history or resolution tracking for reports/disputes. |
| See dashboard statistics and reports | Partial | `GET /admin/summary` + `admin/overview.html` show counts. No report export or time-series reporting. |
| Manage chatbot and platform settings | Missing | `platform_settings` and `chatbot_settings` tables exist, but there are no general settings or chatbot APIs/UI. |
| Keep Finder details and found location hidden from Item Owners | Implemented (backend) | `v_public_found_items` masks `location_text`/coordinates until `is_location_public` is true and does not expose finder identity. |
| Review location requests; show location only after approval | Implemented (backend + owner UI) | `POST /items/:id/request-location`; `PATCH /admin/location-requests/:id`; DB trigger `apply_location_approval` sets `is_location_public`. Item owners can submit a request from `item-detail.html` and see the area once approved; admin queue exists. |

---

## Finder functional requirements

| Requirement | Status | Evidence / gap |
|---|---|---|
| Create account, log in, edit profile | Implemented | Auth + profile API and the finder UI (`signin`, `signup`, `forgot/reset`, `profile`) are wired together. |
| Post found item with photos, name, category, description, date, place | Implemented (one photo) | `POST /items/found` + `post-found.html` with photo preview and map pin. Multi-photo is still a future enhancement. |
| Choose the found place on a map | Implemented | `post-found.html` Leaflet/OpenStreetMap picker writes `latitude`/`longitude`; â€œUse my locationâ€ supported. |
| Edit or delete own posts | Implemented | `PUT/DELETE /items/found/:id` + `found-items.html` actions (blocked after a verified claim). |
| See claims on their items and check proof | Missing | No endpoint that lists claims for the finderâ€™s own items; no endpoint to read claim proofs; no claims inbox page. |
| Chat privately after admin permission | Partial | Permission + conversation + message APIs exist, approval gate enforced, and owners can request chat from item detail. Chat conversation UI is not built yet. |
| Get notifications about messages and claim updates | Implemented | DB triggers create notifications; `GET /notifications`, mark-read, read-all + `notifications.html`. |
| Check status of posts | Implemented | Status pills on `found-items.html` and the item detail page. |
| Mark item as returned | Implemented | `PATCH /items/found/:id/status` (`active|matched â†’ returned`) + â€œMark returnedâ€ action. |
| See old posts and claim history | Partial | `GET /items/found/mine` + `found-items.html` cover posts; finder-side claim history is still pending. |
| Ask the AI chatbot for help | Missing | Chatbot tables only; no API and no UI. |

---

## Item Owner functional requirements

| Requirement | Status | Evidence / gap |
|---|---|---|
| Create account, log in, edit profile | Implemented | Auth + profile API and the owner UI (`signin`, `signup`, `forgot/reset`, `profile`) are wired together. |
| Post lost item with photos, name, category, description, date, place | Implemented (one photo) | `POST /items/lost` + `post-lost.html` with photo preview and map pin. |
| Choose the lost place on a map | Implemented | `post-lost.html` Leaflet/OpenStreetMap picker writes `latitude`/`longitude`; â€œUse my locationâ€ supported. |
| Search found items by name, category, location and date | Implemented | Public catalog supports text, category, area (`location`), `date_from`/`date_to` and allow-listed sort in both panels; filters sync to the URL. |
| Open a found item and see details | Implemented | Gated `GET /items/found/:id` + `item-detail.html`; guests are redirected to sign in/up. |
| Send a claim with proof | Implemented | `POST /claims` + claim form on `item-detail.html`; owner `claims.html` supports extra proof upload (image/PDF), status, review note and dispute. |
| Chat privately after admin permission | Partial | Owner can request chat from `item-detail.html`; the finder id is derived server-side, admin approval creates the conversation and the detail page shows pending/approved/declined state. Conversation UI is still pending (Phase 5). |
| Get notifications about messages and claim updates | Implemented | `notifications.html` with mark-read and read-all. |
| Track lost reports and claim status | Implemented | `lost-reports.html` + dashboard counts work; item detail shows the caller's claim state; `claims.html` lists owner claims with proof upload, status, review note and dispute. |
| Edit or delete own lost reports | Implemented | `PUT/DELETE /items/lost/:id` + `lost-reports.html` actions. |
| Report fake or suspicious listings | Implemented | â€œReport listingâ€ form on `item-detail.html` â†’ `POST /reports`. |
| Mark item as recovered | Implemented | `PATCH /items/lost/:id/status` + â€œMark recoveredâ€ action. |
| See old reports and claim history | Partial | `lost-reports.html` covers report history; per-claim history UI is still pending. |
| Ask the AI chatbot | Missing | No implementation. |
| See found post but not finder details/location | Implemented | Backend masks finder identity and unapproved location; the detail page shows only â€œReported by a Finderâ€ and a masked area. |
| Ask admin for permission to see location | Implemented | â€œRequest exact locationâ€ on `item-detail.html` â†’ `POST /items/:id/request-location`. |

---

## Non-functional requirements

| Requirement | Status | Evidence / gap |
|---|---|---|
| Security: hashed passwords, secure login, role-based pages, protected chats/proofs | Partial | bcrypt hashing, JWT, `authenticate`/`authorize`, Helmet, CORS, parameterized SQL, upload MIME filter. Gaps: JWT falls back to `'secret'` when env is missing, no rate limiting, no email verification, no HTTPS enforcement, admin token stored in `localStorage`. |
| Performance: pages â‰ˆ3s, search <2s, ~500 concurrent users | Partial | GIN/trigram and filter indexes, connection pool (`max: 20`) exist. No load testing or query benchmarks; target is unverified. |
| Usability: simple design, easy first-time posting | Improved | Finder/owner designs are public-first, responsive, with loading/empty/error states. Playwright flows passed for both panels. |
| Reliability: correct saving, ownership checks, consistent records | Partial | FKs, item-creation transactions, chat-permission transaction, message-sender trigger, ownership checks, and item status transitions (`returned`/`recovered`) are enforced. Claim dispute updates still lack a full state machine. |
| Availability â‰ˆ99.5%/month | Missing | Only a `/health` endpoint. No deployment, monitoring, restart policy or uptime evidence. |
| Maintainability: clean code and DB, safe future additions | Partial | Modular backend and normalised schema; shared panel JS/CSS. No automated test suite; manual Playwright checks only. |
| Compatibility: Chrome/Firefox/Edge, desktop/tablet/mobile | Partial | Both panels use responsive CSS breakpoints; verified in Chromium at desktop width. Firefox/Edge and mobile-width browser tests are still pending. |
| Backup and recovery: daily backup, restorable data | Missing | `backup_enabled` setting exists, but no backup script, scheduler, retention or restore procedure. |
| AI chatbot: useful answers, explains platform, replies in seconds | Missing | `chatbot_settings`/`chatbot_sessions`/`chatbot_messages` tables only. No AI service, API or UI. |
| Map: clear locations and accurate place selection | Implemented (display + picker) | Admin Leaflet/OSM map (`GET /admin/map-points`) shows found and lost markers; both post forms use a Leaflet picker. A public map view is not built. |

---

## Highest-priority gaps (suggested next order)

1. ~~Build the Finder and Item Owner frontends + item lifecycle APIs~~ (Phases 0â€“2 done).
2. Add claim listing for finders, proof viewing/upload for finder/owner/admin, and dispute resolution.
3. Build the finder/owner claims pages and chat UI on top of the existing APIs.
4. Add admin user block/delete and category edit/delete.
5. Add report/message moderation actions and admin conversation review (only for reports/disputes).
6. Add platform/chatbot settings APIs + UI and the AI chatbot itself.
7. Add a public map view (catalog location/date filters are now done).
8. Add automated tests, load testing, deployment/monitoring and DB backup/restore scripts.
9. Harden security: require `JWT_SECRET`, add rate limiting and email verification.

---

## Map addition (admin + backend, Leaflet)

Added:

- Backend `GET /api/v1/admin/map-points` â€“ all found/lost reports that have coordinates, with reporter, category, date, status and location visibility.
- Admin `map.html` + `js/map.js` + `css/map.css` â€“ Leaflet map using OpenStreetMap tiles, with blue found markers, orange lost markers, filters, popups and a clickable â€œMapped Reportsâ€ table.
- â€œMapâ€ link added to every admin sidebar.
- `finder/post-found.html` and `item_owner/post-lost.html` â€“ Leaflet pickers that click-drop a pin or use the browserâ€™s geolocation and write `latitude`/`longitude` into the form; pins persist through edit.

No external map API key or billing account is required. The map needs an internet connection to load Leaflet from the CDN and OpenStreetMap tiles.

---

## Phase 3 additions (owner browse + gated detail + claim)

Added:

- `GET /items/found` now accepts `location`, `date_from`, `date_to` and `sort` (`newest`, `oldest`, `date_desc`, `date_asc`, `title`). Limit is clamped to 1â€“50, invalid dates return `400`, and the response stays summary-only.
- `GET /items/found/:id` now includes the callerâ€™s `location_request_status`, `my_claim_status` and `chat_permission_status` without exposing finder identity or coordinates.
- `GET /items/found/:id/location` reveals coordinates only to the finder who posted the item or after an admin approves a location request (`is_location_public` trigger).
- `POST /chat/permissions` is now owner-only and derives `finder_id` from `found_item_id`; `GET /chat/permissions/state/:foundItemId` and `GET /chat/permissions/my` expose the approval state. Finder-supplied ids can no longer be spoofed.
- Both panel catalogs: search + category + area + date range + sort + clear controls, URL-synced filters, skeleton/empty/error/retry states, and focus-visible styling.
- Both item-detail pages: claim pending/verified/rejected/disputed notes, chat pending/approved/declined notes, location request state, disabled states after submission, approved-pin OpenStreetMap link, and responsive action rows.
- Verified: 45 API assertions (filters, privacy, claim, chat, location approval, coordinates, report, admin pending queue) and Playwright UI flows across finder/owner panels with zero console errors.

