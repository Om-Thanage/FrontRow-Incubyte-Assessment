# Verification report

Local run on 12 December 2026, Windows x64, Node.js 24.15.0. The automated suites used an isolated PostgreSQL process per run. The hosted database was checked separately.

| Check | Result |
| --- | --- |
| TypeScript and Vite production build | Passed |
| API integration tests | 16 passed, 0 failed, 0 skipped |
| Playwright with installed Chrome | 3 passed, 0 failed |
| Hosted PostgreSQL 17.2 smoke check | Admin login, seven listings and logout succeeded |

## Reproduce

Run `npm ci`, `npm run coverage`, `npm run build`, `npx playwright install chromium` and `npm run test:ui` in sequence. No hosted credentials are required. Use the [setup guide](../README.md) to run the app independently.

## Race and failure checks

| Scenario | Observed result |
| --- | --- |
| 32 concurrent HTTP requests for 4 seats | 4 created, 28 conflicts, seats 1–4 occupied exactly once |
| Two users request [1, 2] and [2, 3] | One complete pair sold, one conflict |
| Two requests cancel the same receipt | One cancellation, one conflict, full capacity restored once |
| Two identical submissions with a shared key | Same receipt ID, one 201 and one 200. A changed quantity returned 409. |
| Concurrent capacity changes of +5 and +2 with a sale of 3 | Capacity 11, available 8, starting from 4 |
| Injected database constraint rejects the second seat | No receipt, all 4 seats still available, next booking succeeds |
| Booking or cancellation at the exact start instant | Both rejected |
| Price update after purchase | Historical total unchanged. Stale expected prices rejected. |

These are correctness checks with a local connection pool. They do not measure sustained traffic or a multi-region deployment.

## Coverage

Node's test runner measured the TypeScript modules loaded by the HTTP integration suite. The bootstrap, seed script, SQL and browser code are outside this percentage.

| Module | Lines | Branches | Functions |
| --- | ---: | ---: | ---: |
| app.ts | 98.33% | 86.67% | 80.00% |
| auth.ts | 100% | 96.15% | 100% |
| bookings.ts | 100% | 97.67% | 100% |
| db.ts | 100% | 70% | 100% |
| events.ts | 100% | 100% | 100% |
| problem.ts | 100% | 100% | 100% |
| Combined | 99.79% | 94.40% | 97.56% |

## Browser journeys

- Discover an event, preview two seats, register with the selection intact, confirm, reload and cancel.
- On a 390 × 844 viewport, filter categories and prices, recover from an empty search and inspect a seat.
- Sign in as an organizer, create a zero-capacity event, add seats, rename it and remove it.

The browser suite writes screenshots to `test-results/`. Selected images are included in the [README](../README.md).
