# LostLink Backend - Architecture & Development Plan

Backend REST API for **LostLink (Lost and Found Platform)** using **Node.js, Express.js, and PostgreSQL (`lostlink_db`)**.

---

## ðŸ“Œ Current Status: 20% Initial Setup (Foundation Ready)
The foundation and initial 20% codebase have been set up:
- [x] Node.js + Express project skeleton initialized.
- [x] PostgreSQL connection pool (`pg.Pool`) configured in `src/config/db.js`.
- [x] Environment configuration (`.env` and `.env.example`).
- [x] Standard API response handler (`sendSuccess`, `sendError`).
- [x] Centralized error handling (`AppError`, 404 handler, error middleware).
- [x] JWT authentication middleware & role-based authorization (`admin`, `finder`, `item_owner`).
- [x] Base Auth Module implemented (`/api/v1/auth/register`, `/api/v1/auth/login`, `/api/v1/auth/me`).
- [x] API Health Check endpoint (`/api/v1/health`).

---

## ðŸ“ Codebase Structure

```
Lost and Found Platform/
â”œâ”€â”€ backend/
â”‚   â”œâ”€â”€ .env                      # Database & server configs
â”‚   â”œâ”€â”€ .env.example              # Example environment variables
â”‚   â”œâ”€â”€ package.json              # Dependencies & npm scripts
â”‚   â”œâ”€â”€ README.md                 # Development roadmap & API plan
â”‚   â””â”€â”€ src/
â”‚       â”œâ”€â”€ server.js             # Main server entry point
â”‚       â”œâ”€â”€ app.js                # Express app configuration & middlewares
â”‚       â”œâ”€â”€ config/
â”‚       â”‚   â”œâ”€â”€ db.js             # PostgreSQL connection pool & query helpers
â”‚       â”‚   â””â”€â”€ testDb.js         # Quick script to test DB connection
â”‚       â”œâ”€â”€ middlewares/
â”‚       â”‚   â”œâ”€â”€ auth.middleware.js# JWT verification & role authorization
â”‚       â”‚   â”œâ”€â”€ error.middleware.js # Error handler & custom AppError
â”‚       â”‚   â””â”€â”€ upload.middleware.js# Multer config for image/document uploads
â”‚       â”œâ”€â”€ utils/
â”‚       â”‚   â””â”€â”€ response.js       # Standard JSON response format
â”‚       â”œâ”€â”€ routes/
â”‚       â”‚   â””â”€â”€ index.js          # Main router (/api/v1)
â”‚       â””â”€â”€ modules/
â”‚           â””â”€â”€ auth/             # Authentication & user sessions (Done in 20%)
```

---

## ðŸ—ºï¸ Step-by-Step Implementation Plan (The Remaining 80%)

Once you review this plan, we will implement each phase sequentially:

### Phase 2: Category & User Profiles (Target: 40% - Completed âœ…)
- **Tables covered**: `categories`, `users`
- **Implemented**:
  - [x] `GET /api/v1/categories` (Public list of active categories)
  - [x] `POST /api/v1/categories` (Admin-only category creation; slug is generated from the name when omitted)
  - [x] `GET /api/v1/admin/categories`, `PATCH /api/v1/categories/:id`, `DELETE /api/v1/categories/:id` (Admin category management)
  - [x] `GET /api/v1/users/profile` (Get logged-in user profile)
  - [x] `PUT /api/v1/users/profile` (Update name, phone, avatar)

### Phase 3: Core Found & Lost Items (Target: 60% - Completed âœ…)
- **Tables covered**: `found_items`, `lost_reports`, `item_photos`, `location_requests`
- **Implemented**:
  - [x] `GET /api/v1/items/found` (public **summary only**: id, title, category, date, status, primary photo; search + category + area + date range + allow-listed sort + total)
  - [x] `GET /api/v1/items/found/:id` (auth: finder / item_owner; description + masked location, `is_own`, caller claim/chat/location state; no finder identity or coordinates)
  - [x] `GET /api/v1/items/found/:id/location` (own item or admin-approved `is_location_public`; coordinates only)
  - [x] `GET /api/v1/items/found/mine` (finder: own posts, claim counts, excludes removed)
  - [x] `PUT /api/v1/items/found/:id`, `DELETE /api/v1/items/found/:id`, `PATCH /api/v1/items/found/:id/status` (`active|matched â†’ returned`; blocked after a verified claim)
  - [x] `POST /api/v1/items/found` (Finder posts a found item with optional photo upload)
  - [x] `GET /api/v1/items/lost` (Browse lost item reports with search & category filter)
  - [x] `GET /api/v1/items/lost/mine`, `PUT /api/v1/items/lost/:id`, `DELETE /api/v1/items/lost/:id`, `PATCH /api/v1/items/lost/:id/status` (`active â†’ recovered`)
  - [x] `POST /api/v1/items/lost` (Owner submits lost report with optional photo upload)
  - [x] `POST /api/v1/items/:id/request-location` (Item-owner only; rejected requests can be resubmitted after a 20-second cooldown)
  - [x] Admin location decisions remain in the moderation queue and can be changed later; approved requests synchronize the found item's exact-location access

