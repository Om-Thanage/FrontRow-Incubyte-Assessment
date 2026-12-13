# Verification report

Local run on 13 December 2026, Windows x64, Node.js 24.15.0. The automated suites used an isolated PostgreSQL process per run. The hosted database was checked separately.

| Check | Result |
| --- | --- |
| TypeScript and Vite production build | Passed |
| Account, API, cache, WebSocket and seat layout tests | 45 passed, 0 failed, 0 skipped |
| Playwright with installed Chrome | 10 passed, 0 failed |
| Live app | WebSocket opened and seven sample events each had two labeled reviews |
| Hosted PostgreSQL 17.2 smoke check | Admin login, seven listings and logout succeeded |
| Hosted Upstash Redis | Three consecutive preview requests returned 200 with MISS, HIT and HIT |
| [Vercel deployment](https://frontrow.omthanage.dev) | Verified HTTPS, seven public shows, Redis HIT and MISS, HTTP 401 for anonymous requests to the private catalog and a WebSocket connection. Chrome rendered the 3D preview and opened the admin dashboard after sign-in. |

## Reproduce

Run `npm ci`, `npm run coverage`, `npm run build`, `npx playwright install chromium` and `npm run test:ui` in sequence. No hosted credentials are required. Use the [setup guide](../README.md) to run the app independently.

## Race and failure checks

| Scenario | Observed result |
| --- | --- |
| Two concurrent uses of a single password reset code | One success and one rejection. Existing sessions stopped working. |
| Two concurrent sign-ins with one authenticator code | One session created and the replay rejected |
| Verification from another session | Email unchanged until the original session supplied the correct code |
| Attempt to revoke a different account’s session | Rejected. The owner could revoke it using its public ID. |
| 32 concurrent HTTP requests for 4 seats | 4 created, 28 conflicts, seats 1–4 occupied exactly once |
| Two users request [1, 2] and [2, 3] | One complete pair sold, one conflict |
| One seat already sold in groups of three and four | Both groups received 409 without consuming any other seats |
| Two overlapping five-seat holds | One 201 and one 409. A different owner could neither take the seats nor use the winning hold. |
| Three-seat hold expires while another buyer waits for the event lock | The waiting buyer acquired all three seats on the first attempt |
| Two groups of three compete for four standing passes | One hold succeeded, one returned 409. The other zone and all assigned seats remained separately bookable. |
| Standing payment fails after an expired hold is reclaimed | The next customer could book the full zone |
| A split payment is submitted twice | One booking ID returned, a different payer could not buy the same share |
| Group creation without the first payment | Rejected. Selecting a share confirms that ticket and creates a three-minute invitation. |
| The same customer changes seats, releases them and reopens checkout | The original deadline stayed fixed. After expiry the same user received 429 during cooldown and a different buyer secured the ticket. |
| An unpaid standing share expires and another customer holds it | The original group cannot claim the new hold |
| Two simultaneous resale purchases | One 201 and one 409. The seller received a simulated refund at the original price. |
| An offer expires with a second fan waiting | The worker assigned the next fan a private offer in the same section |
| Show cancelled after a transfer | All confirmed tickets cancelled once and the refund window remained visible |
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
| account.ts | 96.15% | 80.82% | 96.88% |
| app.ts | 96.52% | 82.76% | 85.71% |
| auth.ts | 100% | 77.08% | 100% |
| bookings.ts | 100% | 91.11% | 100% |
| cache.ts | 81.72% | 91.30% | 66.67% |
| checkout.ts | 98.77% | 96.47% | 100% |
| db.ts | 100% | 70% | 100% |
| events.ts | 99.26% | 92.98% | 95.24% |
| exchange.ts | 95.62% | 84.38% | 100% |
| groups.ts | 97.18% | 79.49% | 100% |
| live.ts | 97.83% | 81.82% | 66.67% |
| problem.ts | 100% | 100% | 100% |
| queue.ts | 100% | 83.33% | 100% |
| reviews.ts | 100% | 90.91% | 100% |
| security.ts | 88.50% | 87.88% | 90.91% |
| tickets.ts | 100% | 88.89% | 100% |
| waitlist.ts | 90.53% | 70.00% | 90.00% |
| Combined | 96.08% | 85.77% | 92.98% |

## Browser journeys

- Change a sign-in email and password, revoke a second session, enroll an authenticator, reset the password and sign in with a recovery code. An isolated mailbox captures the provider request. This checks the application flow without delivering external email.
- Open a group invitation in a second browser session, pay for separate seats, release one share and transfer another.
- Verify the checkout confirmation and release control use 14px text with 16px between them at 390px and 1440px viewport widths.
- Join a waiting room, reserve a wheelchair space with a companion, verify sales and cancel the entire event.
- Wait for a sold-out show, claim a cancellation and resell the ticket at its original price.

- Discover an event, preview two seats in full screen, switch to the seated avatar, register, pay, reload, cancel and post a review.
- Select five adjacent seats, lose the middle one to another buyer, accept an alternative row and simulate a payment issue. Verify that only the rival buyer's seat remains occupied.
- On a 390 × 844 viewport, filter categories and prices, recover from an empty search and inspect a seat.
- Sign in as an organizer, create a zero-capacity event, add seats, rename it and remove it.
- Create a standing-only concert with two zones, book three passes for the rear lawn and cancel the group.
- On mobile, switch from numbered seats to a standing zone, update the pass count and return to the seat map.

The browser suite writes screenshots to `test-results/`. Selected images are included in the [README](../README.md).
