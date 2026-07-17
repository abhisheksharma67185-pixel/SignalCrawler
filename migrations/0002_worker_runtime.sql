ALTER TABLE crawl_jobs ADD COLUMN respect_robots boolean NOT NULL DEFAULT true;
ALTER TABLE crawl_jobs ADD COLUMN requested_count integer NOT NULL DEFAULT 0;

ALTER TABLE crawl_attempts ADD COLUMN target_url text;
ALTER TABLE crawl_attempts ADD COLUMN lease_expires_at timestamptz;
ALTER TABLE crawl_attempts ADD COLUMN last_error_message text;

UPDATE crawl_attempts AS attempt
SET target_url = 'https://' || domain.hostname || '/'
FROM domains AS domain
WHERE attempt.domain_id = domain.id AND attempt.target_url IS NULL;

ALTER TABLE crawl_attempts ALTER COLUMN target_url SET NOT NULL;

CREATE INDEX idx_attempts_reclaimable
ON crawl_attempts (lease_expires_at)
WHERE status = 'running';
