CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text UNIQUE NOT NULL,
 password text NOT NULL,
 role text NOT NULL CHECK(role IN ('fan','admin'))
);
CREATE TABLE IF NOT EXISTS sessions (
 digest text PRIMARY KEY,
 owner uuid NOT NULL REFERENCES users,
 expires timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 code text UNIQUE NOT NULL,
 name text NOT NULL,
 venue text NOT NULL,
 category text NOT NULL,
 date timestamptz NOT NULL,
 price numeric(10,2) NOT NULL CHECK(price>=0),
 seats integer NOT NULL CHECK(seats BETWEEN 0 AND 10000),
 deleted boolean NOT NULL DEFAULT false,
 sample boolean NOT NULL DEFAULT false,
 art integer NOT NULL DEFAULT 4
);
CREATE INDEX IF NOT EXISTS upcoming ON events(date) WHERE NOT deleted;

CREATE TABLE IF NOT EXISTS bookings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner uuid NOT NULL REFERENCES users,
 event_id uuid NOT NULL REFERENCES events,
 tickets integer NOT NULL CHECK(tickets>0),
 seats integer[] NOT NULL CHECK(cardinality(seats)=tickets),
 unit_price numeric(10,2) NOT NULL,
 booked_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','cancelled')),
 retry_key text,
 payload text NOT NULL,
 UNIQUE(owner,event_id,retry_key),
 UNIQUE(id,event_id)
);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS total numeric(14,2)
 GENERATED ALWAYS AS (unit_price*tickets) STORED;

CREATE TABLE IF NOT EXISTS claims (
 event_id uuid NOT NULL,
 seat integer NOT NULL CHECK(seat>0),
 booking uuid NOT NULL,
 FOREIGN KEY (booking,event_id) REFERENCES bookings(id,event_id),
 PRIMARY KEY (event_id,seat)
);
CREATE INDEX IF NOT EXISTS claims_by_booking ON claims(booking);

CREATE OR REPLACE VIEW receipts AS
 SELECT b.id,b.owner,b.event_id AS "eventId", b.tickets,b.seats,b.status,
 b.booked_at AS "bookedAt",b.total::float AS total,
 e.name,e.venue,e.date,e.art,e.category
 FROM bookings b JOIN events e ON e.id=b.event_id;

CREATE OR REPLACE VIEW catalog AS
 SELECT id,code,name,venue,category,date,price::float AS price,seats,art,
 seats-cardinality(taken) AS available,taken
 FROM events CROSS JOIN LATERAL (
   SELECT ARRAY(SELECT seat FROM claims WHERE event_id=events.id ORDER BY seat) AS taken
 ) inventory WHERE NOT deleted;
