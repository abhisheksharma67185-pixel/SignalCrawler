CREATE TABLE `crawl_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`domain_id` text NOT NULL,
	`status` text NOT NULL,
	`http_status` integer,
	`duration_ms` integer NOT NULL,
	`error_type` text,
	`final_url` text,
	`started_at` text NOT NULL,
	`finished_at` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `crawl_jobs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `attempts_domain_time_idx` ON `crawl_attempts` (`domain_id`,`finished_at`);--> statement-breakpoint
CREATE INDEX `attempts_error_time_idx` ON `crawl_attempts` (`error_type`,`finished_at`);--> statement-breakpoint
CREATE TABLE `crawl_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`requested_count` integer NOT NULL,
	`completed_count` integer DEFAULT 0 NOT NULL,
	`failed_count` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`finished_at` text
);
--> statement-breakpoint
CREATE TABLE `technology_detections` (
	`id` text PRIMARY KEY NOT NULL,
	`domain_id` text NOT NULL,
	`attempt_id` text NOT NULL,
	`technology` text NOT NULL,
	`confidence` real NOT NULL,
	`is_current` integer DEFAULT true NOT NULL,
	`detected_at` text NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`attempt_id`) REFERENCES `crawl_attempts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `detections_current_tech_idx` ON `technology_detections` (`is_current`,`technology`,`confidence`);--> statement-breakpoint
CREATE INDEX `detections_domain_idx` ON `technology_detections` (`domain_id`,`detected_at`);--> statement-breakpoint
CREATE TABLE `domain_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`domain_id` text NOT NULL,
	`attempt_id` text NOT NULL,
	`event_type` text NOT NULL,
	`technology` text,
	`before_value` text,
	`after_value` text,
	`detected_at` text NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`attempt_id`) REFERENCES `crawl_attempts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `changes_domain_time_idx` ON `domain_changes` (`domain_id`,`detected_at`);--> statement-breakpoint
CREATE INDEX `changes_type_time_idx` ON `domain_changes` (`event_type`,`detected_at`);--> statement-breakpoint
CREATE TABLE `domains` (
	`id` text PRIMARY KEY NOT NULL,
	`hostname` text NOT NULL,
	`normalized_url` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`last_http_status` integer,
	`last_latency_ms` integer,
	`last_error_type` text,
	`last_crawled_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `domains_hostname_uq` ON `domains` (`hostname`);--> statement-breakpoint
CREATE INDEX `domains_last_crawled_idx` ON `domains` (`last_crawled_at`);--> statement-breakpoint
CREATE TABLE `technology_evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`detection_id` text NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`description` text NOT NULL,
	`weight` real NOT NULL,
	FOREIGN KEY (`detection_id`) REFERENCES `technology_detections`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `raw_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`attempt_id` text NOT NULL,
	`content_hash` text NOT NULL,
	`content_bytes` integer NOT NULL,
	`content_type` text NOT NULL,
	`html_excerpt` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `crawl_attempts`(`id`) ON UPDATE no action ON DELETE no action
);
