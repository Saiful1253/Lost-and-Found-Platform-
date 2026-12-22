# LostLink Database (PostgreSQL 17)

Created live on the local server that pgAdmin4 uses: **iShare PostgreSQL (Local)**. Database renamed from `lostlink` to `lostlink_db`.

## Connection
| Setting | Value |
|---|---|
| Host | `localhost` |
| Port | `5432` |
| Database | `lostlink_db` |
| User | `postgres` |
| Password | `postgres` |

Refresh pgAdmin4 → Servers → iShare PostgreSQL (Local) → Databases to see `lostlink_db`.

## Seed logins
| Role | Email | Password |
|---|---|---|
| Admin | `admin@lostlink.local` | `Admin@123` |
| Finder | `finder@lostlink.local` | `Demo@123` |
| Item Owner | `owner@lostlink.local` | `Demo@123` |

Passwords are bcrypt hashes (`pgcrypto`), never plaintext.

## Files (run in order if recreating)
1. `00_create_database.sql`
2. `01_schema.sql`
3. `02_seed.sql`
4. `03_users1.sql` (optional 21st table - run last)
5. `04_performance_indexes.sql` (fast-response indexes; safe to re-run anytime)

```powershell
$env:PGPASSWORD='postgres'
$p="C:\Program Files\PostgreSQL\17\bin\psql.exe"
& $p -h localhost -U postgres -d postgres -f 00_create_database.sql
& $p -h localhost -U postgres -d lostlink_db -f 01_schema.sql
& $p -h localhost -U postgres -d lostlink_db -f 02_seed.sql
& $p -h localhost -U postgres -d lostlink_db -f 03_users1.sql
& $p -h localhost -U postgres -d lostlink_db -f 04_performance_indexes.sql
```

## What is included
- **21 tables** covering D1–D6 data stores: users/categories, found items/lost reports/photos, location requests, claims/proofs/disputes, listing & message reports, chat permissions/conversations/messages, notifications, audit logs, platform & chatbot settings, chatbot history, plus `users1`.
- **2 views**: `v_public_found_items` (hides finder details + location until admin approves), `v_admin_pending_cases` (all pending queues).
- **13 triggers**: `updated_at` automation, chat participant validation, auto-notifications for messages/claim decisions/chat permission, and location reveal on admin approval.
- **Indexes** for search (`pg_trgm`), filters, and high-concurrency lookups.
- **Constraint-driven rules**: role enum, coordinate ranges, one-photo-parent, one-claim-per-owner-per-item, no self-chat, hashed passwords.

## Notes
- ERD image inside `LostLink_Project_Requirements_with_ERD.pdf` is a low-resolution raster that could not be OCR'd reliably; the schema was built from the functional/non-functional requirements and DFD Levels 0–2, and covers every process/data store in those documents.
- No backend files were created, as requested.