### Phase 4: Claims, Proofs & Dispute System (Target: 80% - Completed âœ…)
- **Tables covered**: `claims`, `claim_proofs`, `disputes`, `listing_reports`
- **Implemented**:
  - [x] `POST /api/v1/claims` (Owner submits claim for found item)
  - [x] `GET /api/v1/claims/my` (View my submitted claims)
  - [x] `POST /api/v1/claims/:id/proofs` (Upload receipts, proof images via Multer)
  - [x] `PATCH /api/v1/claims/:id/status` (Admin / Finder reviews claim: verified / rejected)
  - [x] `POST /api/v1/claims/:id/dispute` (Open dispute if ownership is contested)
  - [x] `POST /api/v1/reports` (Report spam / fake items or messages)

### Phase 5: Secure Chat, Notifications & Admin Moderation (Target: 100% - Completed âœ…)
- **Tables covered**: `chat_permissions`, `conversations`, `messages`, `notifications`, `audit_logs`, `v_admin_pending_cases`
- **Implemented**:
  - [x] `POST /api/v1/chat/permissions` (Item owner requests chat; finder id derived from the item)
  - [x] `GET /api/v1/chat/permissions/my`, `GET /api/v1/chat/permissions/state/:foundItemId` (pending/approved/rejected + conversation id)
  - [x] `GET /api/v1/chat/conversations`, `GET /api/v1/chat/conversations/:id/messages`, `POST /api/v1/chat/conversations/:id/messages`
  - [x] `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`, `PATCH /api/v1/notifications/read-all`
  - [x] `GET /api/v1/admin/pending-cases`, `GET /api/v1/admin/audit-logs`
  - [x] `PATCH /api/v1/admin/chat-permissions/:id`, `PATCH /api/v1/admin/location-requests/:id`
  - [x] `GET /api/v1/events` (authenticated SSE invalidation stream; panels refresh their own authorized data without a full-page reload)

### Phase 6: Admin Map (Completed âœ…)
- **Tables covered**: `found_items`, `lost_reports`
- **Implemented**:
  - [x] `GET /api/v1/admin/map-points` (found + lost reports with coordinates)
  - [x] Admin panel `map.html` with Leaflet + OpenStreetMap markers and filters
  - [x] No external map API key required
  - [x] `POST /api/v1/users/live-location/start`, `POST /api/v1/users/live-location`, `DELETE /api/v1/users/live-location`; sharing starts after sign-in only when browser permission is granted and stops on sign-out or manual opt-out
  - [x] `GET /api/v1/admin/live-locations` is Admin-only; live locations are held in memory, expire after 2 minutes without updates, and are rendered as browser-side markers on a fixed Dhaka-area view (tile requests do not include GPS coordinates)

### Frontend panels (Phases 0â€“3, Completed âœ…)
- `finder/` served on **5501**, `item_owner/` on **5502** (mirrors `admin/server.js`).
- Public-first catalog with search, category, area, date range and sort; filters sync to the URL.
- Auth (sign in / up / forgot / reset), dashboards, profile, notifications.
- Post found / lost forms with Leaflet + OSM pin picker and photo preview.
- My posts: edit, delete, mark returned / recovered.
- Gated item detail: one combined ownership-verification submission with required private evidence and a required reason for chat/location access, followed by one Admin decision; listing reports remain separate.
- Password-reset links route to the correct panel (`panel: 'finder' | 'item_owner'`).
- `CLIENT_ORIGIN` accepts a comma-separated list: `http://localhost:5500,http://localhost:5501,http://localhost:5502`.

---

## âš™ï¸ How to Run the Initial 20% Backend

1. **Install Dependencies** (in your terminal outside sandbox or with network):
   ```bash
   cd backend
   npm install
   ```
2. **Test PostgreSQL Connection**:
   ```bash
   npm run test:db
   ```
3. **Start the Development Server**:
   ```bash
   npm run dev
   ```
4. **Test Endpoints**:
   - `GET http://localhost:5000/api/v1/health`
   - `POST http://localhost:5000/api/v1/auth/register`
   - `POST http://localhost:5000/api/v1/auth/login`

