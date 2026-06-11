-- 001_init — base multi-tenant schema.
-- Applied by the mini migrator (src/migrate.js), once, tracked in schema_migrations.

CREATE TABLE tenants (
  id           VARCHAR(64) NOT NULL,
  name         VARCHAR(255) NOT NULL,
  status       ENUM('active','disabled') NOT NULL DEFAULT 'active',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

CREATE TABLE api_keys (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  key_hash     CHAR(64) NOT NULL,            -- sha256 hex of the raw API key
  tenant_id    VARCHAR(64) NOT NULL,
  label        VARCHAR(255),
  status       ENUM('active','revoked') NOT NULL DEFAULT 'active',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_key_hash (key_hash),
  KEY idx_tenant (tenant_id),
  CONSTRAINT fk_api_keys_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;

CREATE TABLE tenant_counters (
  tenant_id    VARCHAR(64) NOT NULL,
  next_index   BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id),
  CONSTRAINT fk_counters_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;

CREATE TABLE addresses (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id        VARCHAR(64) NOT NULL,
  derivation_index BIGINT UNSIGNED NOT NULL,
  address          CHAR(42) NOT NULL,        -- 0x + 40 hex, lowercased
  label            VARCHAR(255),
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_tenant_index (tenant_id, derivation_index),
  UNIQUE KEY uniq_address (address),
  KEY idx_tenant_created (tenant_id, created_at),
  CONSTRAINT fk_addresses_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;

CREATE TABLE sign_audit (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id     VARCHAR(64) NOT NULL,
  address       CHAR(42) NOT NULL,
  chain_id      BIGINT UNSIGNED NOT NULL,
  tx_to         CHAR(42),
  tx_value      VARCHAR(80) NOT NULL,        -- uint256 as a decimal string (MySQL DECIMAL max 65 digits < uint256 ~78)
  tx_nonce      BIGINT UNSIGNED NOT NULL,
  tx_hash       CHAR(66),                    -- 0x + 64 hex (keccak of the signed tx)
  api_key_hash  CHAR(64) NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_address_created (address, created_at),
  KEY idx_tenant_created (tenant_id, created_at),
  KEY idx_api_key_created (api_key_hash, created_at),
  CONSTRAINT fk_audit_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
