-- =============================================================================
-- Migration 004: Customers, B2B CRM, Commercial Samples, Sales & Finances
-- =============================================================================

-- 1. Customers (B2C + B2B directory & CRM pipeline)
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_type VARCHAR(30) NOT NULL CHECK (
    customer_type IN (
      'CONSUMIDOR_FINAL',
      'CAFETERIA',
      'RESTAURANTE',
      'HOTEL',
      'EMPRESA',
      'DISTRIBUIDOR'
    )
  ),
  is_b2b BOOLEAN NOT NULL DEFAULT FALSE,
  commercial_name VARCHAR(200) NOT NULL,
  legal_name VARCHAR(200),
  rut VARCHAR(25),
  contact_name VARCHAR(150),
  phone VARCHAR(50),
  email VARCHAR(255),
  address TEXT,
  comuna VARCHAR(100),
  estimated_monthly_kg NUMERIC(10,2) CHECK (estimated_monthly_kg IS NULL OR estimated_monthly_kg >= 0),
  pipeline_stage VARCHAR(30) NOT NULL DEFAULT 'PROSPECTO' CHECK (
    pipeline_stage IN (
      'PROSPECTO',
      'CONTACTADO',
      'MUESTRA_ENTREGADA',
      'EN_EVALUACION',
      'NEGOCIACION',
      'CLIENTE_ACTIVO',
      'CLIENTE_INACTIVO'
    )
  ),
  observations TEXT,
  owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  legacy_b2b_contact_id INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_b2b_stage ON customers(is_b2b, pipeline_stage);
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);

