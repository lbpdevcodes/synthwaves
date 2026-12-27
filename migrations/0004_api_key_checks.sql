-- The Worker's own table, not in Rails. An API key's secret passed bcrypt (cost 12, far past a
-- Worker's CPU budget for every MCP request): the SHA-256 of that secret and the digest it matched.
-- A request whose secret hashes the same, against the same digest, skips bcrypt.
CREATE TABLE "api_key_checks" ("api_key_id" integer PRIMARY KEY NOT NULL, "secret_sha256" varchar NOT NULL, "secret_key_digest" varchar NOT NULL);
