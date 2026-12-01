-- Cross-site duplicate detection: the same car on AUTO.RIA and OLX (by VIN or plate).
ALTER TABLE listings ADD COLUMN vin TEXT;
ALTER TABLE listings ADD COLUMN plate TEXT;
CREATE INDEX idx_listings_vin ON listings(vin) WHERE vin IS NOT NULL;
CREATE INDEX idx_listings_plate ON listings(plate) WHERE plate IS NOT NULL;