-- 2. Configurable Sales Channels
CREATE TABLE IF NOT EXISTS sales_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) UNIQUE NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Sales & Orders (explicit separation of pending orders vs recognized sales)
CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_number VARCHAR(50) UNIQUE NOT NULL,
  sale_type VARCHAR(10) NOT NULL CHECK (sale_type IN ('B2C', 'B2B')),
  channel_code VARCHAR(40) NOT NULL REFERENCES sales_channels(code) ON DELETE RESTRICT,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name_snapshot VARCHAR(200) NOT NULL,
  partner_id UUID REFERENCES partners(id) ON DELETE RESTRICT,
  source_location_id UUID NOT NULL REFERENCES inventory_locations(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE' CHECK (
    status IN (
      'PENDIENTE',
      'CONFIRMADO',
      'PAGADO',
      'PREPARANDO',
      'DESPACHADO',
      'ENTREGADO',
      'CANCELADO'
    )
  ),
  is_recognized_sale BOOLEAN NOT NULL DEFAULT FALSE,
  inventory_state VARCHAR(20) NOT NULL DEFAULT 'RESERVED' CHECK (
    inventory_state IN ('NONE', 'RESERVED', 'SOLD', 'RELEASED')
  ),
  subtotal_clp NUMERIC(14,2) NOT NULL CHECK (subtotal_clp >= 0),
  authorized_discount_clp NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (authorized_discount_clp >= 0),
  discount_reason TEXT,
  shipping_clp NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (shipping_clp >= 0),
  total_clp NUMERIC(14,2) NOT NULL CHECK (total_clp >= 0),
  net_amount_clp NUMERIC(14,2) NOT NULL CHECK (net_amount_clp >= 0),
  iva_amount_clp NUMERIC(14,2) NOT NULL CHECK (iva_amount_clp >= 0),
  payment_method VARCHAR(40) NOT NULL DEFAULT 'POR_DEFINIR' CHECK (
    payment_method IN (
      'TRANSFERENCIA',
      'EFECTIVO',
      'TARJETA',
      'WEBPAY',
      'CREDITO_B2B',
      'POR_DEFINIR'
    )
  ),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE' CHECK (
    payment_status IN ('PENDIENTE', 'PARCIAL', 'PAGADO', 'ANULADO')
  ),
  amount_paid_clp NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_paid_clp >= 0),
  sale_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responsible_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  idempotency_key VARCHAR(120) UNIQUE,
  legacy_order_number VARCHAR(50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sale_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_status ON sales(status);
CREATE INDEX IF NOT EXISTS idx_sales_channel ON sales(channel_code);
CREATE INDEX IF NOT EXISTS idx_sales_partner ON sales(partner_id);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_recognized ON sales(is_recognized_sale);

-- 4. Sale Items (historical unit price & unit cost locked at transaction time)
CREATE TABLE IF NOT EXISTS sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  lot_id UUID NOT NULL REFERENCES inventory_lots(id) ON DELETE RESTRICT,
  quantity_units INT NOT NULL CHECK (quantity_units > 0),
  weight_kg NUMERIC(12,3) NOT NULL CHECK (weight_kg > 0),
  unit_price_clp NUMERIC(12,2) NOT NULL CHECK (unit_price_clp >= 0),
  regular_price_snapshot_clp NUMERIC(12,2) NOT NULL CHECK (regular_price_snapshot_clp >= 0),
  promo_applied BOOLEAN NOT NULL DEFAULT FALSE,
  grind VARCHAR(80) DEFAULT 'Grano Entero',
  line_total_clp NUMERIC(14,2) NOT NULL CHECK (line_total_clp >= 0),
  unit_cost_snapshot_clp NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_cost_snapshot_clp >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product_lot ON sale_items(product_id, lot_id);

-- 5. Commercial Samples (B2B CRM samples: tracked separately, NEVER counted as sales)
CREATE TABLE IF NOT EXISTS commercial_samples (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sample_code VARCHAR(50) UNIQUE NOT NULL,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  lot_id UUID NOT NULL REFERENCES inventory_lots(id) ON DELETE RESTRICT,
  quantity_units INT NOT NULL CHECK (quantity_units > 0),
  weight_kg NUMERIC(12,3) NOT NULL CHECK (weight_kg > 0),
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  feedback TEXT,
  converted_to_sale_id UUID REFERENCES sales(id) ON DELETE SET NULL,
  movement_id UUID REFERENCES inventory_movements(id) ON DELETE RESTRICT,
  responsible_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commercial_samples_customer ON commercial_samples(customer_id);

-- 6. Lot Acquisition & Importation Costs (Net, IVA, Gross, Preliminary vs Actual)
CREATE TABLE IF NOT EXISTS lot_costs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id UUID NOT NULL REFERENCES inventory_lots(id) ON DELETE RESTRICT,
  category VARCHAR(50) NOT NULL CHECK (
    category IN (
      'COMPRA_CAFE',
      'FLETE_INTERNACIONAL',
      'ADUANA_ARANCEL',
      'IVA_IMPORTACION',
      'TRANSPORTE_LOCAL',
      'EMPAQUE',
      'TUESTE',
      'OTRO_COSTO_LOTE'
    )
  ),
  description TEXT NOT NULL,
  net_amount_clp NUMERIC(14,2) NOT NULL CHECK (net_amount_clp >= 0),
  iva_amount_clp NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (iva_amount_clp >= 0),
  gross_amount_clp NUMERIC(14,2) NOT NULL CHECK (gross_amount_clp >= 0),
  is_preliminary BOOLEAN NOT NULL DEFAULT FALSE,
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  incurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  document_ref VARCHAR(120),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lot_costs_lot ON lot_costs(lot_id);

-- 7. Operational Expenses (Desembolsos / Gastos Operacionales)
CREATE TABLE IF NOT EXISTS operational_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category VARCHAR(50) NOT NULL CHECK (
    category IN (
      'LOGISTICA_DESPACHO',
      'MARKETING',
      'EMPAQUE_ENVIO',
      'PLATAFORMA_TI',
      'ADMINISTRACION',
      'COMISIONES',
      'OTRO'
    )
  ),
  description TEXT NOT NULL,
  net_amount_clp NUMERIC(14,2) NOT NULL CHECK (net_amount_clp >= 0),
  iva_amount_clp NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (iva_amount_clp >= 0),
  gross_amount_clp NUMERIC(14,2) NOT NULL CHECK (gross_amount_clp >= 0),
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  incurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  document_ref VARCHAR(120),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_operational_expenses_date ON operational_expenses(incurred_at DESC);
