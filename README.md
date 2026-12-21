# LostLink â€” Finder & Item Owner Panel Plan (v2)

**Status:** Phases 0-7 implemented (public catalog, auth, posting, my posts, map picker, gated detail, claim/chat/location flows, claims inbox + proofs, admin-approved chat UI + notifications, dashboards/polish, E2E smoke).
**Scope:** the two user-facing panels: `finder/` and `item_owner/`.
**Out of scope:** admin panel, admin Leaflet map (already done), AI chatbot (later phase).

à¦¸à¦‚à¦•à§à¦·à§‡à¦ªà§‡: à¦¦à§à¦‡ à¦ªà§à¦¯à¦¾à¦¨à§‡à¦²à¦‡ **public-first** â€” primeiro e ecommerce-à¦à¦° à¦®à¦¤à§‹ found item-à¦à¦° à¦•à¦¾à¦°à§à¦¡ à¦¦à§‡à¦–à¦¾à¦¬à§‡, à¦•à§‹à¦¨à§‹ login à¦²à¦¾à¦—à¦¬à§‡ à¦¨à¦¾à¥¤ à¦‰à¦ªà¦°à§‡ à¦¡à¦¾à¦¨ à¦ªà¦¾à¦¶à§‡ **Sign In / Sign Up**à¥¤ Found post à¦•à¦°à¦¤à§‡ sign up à¦¬à¦¾à¦§à§à¦¯à¦¤à¦¾à¦®à§‚à¦²à¦•à¥¤ Item owner product à¦¦à§‡à¦–à¦¤à§‡ à¦ªà¦¾à¦°à¦¬à§‡, à¦•à¦¿à¦¨à§à¦¤à§ à¦¬à¦¿à¦¸à§à¦¤à¦¾à¦°à¦¿à¦¤ à¦¤à¦¥à§à¦¯ à¦¦à§‡à¦–à¦¤à§‡ sign in/sign up à¦²à¦¾à¦—à¦¬à§‡à¥¤

---

## 1. Public-first model (new requirement)

### 1.1 Guest experience

- Both panels open on a **public catalog page** (`index.html`), styled like an e-commerce product grid.
- Guest sees item **cards**: photo, title, category, date found, status badge.
- Header (top-right): `Sign In` and `Sign Up` buttons. After login: name/avatar, notification bell, logout.
- Search + category filter work for guests.
- Guest clicking a card is sent to `signin.html?next=item-detail.html?id=â€¦` and returns there after login.
- **No finder identity is ever shown**, logged in or not.
- **No exact location/coordinates** until admin approves the location request.

### 1.2 Access matrix

| Action | Guest | Logged-in Finder | Logged-in Item Owner |
|---|---|---|---|
| See product grid / cards | âœ… | âœ… | âœ… |
| Search + filter by category | âœ… | âœ… | âœ… |
| See full item info (description, area, date, status) | âŒ â†’ sign in/up | âœ… | âœ… |
| Post a found item | âŒ â†’ sign up | âœ… | âŒ |
| Post a lost report | âŒ â†’ sign up | âŒ | âœ… |
| Request location / chat | âŒ | âŒ (own item) | âœ… |
| Claim an item | âŒ | âŒ (own item) | âœ… |
| View claims on own found post | âŒ | âœ… | âŒ |
| Chat / notifications / profile | âŒ | âœ… | âœ… |

### 1.3 Where the gate lives

- **UI gate:** guest card click â†’ sign-in redirect with `?next=`.
- **Server gate (must also exist):** `GET /items/found/:id` requires a valid token of role `finder` or `item_owner`. Never rely on hiding the button only.
- `GET /items/found` (list) stays public but must return **summary fields only** (see Â§6.1) so description/location cannot be scraped without login.

---

## 2. Current state (verified)

### Implemented today (Phases 0-7)

