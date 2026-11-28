-- Single sign-on (worker/src/sso.js): the sign-ons joined to an account,
-- and what an account agreed to at sign-up.
--
-- The worker makes these same tables itself the first time one is needed
-- (ensureSsoTables), because the deploy does not run migrations. Every
-- statement here is IF NOT EXISTS, so applying this file before or after
-- that changes nothing.

-- One row per provider account that signs in to one of ours. `subject` is
-- the provider's own id for the person (it never changes; their address
-- can). `email` is the address the provider vouched for when it was joined.
CREATE TABLE IF NOT EXISTS user_identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL,
  email TEXT,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id);

-- What an account agreed to and when: `kind` is what the box said
-- ('terms+21': 21 or over, and the Terms and Privacy Policy), `version`
-- the date of the terms it was shown.
CREATE TABLE IF NOT EXISTS user_consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  version TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_consents_user ON user_consents(user_id);
