# Test Report

This report records automated and live checks executed on the current codebase.

## Automated checks

| Check | Result | Command / evidence |
|---|---|---|
| Backend TypeScript build | Passed | `cd backend; npm run build` |
| Backend Vitest + Supertest suite | Passed (44 tests across 5 files) | `cd backend; npm test` against `skillforge_inventory_test_db` |
| Frontend TypeScript and production build | Passed | `cd frontend; npm run build` |
| Frontend Oxlint | Passed (0 errors, 37 warnings) | `cd frontend; npm run lint` |
| Postman API collection | Updated for Day 4 endpoints | `postman/SkillForge-Inventory.postman_collection.json` includes Stock IN, Stock OUT, Stock Adjustment, insufficient stock rejection, transaction search/sort, and notification checks |

### Automated Backend Test Breakdown (44 Passed)

- `src/tests/auth.test.ts` (8 passed): Registration, duplicate email rejection, weak password/email validation, login, invalid password rejection, logout token revocation, default `STAFF` role, invalid Google token rejection.
- `src/tests/authorization.test.ts` (5 passed): Unauthenticated `401`, Staff blocked from product creation (`403`), Admin blocked from role escalation (`403`), Staff blocked from user management (`403`), Staff blocked from `/inventory/stock-in`, `/inventory/stock-out`, and `/inventory/stock-adjustment` (`403`).
- `src/tests/product.test.ts` (11 passed): Product CRUD, case-insensitive duplicate SKU rejection, negative price/stock rejection, `404` on non-UUID IDs, pagination, search/filtering, and sorting.
- `src/tests/inventory.test.ts` (10 passed): Legacy `/adjustments` restock & deduction guard, `/stock-in` validation & positive addition, `/stock-out` validation & negative-stock prevention, `/stock-adjustment` physical stock reconciliation & zero/negative rejection, concurrent `Promise.all` `FOR UPDATE` locking check, low-stock & out-of-stock queries, and `/transactions` search, grouped `IN`/`OUT` filtering, and sorting.
- `src/tests/features_and_incident.test.ts` (10 passed): Notification mark-as-read, dashboard summary & `recent-activities` (`low_stock_threshold` + `movement_category`), audit logging, `X-Request-ID`, incident regressions (SKU case, negative RESTOCK, duplicate low-stock suppression, non-UUID 404), and full notification lifecycle (low-stock creation, out-of-stock supersession, resolution on restock, re-alert on subsequent drop).

## Runtime checks (live Express + PostgreSQL `skillforge_inventory_db`)

| Check | Result | Evidence |
|---|---|---|
| Database migration (`001_day4_notifications_resolution.sql`) | Passed | Applied `is_resolved` and `resolved_at` columns + index to `skillforge_inventory_db` and `skillforge_inventory_test_db` |
| API health endpoint (`GET /api/health`) | Passed | Returned `200`, `UP`, `CONNECTED` |
| Role-based access (`STAFF` -> `POST /api/inventory/stock-in`) | Passed | Returned `403 Forbidden` |
| Invalid Stock IN (`quantity: 0`) | Passed | Returned `400 Bad Request` |
| Valid Stock IN (`+8` units, `2 -> 10`) | Passed | Returned `200`, `updatedStock: 10` |
| Insufficient Stock OUT (`50 > 10`) | Passed | Returned `400 Bad Request`, stock unchanged |
| Valid Stock OUT (`-7` units, `10 -> 3`, below threshold `5`) | Passed | Returned `200`, `updatedStock: 3`, created active `LOW_STOCK` notification |
| Physical Stock Adjustment (`actualQuantity: 15`, `+12` delta) | Passed | Returned `200`, `updatedStock: 15`, resolved `LOW_STOCK` notification (`is_resolved: true`) |
| Transaction History search & sort | Passed | `GET /api/inventory/transactions?search=<sku>&sortBy=created_at&sortOrder=DESC` returned `200` with 4 ordered records (`INITIAL`, `RESTOCK`, `SALE`, `ADJUSTMENT`) |
| Dashboard Summary | Passed | `GET /api/dashboard/summary` returned `200` with live DB counts |
| Cleanup temporary test product | Passed | `DELETE /api/products/:id` returned `200` |
| Google sign-in & SMTP password reset | Requires external credentials | Not exercised without real Google OAuth client ID / SMTP relay |