| Area | Delivered |
|---|---|
| Panels | `finder/` (port 5501) and `item_owner/` (port 5502) with shared JS/CSS; public grid, auth pages, dashboard, profile, notifications, claims inbox |
| Backend reads | `GET /items/found` returns **summary only** with search, category, area, date range and sort; gated `GET /items/found/:id`; approved-pin `GET /items/found/:id/location`; `GET /items/found/mine`; `GET /items/lost/mine`; `GET /claims/received`, `GET /claims/:id`, `GET /claims/:id/proofs` |
| Backend writes | `PUT` / `DELETE` / `PATCH â€¦/status` for found items and lost reports; `PATCH /notifications/read-all` |
| Owner actions | One combined ownership-verification request submits a claim, required private proof, and a required reason for chat/location access for a single Admin decision; rejected location requests can be retried after 20 seconds; listing reports remain separate |
| Finder actions | Claims inbox with proof preview, verify/reject + note, dispute |
| Auth | Forgot-password accepts `panel: finder \| item_owner` and builds reset links to the matching panel |
| Map | Leaflet + OSM picker on post forms; approved pins link to OpenStreetMap from item detail; admin map shows found + lost markers via `GET /admin/map-points` |
| CORS/env | `CLIENT_ORIGIN` accepts a comma-separated list (5500/5501/5502) |
| Verification | 45 Phase 3 + 27 Phase 4 API assertions, plus Playwright UI flows: guest browse â†’ filters â†’ gate â†’ sign-in â†’ gated detail â†’ claim â†’ proof upload â†’ verify â†’ dispute â†’ chat request â†’ location request â†’ admin pending queue â†’ report; 0 console errors |

### Backend endpoints that already exist

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `/auth/login`, `/auth/forgot-password`, `/auth/reset-password`, `GET /auth/me` |
| Profile | `GET /users/profile`, `PUT /users/profile`, `PUT /users/change-password`, `POST /users/avatar` |
| Categories | `GET /categories` |
| Found items | `GET /items/found` (public, search + category + `location` + `date_from`/`date_to` + `sort`), `POST /items/found` (auth, photo, lat/lng) |
| Gated detail | `GET /items/found/:id` (finder/item_owner; describes + masked area, claim/chat/location state), `GET /items/found/:id/location` (own item or admin-approved pin) |
| Lost reports | `GET /items/lost`, `POST /items/lost` (auth, photo, lat/lng) |
| Location request | `POST /items/:id/request-location` |
| Claims | `POST /claims`, `GET /claims/my`, `GET /claims/received`, `GET /claims/:id`, `GET /claims/:id/proofs`, `POST /claims/:id/proofs`, `PATCH /claims/:id/status`, `POST /claims/:id/dispute` |
| Chat | `POST /chat/permissions` (owner; finder id derived from the item), `GET /chat/permissions/my`, `GET /chat/permissions/state/:foundItemId`, `GET /chat/conversations`, `GET /chat/conversations/:id/messages`, `POST /chat/conversations/:id/messages` |
| Reports | `POST /reports` |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read` |

### What is still missing (next phases)

- Chat conversation UI (`chat.html`); permission request + admin approval state are done.
- Dashboards: chat counters; pending-claim counters.
- Claim proof moderation in the admin panel (finder/owner flows are done).
- Public map view and admin moderation actions for reports/disputes (later phases).

---

## 3. Frontend architecture

```
finder/                          item_owner/
  index.html      (PUBLIC grid)  index.html      (PUBLIC grid)
  signin.html                    signin.html
  signup.html                    signup.html
  forgot-password.html           forgot-password.html
  reset-password.html            reset-password.html

  dashboard.html                 dashboard.html
  post-found.html                item-detail.html   (gated)
  found-items.html               browse.html        (public grid alias)
  claims.html                    lost-reports.html
  chat.html                      post-lost.html
  notifications.html             claims.html
  profile.html                   chat.html
                                 notifications.html
  css/ common.css, app.css       profile.html
  js/  api.js, auth.js,          css/ ...
       layout.js, map.js,        js/ ...
       validate.js
```

Shared conventions:

- `js/api.js` â€” `API_BASE = http://localhost:5000/api/v1`, `apiRequest()` with JWT header, multipart upload, centralized 401 â†’ sign-in.
- Token keys: `lostlink_finder_token` / `lostlink_finder_user`, `lostlink_owner_token` / `lostlink_owner_user`.
- `js/auth.js` â€” `getSession()`, `requireRole('finder'|'item_owner')`, `redirectIfGuest(next)`, logout.
- `js/layout.js` â€” header with two states (guest: Sign In / Sign Up; logged in: name, bell, logout) + toast.
- `js/map.js` â€” Leaflet + OpenStreetMap (same as admin map, no API key).
- Static dev servers mirroring `admin/server.js`: finder **5501**, item_owner **5502**.
- Backend `.env` `CLIENT_ORIGIN` must allow both origins (or `*` in dev).

### 3.1 Page access types

