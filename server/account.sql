ALTER TABLE sessions ADD COLUMN IF NOT EXISTS sid uuid DEFAULT gen_random_uuid();
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device text NOT NULL DEFAULT 'Earlier session';
CREATE INDEX IF NOT EXISTS session_owners ON sessions(owner);
CREATE UNIQUE INDEX IF NOT EXISTS public_session_ids ON sessions(sid);

ALTER TABLE users ADD COLUMN IF NOT EXISTS totp text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_step bigint;
ALTER TABLE users ADD COLUMN IF NOT EXISTS backups text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS account_codes (
 owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 purpose text NOT NULL CHECK (purpose IN ('email','reset','setup')),
 proof text NOT NULL,
 target text,
 session_digest text,
 expires timestamptz NOT NULL,
 PRIMARY KEY (owner,purpose)
);
CREATE TABLE IF NOT EXISTS auth_limits (
 bucket text PRIMARY KEY,
 hits integer NOT NULL,
 until_time timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_expiry ON auth_limits(until_time);
