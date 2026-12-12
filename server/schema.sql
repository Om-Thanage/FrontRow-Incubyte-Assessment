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
ALTER TABLE events ADD COLUMN IF NOT EXISTS performers text NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS zones jsonb NOT NULL DEFAULT '[]';
ALTER TABLE events ADD COLUMN IF NOT EXISTS access_rows int NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS waiting_room boolean NOT NULL DEFAULT false;
ALTER TABLE events ADD COLUMN IF NOT EXISTS batch_size int NOT NULL DEFAULT 10;
ALTER TABLE events ADD COLUMN IF NOT EXISTS spotify text NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS next_draw timestamptz;
CREATE TABLE IF NOT EXISTS admissions (
 event_id uuid REFERENCES events, owner uuid REFERENCES users,
 priority boolean NOT NULL DEFAULT false, joined timestamptz, admitted_until timestamptz,
 PRIMARY KEY(event_id,owner)
);
CREATE TABLE IF NOT EXISTS waitlist (
 event_id uuid REFERENCES events, owner uuid REFERENCES users,
 zone text, joined timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(event_id,owner)
);
CREATE TABLE IF NOT EXISTS sample_reviews (
 event_id uuid REFERENCES events, slot integer, rating int NOT NULL, comment text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(event_id,slot)
);
CREATE TABLE IF NOT EXISTS reviews (
 event_id uuid NOT NULL REFERENCES events,
 owner uuid NOT NULL REFERENCES users,
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
 comment text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(event_id,owner)
);

CREATE TABLE IF NOT EXISTS holds (
 event_id uuid NOT NULL REFERENCES events,
 seat integer NOT NULL CHECK(seat>0),
 owner uuid NOT NULL REFERENCES users,
 hold_id uuid NOT NULL,
 expires timestamptz NOT NULL,
 PRIMARY KEY(event_id,seat)
);
CREATE INDEX IF NOT EXISTS hold_lookup ON holds(hold_id);
-- Keep the deadline even if someone releases and reselects the same seats.
CREATE TABLE IF NOT EXISTS checkout_windows (
 event_id uuid REFERENCES events, owner uuid REFERENCES users, hold_id uuid NOT NULL,
 deadline timestamptz NOT NULL, split boolean NOT NULL DEFAULT false,
 PRIMARY KEY(event_id,owner)
);
CREATE INDEX IF NOT EXISTS window_hold ON checkout_windows(hold_id);
ALTER TABLE holds ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'regular';
ALTER TABLE holds ADD COLUMN IF NOT EXISTS zone text;
ALTER TABLE holds ADD COLUMN IF NOT EXISTS price numeric(10,2);
CREATE TABLE IF NOT EXISTS split_groups (
 id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES events, leader uuid NOT NULL REFERENCES users,
 zone text, price numeric(10,2) NOT NULL, expires timestamptz NOT NULL
);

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
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_from date;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_by date;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS zone text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payer uuid REFERENCES users;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS original_key text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS listed boolean NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reason text;
CREATE TABLE IF NOT EXISTS shares (
 group_id uuid REFERENCES split_groups, ordinal int, seat int NOT NULL,
 booking uuid UNIQUE REFERENCES bookings,
 PRIMARY KEY(group_id,ordinal), UNIQUE(group_id,seat)
);
ALTER TABLE split_groups ADD COLUMN IF NOT EXISTS leader_share int;

CREATE TABLE IF NOT EXISTS claims (
 event_id uuid NOT NULL,
 seat integer NOT NULL CHECK(seat>0),
 booking uuid NOT NULL,
 FOREIGN KEY (booking,event_id) REFERENCES bookings(id,event_id),
 PRIMARY KEY (event_id,seat)
);
CREATE INDEX IF NOT EXISTS claims_by_booking ON claims(booking);

CREATE OR REPLACE VIEW receipts AS
 SELECT b.id,b.owner,b.event_id AS "eventId", b.tickets,
 CASE WHEN b.zone IS NULL THEN b.seats ELSE '{}'::int[] END AS seats,b.status,
 b.booked_at AS "bookedAt",b.total::float AS total,
 e.name,e.venue,e.date,e.art,e.category,
 b.refund_from::text AS "refundFrom",b.refund_by::text AS "refundBy", b.payment,b.zone,
 b.listed,b.reason,coalesce(b.payer<>b.owner,false) AS gifted
 FROM bookings b JOIN events e ON e.id=b.event_id;

CREATE OR REPLACE VIEW catalog AS
 SELECT id,code,name,venue,category,date,price::float AS price,seats,art,
 seats+coalesce((SELECT sum((z->>'capacity')::int) FROM jsonb_array_elements(zones) z),0)::int
   -cardinality(taken) AS available,taken,performers,description,held,zones,
   access_rows AS "accessRows",waiting_room AS "waitingRoom",batch_size AS "batchSize",spotify
 FROM events CROSS JOIN LATERAL (
   SELECT ARRAY(SELECT seat FROM holds WHERE event_id=events.id AND expires>statement_timestamp() ORDER BY seat) AS held
 ) provisional CROSS JOIN LATERAL (
   SELECT ARRAY(SELECT seat FROM claims WHERE event_id=events.id
     UNION ALL SELECT unnest(held) ORDER BY seat) AS taken
 ) inventory WHERE NOT deleted;
