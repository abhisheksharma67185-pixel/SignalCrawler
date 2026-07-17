ALTER TABLE technologies ADD COLUMN category text NOT NULL DEFAULT 'Other';
ALTER TABLE technology_detections ADD COLUMN version text;

CREATE INDEX idx_detections_technology_version
ON technology_detections (technology_id, version, last_seen_at DESC);
