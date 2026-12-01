-- Body type for comparables (sedan / wagon / hatchback ...): prices differ by body.
ALTER TABLE listings ADD COLUMN body_type TEXT;