| Type | Pages | Guard |
|---|---|---|
| Public | `index.html`, `signin.html`, `signup.html`, `forgot/reset-password.html`, `browse.html` | none |
| Gated (any logged-in user) | `item-detail.html` | `requireRole('finder','item_owner')` |
| Finder-only | `dashboard.html`, `post-found.html`, `found-items.html`, `claims.html`, `chat.html`, `notifications.html`, `profile.html` | `requireRole('finder')` |
| Owner-only | `dashboard.html`, `lost-reports.html`, `post-lost.html`, `claims.html`, `chat.html`, `notifications.html`, `profile.html` | `requireRole('item_owner')` |

### 3.2 Public catalog UX

- Responsive card grid (4 / 3 / 2 / 1 columns).
- Search bar + category dropdown + sort (newest first).
- Pagination or "Load more" (backend already supports `limit`/`offset`).
- Card: photo (fallback placeholder), title, category chip, date, status badge, "View details" (guest sees lock icon â†’ sign-in).
- Empty state, loading skeleton, retry on error.
- SEO-friendly headings (`<h1>Found Items</h1>`) since this is the public landing.

---

## 4. Finder panel â€” pages

| Page | Access | Content | Uses |
|---|---|---|---|
| `index.html` | public | E-commerce-style grid of found items; Sign In / Sign Up top-right | `GET /items/found`, `GET /categories` |
| `signin.html` | public | Email + password, `next` redirect support | `POST /auth/login` |
| `signup.html` | public | Name, email, phone, password, role `finder` | `POST /auth/register` |
| `forgot-password.html` | public | Email â†’ reset token | `POST /auth/forgot-password` |
| `reset-password.html` | public | Token + new password | `POST /auth/reset-password` |
| `dashboard.html` | finder | Cards: my found posts, claims waiting, unread notifications, active chats | new + existing |
| `post-found.html` | finder | Title, category, description, date, photo, **map picker**, location text | `POST /items/found` |
| `found-items.html` | finder | My posts: photo, title, category, date, status; Edit / Delete / Mark returned | new item routes |
| `claims.html` | finder | Claims on my items: claimant, statement, proof preview, Verify / Reject + note, Open dispute | new claim routes |
| `chat.html` | finder | Approved conversations + messages (polling, unread/read state) | chat API |
| `notifications.html` | finder | List, mark read, mark all read | notifications API |
| `profile.html` | finder | Avatar, name, phone, password | users API |

Guard behaviour:

- Guest clicks "Report a found item" â†’ `signup.html?next=post-found.html`.
- `post-found.html` opened directly without a token â†’ redirect to signup, not a broken form.

---

## 5. Item Owner panel â€” pages

| Page | Access | Content | Uses |
|---|---|---|---|
| `index.html` | public | Same public grid + Sign In / Sign Up | `GET /items/found`, `GET /categories` |
| `signin.html` / `signup.html` | public | Role `item_owner` | auth API |
| `browse.html` | public | Public grid with search + category + date/location filters | `GET /items/found` |
| `item-detail.html` | gated | Full info: photo, title, description, category, date, area, status; actions Request location / Request chat / Report / Submit claim | `GET /items/found/:id`, `POST /items/:id/request-location`, `POST /chat/permissions`, `POST /reports`, `POST /claims` |
| `dashboard.html` | owner | Cards: my lost reports, my claims, unread notifications, active chats | new + existing |
| `lost-reports.html` | owner | My lost reports + Edit / Delete / Mark recovered | new item routes |
| `post-lost.html` | owner | Same form as post-found, `date_lost` | `POST /items/lost` |
| `claims.html` | owner | My claims + status + review note + extra proof upload | `GET /claims/my`, `POST /claims/:id/proofs` |
| `chat.html` | owner | Approved conversations + messages (polling, unread/read state) | chat API |
| `notifications.html` | owner | List + mark read | notifications API |
| `profile.html` | owner | Avatar, name, phone, password | users API |

Owner rules enforced in UI:

- Guest can browse; clicking any card asks to sign in/up before showing details.
- Location shows "Pending admin approval" until approved, never coordinates.
- Finder identity never shown â€” only "Reported by a Finder".
- One claim per item (backend returns 409; show a clear message).
- Chat request only when permission is admin-approved.

---

## 6. Backend work needed

### 6.1 Items module â€” public vs gated

