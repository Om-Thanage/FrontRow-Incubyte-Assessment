# Frontrow

[Try Frontrow](https://frontrow.omthanage.dev) · Payments and refunds are simulated.

Frontrow is a ticket booking app for live events. Explore the lineup, see the view from a particular row, pick seats together and review the total before confirming. Organizers can publish a lineup, change prices, add capacity and see how many seats are booked, held and free.

![Discover the sample lineup](docs/discover.png)

## Run locally

Use Node.js 24.12 or newer on the 24.x line, npm and a dedicated PostgreSQL database. The API and the React app share one origin. No separate frontend server is needed.

1. Run `npm ci` in the project root.
2. Supply a hosted PostgreSQL URL or start an empty database locally. For example, with Docker running, the command below creates a local development database with a persistent volume and a loopback-only port.

   ```sh
   docker run --name frontrow-pg -e POSTGRES_PASSWORD=local-only -e POSTGRES_DB=frontrow -p 127.0.0.1:5432:5432 -v frontrow-data:/var/lib/postgresql/data -d postgres:17
   ```

3. Create an untracked `.env.local` in the project root. These values work with the local example. Replace the URL and use unique credentials for a hosted setup. Use your provider's TLS settings.

   ```dotenv
   DATABASE_URL=postgresql://postgres:local-only@127.0.0.1:5432/frontrow
   ADMIN_EMAIL=organizer@example.com
   ADMIN_PASSWORD=change-this-local-password
   SEED=true
   ```

4. To enable caching, add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from a dedicated [Upstash Redis database](https://upstash.com/docs/redis/overall/getstarted) to the server environment. The app still works directly against PostgreSQL when Redis is absent or unavailable. Use a separate Redis database for each environment.

5. Run `npm run dev` and visit [localhost:3000](http://localhost:3000). For a production build run `npm run build` followed by `npm start`. The build checks TypeScript and bundles React, Tailwind and the local fonts. The server defaults to 127.0.0.1 and accepts `HOST` and `PORT` overrides.

Startup applies [the schema](server/schema.sql). The database role needs permission to create tables, views and indexes in the public schema. With `SEED=true` the server inserts seven fictional events relative to first launch. Existing codes are skipped on restart. Admin settings create an account once. Changing the variables later does not reset an existing password or promote a registered fan.

## Account settings

Fans and organizers can open [Account](https://frontrow.omthanage.dev/#account) from their profile in the header. See [desktop](docs/account.png) and [mobile](docs/account-mobile.png).

- **Change email** verifies the current password and sends an eight-digit code to the new inbox. Enter it in the same session within ten minutes. Until verification succeeds, the existing address remains valid.
- **Change password** checks the current password. **Forgot password?** on the sign-in form sends a single-use code to the existing inbox. A reset signs out every session and keeps two-factor authentication enabled.
- **Two-factor authentication** works with an authenticator app. Scan the QR code or enter the setup key, confirm the six-digit code and save the eight recovery codes. Each works once. Use a fresh code for sign-in and security changes.
- **Active sessions** shows the browser, platform, sign-in time and expiry. Sign out a single session or all others. Changes to the email, password or authenticator sign out other sessions.

Local startup also applies [the account migration](server/account.sql). Set `ACCOUNT_KEY` to 32 random bytes encoded as 64 hex characters. Generate it once per database and keep it private and backed up. Every server using that database needs the same key to decrypt enrolled authenticators. For outbound messages set `RESEND_API_KEY` and `MAIL_FROM` to a verified sender address. Without a sender the email routes return 503. Tests use an isolated mailbox.

## Deploy on Vercel

Use the Vite preset and Node.js 24 or newer. Initialize PostgreSQL and the administrator once with the local startup procedure. Configure the account variables above alongside `DATABASE_URL`, `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the linked Vercel project. Store secrets as sensitive production variables. Keep the bootstrap credentials and provider claim links local. Run `vercel deploy --prod` from this directory.

Vercel serves the built assets from `dist` and routes `/api/*` and `/live` to the same Node function. Active WebSocket connections keep the inventory checks running. When an instance has been idle, the next request with an authorization header checks for overdue draws and offers. A quiet deployment may therefore delay a draw. PostgreSQL still checks hold expiry at booking time.

## Try a booking

1. Open **Show details** or an event photo. Read the lineup, performance description and community reviews. Signed-in fans can publish or edit one star rating and comment per event. These are open community opinions. Attendance is not verified.
2. Choose **Book tickets**. Hover or focus a seat, then expand the preview. Drag or use the arrow keys to look around. **See yourself** moves the camera behind the seated fan in lime. Use **Seat view** to return to eye level.
3. Choose **Sit together** for 2–6 adjacent seats. The suggestion prefers your row and never crosses an aisle. You can also pick seats individually. A sold seat in your selection triggers a conflict with a replacement option. You decide whether to accept the replacement.
4. Register or sign in, then select **Review & pay**. The full group is held for two minutes. Choose a simulated method and pay, or select **Simulate a payment issue** to try the refund path. Check **My bookings** and cancel a confirmed order before the start time.
5. Sign in with the bootstrap admin and open **Manage**. Create an event, add the performers and description, edit details, increase capacity or remove a listing.

### Standing admission

Open **Manage → New event → Admission**. Choose **Standing only** or keep numbered seats and use **Add standing zone**. Enter up to eight distinct zones in order from the stage, each with its own capacity and fixed price. **Edit event** lets you add zones to an existing listing. Once a zone has a confirmed booking or a live hold, you can grow its capacity while keeping its name, order and price.

Try **Nora Live → Book tickets → Standing zones** in a fresh sample database. Select a zone and quantity to keep the group in one area. The [floor plan](docs/standing.png) is illustrative. A pass reserves entry to the area and the exact spot depends on arrival. The 3D preview applies to numbered seats.

![Three-dimensional view from behind the selected seat](docs/immersive.png)

[Show details and reviews](docs/details.png) · [Cricket preview](docs/cricket.png) · [Checkout](docs/checkout.png)

![Seat map and perspective preview](docs/seats.png)

Three.js loads on demand and uses WebGL 2. On unsupported devices the seat map and checkout still work. The simulation uses twelve seats per row, two aisles, 1.1 m between rows and a 0.24 m riser. Seat coordinates determine the camera position, horizontal angle and distance to a stage or pitch. Actual venue geometry, obstructions and crowd height are unknown. [Mobile seat picker](docs/mobile.png)

![Confirmed ticket with cancellation control](docs/bookings.png)

### Flexible checkout and ticket exchange

1. Select two to six standard seats or standing passes at a paid event. In **Review & pay**, choose your seat under **Split with friends** and confirm the first simulated payment. The server commits the organizer's ticket and creates the invitation in one transaction. Copy the link and open it in a second browser profile. The organizer can reopen it in **My bookings**.
2. Friends have up to three minutes after the first payment, ending at showtime if earlier. Each share is confirmed independently. The organizer can release unpaid tickets early. Anyone signed in who has the link can claim an unpaid share. Links to localhost work on the same computer.
3. In **My bookings**, transfer an entire confirmed booking to another registered account by email. The transfer is immediate. The original payer receives any future refund. Only the original buyer holding their own paid booking can list it for resale. Other signed-in users can buy the entire listing on the event page at the original total. Resale and the seller's simulated refund share a database transaction.
4. Open a sold-out show's details to wait for a single standard seat or standing pass. When a booking is cancelled, the first eligible person in that section receives a private two-minute hold under **My bookings**. The background worker checks for expired offers and newly available inventory every ten seconds. Offers are in-app only.

Each account has one standard checkout window per show. Reopening checkout or changing seats during that window preserves the first deadline. A split replaces the original hold. After an incomplete window the account must wait until one minute past its deadline to start another hold (HTTP 429). Other buyers can claim expired inventory immediately. Completed purchases clear the window. These account-level limits cannot prevent someone using multiple accounts or repeatedly completing simulated purchases.

[Flexible checkout](docs/group.png) · [Mobile group](docs/group-mobile.png) · [Sales and access dashboard](docs/report.png)

### Finding seats and managing demand

- **Find seats by budget & viewing angle** filters standard blocks by total cost and maximum horizontal offset, then ranks them by distance and angle. Each event currently has one fixed rate for numbered seats.
- An organizer can configure accessible rows. In each of those rows the first position is a wheelchair space and the second is a companion seat. The space can be booked alone. Its companion requires the space in the same order. These bookings stay together through payment and transfer. The model assumes designated spaces in the venue and does not certify physical access.
- Enable **Randomized waiting room** on a listing. Draws start about 30 seconds after the first entrant joins. Each admitted account gets five minutes to start a reservation. **Sales & access** shows occupied places, orders, simulated sales, refunds, waitlist size and queue size. Staff can also draw a batch immediately or cancel a show and schedule refunds for all confirmed paid tickets.
- Staff can give a registered account fan priority. Each draw reserves one quarter of invitations rounded up for randomly selected priority entrants. Everyone remaining competes for the remaining slots. The organizer may add a public Spotify artist link. Eligibility is managed by the organizer. The app collects no streaming data. Two illustrative reviews on each seeded event are labeled and stored separately from real feedback.
- WebSocket clients receive a refresh signal without personal data. The browser reads the updated state through the regular API. The open picker also polls as a fallback. Live broadcasts currently cover one server process. Scaling out would require a shared channel across instances.

## API

Express 5 runs TypeScript directly on Node. PostgreSQL stores accounts, sessions, events, receipts and active seat claims. Requests and responses use JSON. Register or sign in to get a token, then send `Authorization: Bearer <token>`. Tokens expire after 24 hours and are revocable. Passwords use salted scrypt hashes. The app keeps the token in session storage and the database keeps its digest.

| Method and path | Access | Behaviour |
| --- | --- | --- |
| POST /api/auth/register, POST /api/auth/login | Public | Send email and password. Registration creates a fan. |
| POST /api/auth/logout | Signed in | Revoke the current token |
| POST /api/auth/forgot, /api/auth/reset | Public | Request a reset code and submit it with the email and new password |
| GET /api/account | Signed in | Account details, two-factor status and active sessions |
| POST /api/account/email, /api/account/email/confirm | Signed in | Request and confirm an address change |
| POST /api/account/password | Signed in | Check current credentials and change the password |
| POST /api/account/totp/start, /enable, /disable | Signed in | Enroll, confirm or remove an authenticator |
| DELETE /api/account/sessions/:sid | Signed in | Revoke another session by its public ID or use `others` |
| GET /api/preview | Public | Upcoming sample events only |
| GET /api/events | Signed in | Upcoming events, capacity, available count and occupied seat numbers |
| GET /api/events/search | Signed in | Combine q, name, venue, category, from, to, minPrice and maxPrice |
| POST /api/events | Admin | Create a listing |
| PUT /api/events/:id | Admin | Change one or more details. Capacity has a separate endpoint. |
| POST /api/events/:id/add-seats | Admin | Increase capacity with `{"seats":50}` |
| DELETE /api/events/:id | Admin | Archive a listing without confirmed tickets. Codes remain reserved. |
| GET /api/preview/events/:id/reviews | Public | Anonymized reviews for a sample listing |
| GET, PUT /api/events/:id/reviews | Signed in | Read community reviews or save a rating from 1 to 5 and a comment up to 800 characters |
| POST /api/events/:id/holds | Signed in | Submit 1–6 tickets, expectedPrice and either explicit seats or a zone name. Returns a hold ID and the current window deadline. |
| DELETE /api/events/:id/holds/:hold | Owner | Release a hold early |
| POST /api/events/:id/book | Signed in | Send `{"tickets":2}` for first available seats or `{"tickets":2,"seats":[16,17],"expectedPrice":1499}` for B4 and B5 |
| GET /api/bookings/me | Signed in | Confirmed and cancelled receipts for the current user |
| POST /api/bookings/:id/cancel | Owner | Cancel the entire booking once before start |
| POST /api/events/:id/groups | Hold owner | Send holdId, expectedPrice and payShare (one-based, in seat order) to confirm the first ticket and start a group |
| GET, DELETE /api/groups/:id | Signed in, leader for DELETE | Read shares or release unpaid tickets |
| POST /api/groups/:id/pay | Signed in | Submit the share number. A repeat by the same payer returns the existing receipt. |
| POST, DELETE /api/events/:id/waitlist | Signed in | Join one section per event or leave the list |
| GET /api/activity | Signed in | Read current offers, groups and waitlist entries |
| GET, POST /api/events/:id/queue | Signed in | Read admission status or enter the draw |
| POST /api/events/:id/priority, /draw, /cancel | Admin | Grant priority by email, run a draw or cancel and refund a show |
| GET /api/events/:id/analytics | Admin | Sales, refunds and audience counts |
| POST /api/bookings/:id/transfer, /listing | Holder | Transfer by email or set listed to true or false |
| GET /api/events/:id/resale, POST /api/bookings/:id/buy | Signed in | Read listings and buy at the expected total |

Example event payload

```json
{
  "code": "JAZZ-01",
  "name": "Late Night Quartet",
  "venue": "Studio One, Pune",
  "category": "Music",
  "date": "2030-04-02T19:30:00+05:30",
  "performers": "Amar Sen Quartet, Nina Vale",
  "description": "Two live sets and a guest vocalist.",
  "price": 799.50,
  "seats": 96,
  "art": 5
}
```

Prices are in INR with up to two decimal places. Dates include a timezone offset. Search dates are inclusive Indian calendar dates in YYYY-MM-DD format. The SPA filters the loaded collection locally. The server search route supports direct clients. Numbered seat capacity ranges from 0 to 10,000. Optional artwork IDs range from -1 to 5.

For mixed admission, add `"zones":[{"name":"Fan pit","capacity":80,"price":2499}]` to the event payload. Each zone holds 1–10,000 passes. For standing only, set seats and the unused seat price to zero. To hold a group, send `{"zone":"Fan pit","tickets":3,"expectedPrice":2499}`, then include the same selection with the hold ID and payment method when booking. Standing passes share the transaction and uniqueness rules of numbered seats. The server allocates internal inventory numbers above 10,000 in separate blocks for each zone. The catalog shows remaining quantities and receipts show zone names. No standing position is assigned.

## Why the last seat can only sell once

A booking takes a PostgreSQL row lock on its event. The next statement reads current inventory after the preceding writer commits. Receipt and claim inserts share the same connection and transaction. PostgreSQL enforces a primary key on the event and seat pair. A failed group releases every change on rollback.

Availability is capacity minus active claims. Cancellation checks ownership and start time, conditionally updates the receipt and removes claims for that booking. A later cancellation cannot free another buyer's seats. The stored total uses the unit price captured at confirmation. A stale expected price returns HTTP 409.

Clients may send an `Idempotency-Key` header per order. A repeat with the same owner, event, key and payload returns the receipt with HTTP 200. Changed payloads conflict. New orders return HTTP 201. Invalid input returns 400, missing authentication 401, insufficient access 403 and missing resources 404.

Seat selection is a preview. The open picker requests fresh data every 6.5 seconds. At checkout the server locks the event, checks the whole group and reserves every seat or rolls back. A replacement hold for the same account and event supersedes the earlier hold. Expired holds stop blocking inventory immediately. A later reservation reclaims their rows. Confirmation checks the owner, seats, price and expiry before converting a hold to claims in a single transaction. Direct quantity-only bookings remain available through the API and respect other customers' holds. Serializing writes per event keeps the cancellation and inventory rules simple. Popular events would eventually need shorter lock times, finer-grained seat allocation or admission control. See [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS) and the [Ticketmaster design discussion](https://www.hellointerview.com/learn/system-design/problem-breakdowns/ticketmaster).

### Payments and refunds

Checkout is a simulation. No payment details are collected, no gateway is contacted and no funds move. For a held order, pass the same seats, tickets, expectedPrice, holdId and payment (UPI, Card or Net banking) to the booking endpoint. The browser uses the hold ID as its retry key. A simulated post-debit failure (`simulateIssue: true`) returns 402, releases the seats and records one cancelled receipt. Both this case and cancellation of a priced ticket produce a simulated refund window of three to four weekdays from the Indian cancellation date. The estimate excludes weekends and does not model bank holidays. A pre-payment conflict incurs no charge or refund.

### Cache and error handling

Only fixed catalog reads use Redis. Guest samples and signed-in listings use separate keys with a 15-second expiry. A revision check prevents late reads from repopulating the cache after invalidation. Invalidation is asynchronous, so cached availability is advisory. The active picker bypasses Redis, and PostgreSQL alone decides whether a write succeeds. The `X-Catalog-Cache` response header reports HIT, MISS or BYPASS when configured.

The API returns JSON errors. A simulated payment issue returns 402, oversized payloads 413 and unsupported encodings 415. Recognized database outages and lock timeouts return 503. Unexpected failures return 500 without exposing SQL. After a network error, check **My bookings** before starting another checkout.

## Verification

```sh
npm test
npm run coverage
npm run build
npx playwright install chromium
npm run test:ui
```

The tests start a temporary PostgreSQL server with a random password and override DATABASE_URL for the child process. Run as a regular user. The default test database port is 55440 and can be changed with TEST_PORT. Browser tests serve the built client on port 4178. For an installed Chrome browser set BROWSER_CHANNEL to chrome. The rollback and duplicate tests intentionally trigger database errors. See the [test report](docs/test-report.md) and [CI workflow](.github/workflows/check.yml).

## My AI Usage

Codex implemented account settings for both roles and wrote tests covering email verification, password resets, two-factor replay, session isolation and recovery codes. The browser test intercepts the email provider request locally.

Codex configured the Vercel deployment, added a test for delayed admission draws and fixed a catalog cache bypass caused by the routing query parameter.

Codex implemented flexible payments, fan invitations, randomized admission, event operations, seat recommendations, transfers, resale, live updates, sample reviews and waitlist offers. Tests included simultaneous resale attempts and separate browser sessions paying for the same group.

Codex also implemented the standing zone editor and purchase flow. The standing inventory tests check competing groups, zone changes during a hold and release after payment failure. The floor plan represents the organizer's zone order and does not model actual venue dimensions.

OpenAI Codex read the requirements, proposed the structure and wrote the application, tests, setup instructions and documentation. It ran the tests and inspected browser screenshots. OpenAI image generation produced the sample event artwork. Codex subsequently implemented the Three.js scene, hosted Redis caching, adjacent group selection, reviews and simulated checkout. Browser tests exercised an overlapping purchase and recovery with a second buyer. The project direction included a seat-level preview, concurrent booking checks and hosted PostgreSQL.

The database choice changed during development. The first test fixture assumed SQLite. Switching to PostgreSQL made it possible to exercise row locking through pooled connections. The tests check observable outcomes, including a forced failure during claim insertion. Reviewing rendered screenshots also caught an offset between the simulated camera and the viewer, plus crowded mobile seat controls.

AI assistance made it practical to iterate on the API and interaction design together. The most useful checks were the ones that could contradict the proposed implementation. A passing burst test gives evidence for the tested contention cases. It does not establish production throughput, and a rendered preview cannot establish the view in a real venue.
