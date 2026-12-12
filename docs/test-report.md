# Verification report

Local run on 12 December 2026, Windows x64, Node.js 24.15.0. The automated suites used an isolated PostgreSQL process per run. The hosted database was checked separately.

| Check | Result |
| --- | --- |
| TypeScript and Vite production build | Passed |
| API, cache and seat layout tests | 29 passed, 0 failed, 0 skipped |
| Playwright with installed Chrome | 6 passed, 0 failed |
| Hosted PostgreSQL 17.2 smoke check | Admin login, seven listings and logout succeeded |
| Hosted Upstash Redis | Three consecutive preview requests returned 200 with MISS, HIT and HIT |

## Reproduce

Run `npm ci`, `npm run coverage`, `npm run build`, `npx playwright install chromium` and `npm run test:ui` in sequence. No hosted credentials are required. Use the [setup guide](../README.md) to run the app independently.

## Race and failure checks

| Scenario | Observed result |
| --- | --- |
| 32 concurrent HTTP requests for 4 seats | 4 created, 28 conflicts, seats 1–4 occupied exactly once |
| Two users request [1, 2] and [2, 3] | One complete pair sold, one conflict |
| One seat already sold in groups of three and four | Both groups received 409 without consuming any other seats |
| Two overlapping five-seat holds | One 201 and one 409. A different owner could neither take the seats nor use the winning hold. |
| Three-seat hold expires while another buyer waits for the event lock | The waiting buyer acquired all three seats on the first attempt |
| Two groups of three compete for four standing passes | One hold succeeded, one returned 409. The other zone and all assigned seats remained separately bookable. |
| Standing payment fails after an expired hold is reclaimed | The next customer could book the full zone |
| Simulated payment issue retried with the same key | Two 402 responses, one cancelled receipt and the whole group released |
| Paid ticket cancelled on Friday | Refund estimate fell on Wednesday through Thursday of the following week |
| Catalog cache unavailable in the test fixture | PostgreSQL supplied fresh data and the response reported BYPASS |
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
| app.ts | 95.88% | 78.26% | 80.00% |
| auth.ts | 100% | 96.15% | 100% |
| bookings.ts | 100% | 92.50% | 100% |
| cache.ts | 81.11% | 90.91% | 62.50% |
| checkout.ts | 100% | 96.61% | 100% |
| db.ts | 100% | 70% | 100% |
| events.ts | 99.56% | 90.91% | 100% |
| problem.ts | 100% | 100% | 100% |
| reviews.ts | 100% | 90.91% | 100% |
| Combined | 97.51% | 91.18% | 94.37% |

## Browser journeys

- Discover an event, preview two seats in full screen, switch to the seated avatar, register, pay, reload, cancel and post a review.
- Select five adjacent seats, lose the middle one to another buyer, accept an alternative row and simulate a payment issue. Verify that only the rival buyer's seat remains occupied.
- On a 390 × 844 viewport, filter categories and prices, recover from an empty search and inspect a seat.
- Sign in as an organizer, create a zero-capacity event, add seats, rename it and remove it.
- Create a standing-only concert with two zones, book three passes for the rear lawn and cancel the group.
- On mobile, switch from numbered seats to a standing zone, update the pass count and return to the seat map.

The browser suite writes screenshots to `test-results/`. Selected images are included in the [README](../README.md).
