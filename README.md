# Frontrow

Frontrow is a ticket booking app for live events. Explore the lineup, see the view from a particular row, pick seats together and review the total before confirming. Organizers can publish events, change prices and add capacity.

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

4. Run `npm run dev` and visit [localhost:3000](http://localhost:3000). For a production build run `npm run build` followed by `npm start`. The build checks TypeScript and bundles React, Tailwind and the local fonts. The server defaults to 127.0.0.1 and accepts `HOST` and `PORT` overrides.

Startup applies [the schema](server/schema.sql). The database role needs permission to create tables, views and indexes in the public schema. With `SEED=true` the server inserts seven fictional events relative to first launch. Existing codes are skipped on restart. Admin settings create an account once. Changing the variables later does not reset an existing password or promote a registered fan.

### Try a booking

1. Choose **Book tickets**. Move over a seat or focus it with the keyboard to preview the angle. Select B4 and B5 or use the quantity controls. Select seats explicitly if sitting together matters.
2. Sign in or create an account with an email and a password of 8–128 characters. Confirm the order, reload **My bookings**, then cancel before the start time.
3. For a race, open a second browser profile and choose the same seat with another account. Confirm both. One buyer wins and the other gets an updated map or a conflict message.
4. Sign in with the bootstrap admin account and open **Manage** to create an event, edit details, add seats or remove a listing.

![Seat map and perspective preview](docs/seats.png)

The simulation uses twelve seats per row, two aisles, 1.1 m between rows and a 0.24 m riser. Seat coordinates determine the camera position, horizontal angle and distance to a stage or pitch. Actual venue geometry, obstructions and crowd height are unknown. [Mobile seat picker](docs/mobile.png)

![Confirmed ticket with cancellation control](docs/bookings.png)

## API

Express 5 runs TypeScript directly on Node. PostgreSQL stores accounts, sessions, events, receipts and active seat claims. Requests and responses use JSON. Register or sign in to get a token, then send `Authorization: Bearer <token>`. Tokens expire after 24 hours and are revocable. Passwords use salted scrypt hashes. The app keeps the token in session storage and the database keeps its digest.

| Method and path | Access | Behaviour |
| --- | --- | --- |
| POST /api/auth/register, POST /api/auth/login | Public | Send email and password. Registration creates a fan. |
| POST /api/auth/logout | Signed in | Revoke the current token |
| GET /api/preview | Public | Upcoming sample events only |
| GET /api/events | Signed in | Upcoming events, capacity, available count and occupied seat numbers |
| GET /api/events/search | Signed in | Combine q, name, venue, category, from, to, minPrice and maxPrice |
| POST /api/events | Admin | Create a listing |
| PUT /api/events/:id | Admin | Change one or more details. Capacity has a separate endpoint. |
| POST /api/events/:id/add-seats | Admin | Increase capacity with `{"seats":50}` |
| DELETE /api/events/:id | Admin | Archive a listing without confirmed tickets. Codes remain reserved. |
| POST /api/events/:id/book | Signed in | Send `{"tickets":2}` for first available seats or `{"tickets":2,"seats":[16,17],"expectedPrice":1499}` for B4 and B5 |
| GET /api/bookings/me | Signed in | Confirmed and cancelled receipts for the current user |
| POST /api/bookings/:id/cancel | Owner | Cancel the entire booking once before start |

Example event payload

```json
{
  "code": "JAZZ-01",
  "name": "Late Night Quartet",
  "venue": "Studio One, Pune",
  "category": "Music",
  "date": "2030-04-02T19:30:00+05:30",
  "price": 799.50,
  "seats": 96,
  "art": 5
}
```

Prices are in INR with up to two decimal places. Dates include a timezone offset. Search dates are inclusive Indian calendar dates in YYYY-MM-DD format. The SPA filters the loaded collection locally. The server search route supports direct clients. Capacity ranges from 0 to 10,000. Optional artwork IDs range from -1 to 5.

## Why the last seat can only sell once

A booking takes a PostgreSQL row lock on its event. The next statement reads current inventory after the preceding writer commits. Receipt and claim inserts share the same connection and transaction. PostgreSQL enforces a primary key on the event and seat pair. A failed group releases every change on rollback.

Availability is capacity minus active claims. Cancellation checks ownership and start time, conditionally updates the receipt and removes claims for that booking. A later cancellation cannot free another buyer's seats. The stored total uses the unit price captured at confirmation. A stale expected price returns HTTP 409.

Clients may send an `Idempotency-Key` header per order. A repeat with the same owner, event, key and payload returns the receipt with HTTP 200. Changed payloads conflict. New orders return HTTP 201. Invalid input returns 400, missing authentication 401, insufficient access 403 and missing resources 404.

Seat selection is a preview. The open picker polls every ten seconds and the server decides availability at confirmation. There is no payment or timed hold. Serializing writes per event keeps the cancellation and inventory rules simple. Popular events would eventually need shorter lock times, finer-grained seat allocation or admission control. See [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS) and the [Ticketmaster design discussion](https://www.hellointerview.com/learn/system-design/problem-breakdowns/ticketmaster).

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

OpenAI Codex read the requirements, proposed the structure and wrote the application, tests, setup instructions and documentation. It ran the tests and inspected browser screenshots. OpenAI image generation produced the sample event artwork. The project direction included a seat-level preview, concurrent booking checks and hosted PostgreSQL.

The database choice changed during development. The first test fixture assumed SQLite. Switching to PostgreSQL made it possible to exercise row locking through pooled connections. The tests check observable outcomes, including a forced failure during claim insertion. Reviewing rendered screenshots also caught an offset between the simulated camera and the viewer, plus crowded mobile seat controls.

AI assistance made it practical to iterate on the API and interaction design together. The most useful checks were the ones that could contradict the proposed implementation. A passing burst test gives evidence for the tested contention cases. It does not establish production throughput, and a rendered preview cannot establish the view in a real venue.
