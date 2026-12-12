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
 art integer NOT NULL DEFAULT 4
);
CREATE INDEX IF NOT EXISTS upcoming ON events(date) WHERE NOT deleted;

CREATE OR REPLACE VIEW catalog AS
 SELECT id,code,name,venue,category,date,price::float AS price,seats,art,
 seats AS available, ARRAY[]::integer[] AS taken
 FROM events WHERE NOT deleted;
