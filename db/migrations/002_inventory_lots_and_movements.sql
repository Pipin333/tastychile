-- =============================================================================
-- Migration 002: Inventory Lots, Multi-Location Balances & Immutable Ledger
-- =============================================================================

-- 1. Inventory Lots (traceability without fabricating unconfirmed roast dates)
CREATE TABLE IF NOT EXISTS inventory_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_code VARCHAR(60) UNIQUE NOT NULL,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  initial_units INT NOT NULL CHECK (initial_units >= 0),
  initial_weight_kg NUMERIC(12,3) NOT NULL CHECK (initial_weight_kg >= 0),
  estimated_total_cost_min_clp NUMERIC(14,2) CHECK (estimated_total_cost_min_clp IS NULL OR estimated_total_cost_min_clp >= 0),
  estimated_total_cost_max_clp NUMERIC(14,2) CHECK (estimated_total_cost_max_clp IS NULL OR estimated_total_cost_max_clp >= 0),
  estimated_unit_cost_min_clp NUMERIC(12,2) CHECK (estimated_unit_cost_min_clp IS NULL OR estimated_unit_cost_min_clp >= 0),
  estimated_unit_cost_max_clp NUMERIC(12,2) CHECK (estimated_unit_cost_max_clp IS NULL OR estimated_unit_cost_max_clp >= 0),
  actual_total_cost_net_clp NUMERIC(14,2) CHECK (actual_total_cost_net_clp IS NULL OR actual_total_cost_net_clp >= 0),
  actual_iva_clp NUMERIC(14,2) CHECK (actual_iva_clp IS NULL OR actual_iva_clp >= 0),
  actual_total_cost_gross_clp NUMERIC(14,2) CHECK (actual_total_cost_gross_clp IS NULL OR actual_total_cost_gross_clp >= 0),
  cost_is_preliminary BOOLEAN NOT NULL DEFAULT TRUE,
  roast_date DATE,
  received_at TIMESTAMPTZ,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_lots_product ON inventory_lots(product_id);

-- 2. Inventory Locations (multi-location model)
CREATE TABLE IF NOT EXISTS inventory_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(80) UNIQUE NOT NULL,
  name VARCHAR(150) NOT NULL,
  location_type VARCHAR(30) NOT NULL CHECK (
    location_type IN (
      'WAREHOUSE',
      'PARTNER_CONSIGNMENT',
      'RESERVED',
      'SOLD',
      'CONSUMED'
    )
  ),
  is_shared_pool BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Inventory Balances (transactional, row-locked via SELECT FOR UPDATE, never negative)
CREATE TABLE IF NOT EXISTS inventory_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  lot_id UUID NOT NULL REFERENCES inventory_lots(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL REFERENCES inventory_locations(id) ON DELETE RESTRICT,
  units INT NOT NULL DEFAULT 0 CHECK (units >= 0),
  weight_kg NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (weight_kg >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_id, lot_id, location_id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_balances_location ON inventory_balances(location_id);
CREATE INDEX IF NOT EXISTS idx_inventory_balances_product_lot ON inventory_balances(product_id, lot_id);

-- 4. Immutable Inventory Movement Ledger (append-only)
CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  movement_code VARCHAR(50) UNIQUE NOT NULL,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  lot_id UUID NOT NULL REFERENCES inventory_lots(id) ON DELETE RESTRICT,
  movement_type VARCHAR(30) NOT NULL CHECK (
    movement_type IN (
      'RECEPCION',
      'VENTA',
      'ENTREGA_SOCIO',
      'ASIGNACION_SOCIO',
      'DEVOLUCION',
      'MUESTRA_COMERCIAL',
      'REGALO',
      'AJUSTE',
      'MERMA',
      'RESERVA',
      'LIBERACION_RESERVA'
    )
  ),
  quantity_units INT NOT NULL CHECK (quantity_units > 0),
  unit_label VARCHAR(30) NOT NULL DEFAULT 'bolsa_250g',
  weight_kg NUMERIC(12,3) NOT NULL CHECK (weight_kg > 0),
  from_location_id UUID REFERENCES inventory_locations(id) ON DELETE RESTRICT,
  to_location_id UUID REFERENCES inventory_locations(id) ON DELETE RESTRICT,
  responsible_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  movement_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL,
  observations TEXT,
  reference_type VARCHAR(40),
  reference_id UUID,
  idempotency_key VARCHAR(120) UNIQUE,
  compensates_movement_id UUID REFERENCES inventory_movements(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_movement_locations CHECK (
    from_location_id IS NOT NULL OR to_location_id IS NOT NULL
  ),
  CONSTRAINT chk_distinct_locations CHECK (
    from_location_id IS NULL OR to_location_id IS NULL OR from_location_id <> to_location_id
  )
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_date ON inventory_movements(movement_date DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_type ON inventory_movements(movement_type);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_lot ON inventory_movements(lot_id);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_from ON inventory_movements(from_location_id);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_to ON inventory_movements(to_location_id);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_ref ON inventory_movements(reference_type, reference_id);

-- 5. Enforce immutability of inventory_movements at PostgreSQL level
CREATE OR REPLACE FUNCTION prevent_inventory_movement_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'inventory_movements is immutable: historical movements cannot be updated or deleted. Create a compensatory movement instead.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_inventory_movement_update ON inventory_movements;
CREATE TRIGGER trg_prevent_inventory_movement_update
  BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW
  EXECUTE FUNCTION prevent_inventory_movement_mutation();
