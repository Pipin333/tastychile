-- =============================================================================
-- Migration 001: Core Auth, RBAC, Audit Logs, Product Catalog & Pricing Policy
-- Compatible with existing legacy tables (orders, b2b_contacts, waitlist)
-- =============================================================================

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END $$;

-- 1. Legacy tables preserved for full backwards compatibility
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  order_number VARCHAR(50) UNIQUE NOT NULL,
  customer_name VARCHAR(255) NOT NULL,
  customer_email VARCHAR(255) NOT NULL,
  customer_phone VARCHAR(100),
  customer_address TEXT,
  customer_city VARCHAR(100),
  customer_region VARCHAR(100),
  items JSONB,
  subtotal INT,
  shipping INT,
  total INT,
  status VARCHAR(50) DEFAULT 'mago_de_oz_pending',
  notes TEXT,
  source VARCHAR(50) DEFAULT 'marsellesa_order',
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS b2b_contacts (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  company VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(100),
  message TEXT,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS waitlist (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  name VARCHAR(255),
  source VARCHAR(50) DEFAULT 'club',
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 2. Users & RBAC (ADMIN, SOCIO, OPERADOR)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE NOT NULL,
  name VARCHAR(150) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'SOCIO', 'OPERADOR')),
  phone VARCHAR(50),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  can_register_settlements BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- 3. Sessions (HTTP-only signed cookie tokens stored hashed in DB)
CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(64) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  ip_address VARCHAR(64),
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- 4. Immutable Audit Logs for sensitive operations
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  user_email VARCHAR(255),
  user_role VARCHAR(20),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(120),
  before_data JSONB,
  after_data JSONB,
  metadata JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);

-- 5. Product Catalog
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku VARCHAR(60) UNIQUE NOT NULL,
  name VARCHAR(200) NOT NULL,
  origin_country VARCHAR(80) NOT NULL DEFAULT 'Perú',
  origin_region VARCHAR(150) NOT NULL DEFAULT 'Tingo María, Huánuco',
  variety VARCHAR(100) NOT NULL DEFAULT 'Marsellesa',
  altitude_masl INT NOT NULL DEFAULT 1820,
  sca_score NUMERIC(4,1) NOT NULL DEFAULT 87.0,
  presentation VARCHAR(120) NOT NULL DEFAULT 'Café tostado en grano',
  unit_weight_grams INT NOT NULL DEFAULT 250 CHECK (unit_weight_grams > 0),
  image_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Centralized Pricing Policy (single source of truth)
CREATE TABLE IF NOT EXISTS pricing_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID UNIQUE NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  regular_price_clp NUMERIC(12,2) NOT NULL CHECK (regular_price_clp > 0),
  promo_price_clp NUMERIC(12,2) CHECK (promo_price_clp IS NULL OR (promo_price_clp > 0 AND promo_price_clp <= regular_price_clp)),
  promo_active BOOLEAN NOT NULL DEFAULT FALSE,
  promo_starts_at TIMESTAMPTZ,
  promo_ends_at TIMESTAMPTZ,
  currency VARCHAR(10) NOT NULL DEFAULT 'CLP',
  includes_iva BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_promo_window CHECK (
    promo_starts_at IS NULL OR promo_ends_at IS NULL OR promo_ends_at > promo_starts_at
  )
);

-- 7. Pricing History (append-only log of all price changes)
CREATE TABLE IF NOT EXISTS pricing_history (
  id BIGSERIAL PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  previous_regular_price_clp NUMERIC(12,2),
  new_regular_price_clp NUMERIC(12,2) NOT NULL,
  previous_promo_price_clp NUMERIC(12,2),
  new_promo_price_clp NUMERIC(12,2),
  previous_promo_active BOOLEAN,
  new_promo_active BOOLEAN NOT NULL,
  promo_starts_at TIMESTAMPTZ,
  promo_ends_at TIMESTAMPTZ,
  reason TEXT,
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pricing_history_product ON pricing_history(product_id, changed_at DESC);
