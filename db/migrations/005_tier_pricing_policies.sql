-- =============================================================================
-- Migration 005: Volume Tier Pricing (Pack 1 kg = 4x250g, Caja 3 kg = 12x250g)
-- Preserves single centralized pricing authority from admin without hardcoding.
-- =============================================================================

ALTER TABLE pricing_policies
  ADD COLUMN IF NOT EXISTS pack_1kg_price_clp NUMERIC(12,2)
    CHECK (pack_1kg_price_clp IS NULL OR pack_1kg_price_clp > 0),
  ADD COLUMN IF NOT EXISTS pack_3kg_price_clp NUMERIC(12,2)
    CHECK (pack_3kg_price_clp IS NULL OR pack_3kg_price_clp > 0);

UPDATE pricing_policies
SET
  pack_1kg_price_clp = COALESCE(pack_1kg_price_clp, 49990.00),
  pack_3kg_price_clp = COALESCE(pack_3kg_price_clp, 129990.00)
WHERE pack_1kg_price_clp IS NULL OR pack_3kg_price_clp IS NULL;

ALTER TABLE pricing_history
  ADD COLUMN IF NOT EXISTS previous_pack_1kg_price_clp NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS new_pack_1kg_price_clp NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS previous_pack_3kg_price_clp NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS new_pack_3kg_price_clp NUMERIC(12,2);
