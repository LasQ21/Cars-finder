-- Engine size for comparables (Camry 2.4 vs 3.5 differ a lot), filled from stored data.
ALTER TABLE listings ADD COLUMN engine_l REAL;
UPDATE listings SET engine_l = json_extract(data_json, '$.listing.engineL') WHERE engine_l IS NULL;
UPDATE listings SET body_type = json_extract(data_json, '$.listing.bodyType')
  WHERE body_type IS NULL AND json_extract(data_json, '$.listing.bodyType') IS NOT NULL;
