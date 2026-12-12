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
