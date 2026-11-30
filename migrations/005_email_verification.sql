ALTER TABLE users ADD COLUMN email_verified_at timestamptz;

CREATE TABLE pending_signups (
  email text PRIMARY KEY,
  browser_hash text NOT NULL UNIQUE,
  name text NOT NULL,
  password text NOT NULL,
  code_hash text NOT NULL,
  code_expires timestamptz NOT NULL,
  resend_at timestamptz NOT NULL,
  expires timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  sends integer NOT NULL DEFAULT 1 CHECK (sends BETWEEN 1 AND 8)
);
ALTER TABLE pending_signups ENABLE ROW LEVEL SECURITY;
CREATE INDEX pending_signups_expiry ON pending_signups(expires);