| Method | Route | Auth | Returns |
|---|---|---|---|
| `GET` | `/items/found` | public | **summary only**: id, title, category, date_found, status, primary_photo_url, created_at |
| `GET` | `/items/found/:id` | **finder / item_owner** | summary + description, location_text (privacy-masked), date, status, photos â€” **no finder identity, no coordinates** |
| `GET` | `/items/found/:id/location` | owner with approved request | coordinates once `is_location_public` is true |
| `GET` | `/items/found/mine` | finder | own posts + status + claim count |
| `PUT` | `/items/found/:id` | post owner | edit fields |
| `DELETE` | `/items/found/:id` | post owner | soft delete â†’ `removed` |
| `PATCH` | `/items/found/:id/status` | post owner | `active â†’ returned` |
| `POST` | `/items/found/:id/photos` | post owner | extra photos |
| `GET` | `/items/lost/mine` | item_owner | own lost reports |
| `PUT` | `/items/lost/:id` | report owner | edit |
| `DELETE` | `/items/lost/:id` | report owner | remove |
| `PATCH` | `/items/lost/:id/status` | report owner | `active â†’ recovered` |

Extend `GET /items/found` filters: `location`, `date_from`, `date_to`, `sort`. Keep `search` and `category_id`.

Important: `getFoundItems` currently selects `v.description` and `v.location_text`. Change it to summary fields only, otherwise the public grid leaks the info we want behind login.

### 6.2 Claims module

| Method | Route | Auth | Purpose |
|---|---|---|---|
| `GET` | `/claims/received` | finder | claims on own found items |
| `GET` | `/claims/:id` | claimant, finder of item, admin | claim detail + proof metadata |
| `GET` | `/claims/:id/proofs` | claimant, finder, admin | proof list/preview |

Reuse existing `PATCH /claims/:id/status` (already allows finder + admin).

