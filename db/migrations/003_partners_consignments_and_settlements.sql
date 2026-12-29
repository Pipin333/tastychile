-- =============================================================================
-- Migration 003: Partners (Socios), Consignments & Settlements (Rendiciones)
-- =============================================================================

-- 1. Partners (Diego, Karen, etc.)
CREATE TABLE IF NOT EXISTS partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(255),
  phone VARCHAR(50),
  notes TEXT,
  location_id UUID UNIQUE REFERENCES inventory_locations(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Link optional partner_id back onto inventory_locations for fast ownership lookups
ALTER TABLE inventory_locations
  ADD COLUMN IF NOT EXISTS partner_id UUID REFERENCES partners(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_locations_partner ON inventory_locations(partner_id);

-- 2. Consignments (supports both individual and joint unallocated deliveries)
CREATE TABLE IF NOT EXISTS consignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consignment_code VARCHAR(50) UNIQUE NOT NULL,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  lot_id UUID NOT NULL REFERENCES inventory_lots(id) ON DELETE RESTRICT,
  partner_id UUID REFERENCES partners(id) ON DELETE RESTRICT,
  destination_location_id UUID NOT NULL REFERENCES inventory_locations(id) ON DELETE RESTRICT,
  is_joint_delivery BOOLEAN NOT NULL DEFAULT FALSE,
  joint_partner_ids UUID[] NOT NULL DEFAULT '{}',
  quantity_units INT NOT NULL CHECK (quantity_units > 0),
  weight_kg NUMERIC(12,3) NOT NULL CHECK (weight_kg > 0),
  allocated_units INT NOT NULL DEFAULT 0 CHECK (allocated_units >= 0 AND allocated_units <= quantity_units),
  status VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE_RENDICION' CHECK (
    status IN (
      'PENDIENTE_ASIGNACION',
      'PENDIENTE_RENDICION',
      'PARCIALMENTE_RENDIDO',
      'RENDIDO',
      'DEVUELTO'
    )
  ),
  reason TEXT NOT NULL DEFAULT 'Comercialización',
  observations TEXT,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  movement_id UUID REFERENCES inventory_movements(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_consignment_partner_or_joint CHECK (
    (is_joint_delivery = FALSE AND partner_id IS NOT NULL)
    OR
    (is_joint_delivery = TRUE AND array_length(joint_partner_ids, 1) >= 1)
  )
);

CREATE INDEX IF NOT EXISTS idx_consignments_partner ON consignments(partner_id);
CREATE INDEX IF NOT EXISTS idx_consignments_status ON consignments(status);

-- 3. Consignment Allocations (subsequent individual assignment from a joint pool)
CREATE TABLE IF NOT EXISTS consignment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consignment_id UUID NOT NULL REFERENCES consignments(id) ON DELETE RESTRICT,
  partner_id UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  quantity_units INT NOT NULL CHECK (quantity_units > 0),
  weight_kg NUMERIC(12,3) NOT NULL CHECK (weight_kg > 0),
  movement_id UUID REFERENCES inventory_movements(id) ON DELETE RESTRICT,
  allocated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_consignment_allocations_consignment ON consignment_allocations(consignment_id);
CREATE INDEX IF NOT EXISTS idx_consignment_allocations_partner ON consignment_allocations(partner_id);

-- 4. Partner Settlements (Rendiciones de dinero)
CREATE TABLE IF NOT EXISTS partner_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_code VARCHAR(50) UNIQUE NOT NULL,
  partner_id UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  amount_clp NUMERIC(14,2) NOT NULL CHECK (amount_clp > 0),
  payment_method VARCHAR(50) NOT NULL CHECK (
    payment_method IN ('TRANSFERENCIA', 'EFECTIVO', 'TARJETA', 'OTRO')
  ),
  reference_number VARCHAR(120),
  settlement_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status VARCHAR(20) NOT NULL DEFAULT 'CONFIRMADA' CHECK (
    status IN ('PENDIENTE', 'CONFIRMADA', 'ANULADA')
  ),
  notes TEXT,
  registered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_settlements_partner ON partner_settlements(partner_id, settlement_date DESC);
CREATE INDEX IF NOT EXISTS idx_partner_settlements_status ON partner_settlements(status);