### 6.3 Chat / notifications / reports

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/chat/permissions/my` | pending/approved/rejected state for UI |
| `PATCH` | `/notifications/read-all` | one-click clear |
| `GET` | `/reports/my` | optional: user's submitted reports |

### 6.4 Cross-cutting rules

- Ownership + state guards on every new route.
- Allowed transitions only: `active â†’ returned`, `active â†’ recovered`, `active â†’ removed`.
- Reuse `AppError` and existing validation style.
- Never expose finder id/name/email in any user-facing item response.

### 6.5 Database

Likely **no migration required** for MVP:

- `item_photos` already supports multiple rows; only the API limited it to one.
- `status` enums already include `returned`, `recovered`, `removed`.
- `disputes` table exists.

Optional later: a `public_area` column so guest cards can show a city/area without leaking `location_text`.

Verify before coding: `disputes` resolution columns; whether `listing_reports` needs a resolution status.

---

## 7. Phases (updated for public-first)

### Phase 0 â€” Shared foundation (Â½ day) â€” âœ… Done
- Static servers: finder 5501, item_owner 5502.
- `api.js`, `auth.js`, `layout.js` (guest header + logged-in header), `map.js`, `validate.js`, shared CSS.
- Backend CORS for both origins.
- **Done when:** both panels open on a public page with Sign In / Sign Up in the top-right.

### Phase 1 â€” Public catalog + auth (1.5 days) â€” âœ… Done
- `GET /items/found` trimmed to summary fields.
- Public grid with search, category, pagination, loading/empty/error states, card â†’ sign-in gate.
- Sign in, sign up, forgot/reset password in both panels; `?next=` redirect back.
- Profile basics.
- **Done when:** a guest can browse cards, cannot see details, and can register/login and return to the page they wanted.

### Phase 2 â€” Posting + my posts + map picker (2 days) â€” âœ… Done
- Backend: `mine`, detail (gated), location, edit, delete, status.
- Finder: `post-found.html`, `found-items.html`.
- Owner: `post-lost.html`, `lost-reports.html`.
- Leaflet picker â†’ lat/lng; photo preview + validation.
- **Done when:** a post created with a map pin appears in My Posts, can be edited, marked returned/recovered, and shows on the admin map.

### Phase 3 â€” Owner browse + item detail (gated) + claim (2 days) â€” âœ… Done
- Backend: `GET /items/found` supports `location`, `date_from`, `date_to` and an allow-listed `sort`; summary-only output is unchanged.
- Backend: gated detail now returns the caller's claim, chat-permission and location-request state; `GET /items/found/:id/location` reveals coordinates only for the finder's own item or after admin approval.
- Backend: `POST /chat/permissions` derives the finder from the item (owners cannot spoof ids); `GET /chat/permissions/state/:foundItemId` and `/chat/permissions/my` added.
- Owner/finder UI: public filter bar (search, category, area, date range, sort, clear, URL-synced), claim form with pending/verified/rejected state, chat request with pending/approved/declined note, location request state, report listing, approved exact-pin link.
- **Done when:** guest is forced to sign in for details; owner can claim; admin sees claim, chat, location and report items in the pending queue. âœ… Verified.

### Phase 4 â€” Finder claims inbox + proofs (1.5 days) â€” âœ… Done
- Backend: `GET /claims/received`, `GET /claims/:id`, `GET /claims/:id/proofs` with strict claimant/finder/admin access checks; proof upload blocked after a decision; duplicate decisions/disputes rejected; notifications for claim decisions and disputes.
- Backend: fixed `notify_claim_decision()` in `database/01_schema.sql` â€” the enum casing expression now casts to `notification_type`, so verify/reject no longer fails with a 500 on a fresh or existing DB.
- Both panels: `claims.html` + shared `claims.js`. Finder reviews incoming claims, previews proof images/PDFs, verifies/rejects with a note, and can open a dispute. Owner tracks my claims, uploads extra proof, sees status + review note, and can dispute a decision.
- **Done when:** finder sees the claim, opens the proof, verifies it, owner's status updates. âœ… Verified via 27 API assertions and Playwright UI flows with 0 console errors.

### Phase 5 â€” Chat + notifications (1.5 days)
- Chat UI in both panels (`chat.html` + shared `chat.js`) with admin-approved access only, conversation list, message thread, 5s polling (paused when hidden) and manual refresh.
- Notifications list, unread bell badge, mark read / mark all, and quick actions (open chat / view claims).
- **Done when:** after admin approves chat, both sides exchange messages and both get notifications. ✅ Verified by Playwright smoke (finder send, owner receive, notifications visible) and cleaned test data.

### Phase 6 â€” Dashboards + polish (1 day)
- Dashboards, empty states, skeletons, responsive layout, keyboard focus, guestâ†’login continuity.
- **Done when:** all pages usable at 360px, 768px and desktop widths. ✅ Verified by Playwright responsive checks.

### Phase 7 â€” Testing + docs (1 day)
- End-to-end script executed via API + Playwright smoke (public browse, gated detail 401, auth, post, claim/proof/verify, location request/approval, chat request/approval/messages, return/recovered, admin map/overview).
- **Done when:** the full script passes from a clean database. ✅ Smoke data cleaned after verification.

---

## 8. End-to-end test script (acceptance)

**Guest**
1. Open finder `index.html` and owner `index.html` without a token â†’ product grid visible, Sign In / Sign Up visible, no error.
2. Guest searches and filters by category, area, date range and sort â†’ results update; filters survive refresh via the URL.
3. Guest clicks a card â†’ redirected to sign-in with `next`; after login lands on the item detail.
4. Guest opens `GET /items/found/:id` directly without a token â†’ `401`.

**Auth**
5. Register finder F and owner O; both can log in.
6. F clicks "Post found" while logged out â†’ signup page, not a broken form.

**Core flow**
7. F posts a found item with photo + map pin.
8. O browses as guest (card visible), signs in, opens detail â†’ sees description and area, **not** finder identity or coordinates.
9. O submits a claim, then uploads proof from My claims.
10. F sees the claim, opens the proof, verifies it with a note.
11. O sees status `verified` and the review note/notification; can dispute if needed. âœ…
12. O requests location â†’ admin approves â†’ O sees the place and approved pin. âœ…
13. O requests chat -> admin approves -> both exchange messages in `chat.html`. ✅
14. F marks the item `returned` â†’ it leaves the public grid.
15. O marks their lost report `recovered`.
16. Admin map shows the item marker; admin overview counts update.

---

## 9. Definition of done

- Public pages work with no token and show no private data.
- `GET /items/found/:id` rejects guests server-side (not just hidden UI).
- Every page has loading, empty, error and success states.
- Role guard blocks the other role and unauthenticated users.
- No finder identity or unapproved location reaches the owner UI/network payload.
- Forms validate before submit and show backend messages verbatim.
- Works in Chrome, Firefox, Edge; mobile width usable.
- No console errors.

---

## 10. Build order summary

```
Phase 0  shared foundation + two servers
Phase 1  PUBLIC catalog + sign in/up            â† public-first landing
Phase 2  post + my posts + map picker
Phase 3  owner browse + GATED detail + claim
Phase 4  finder claims inbox + proofs
Phase 5  chat + notifications ✅
Phase 6  dashboards + polish ✅
Phase 7  test + docs ✅
```

Suggested first instruction: **Phase 0 + Phase 1** â€” public catalog and auth must exist before any posting or claim flow.






