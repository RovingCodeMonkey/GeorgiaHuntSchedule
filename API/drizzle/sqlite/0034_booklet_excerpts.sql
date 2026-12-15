CREATE TABLE `booklet_excerpts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`season_start_year` integer NOT NULL,
	`key` text NOT NULL,
	`location_type` text,
	`title` text NOT NULL,
	`page_from` integer NOT NULL,
	`page_to` integer NOT NULL,
	`body_json` text NOT NULL,
	FOREIGN KEY (`season_start_year`) REFERENCES `booklet_sources`(`season_start_year`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `booklet_excerpts_key_idx` ON `booklet_excerpts` (`season_start_year`,`key`);--> statement-breakpoint
CREATE TABLE `booklet_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`season_start_year` integer NOT NULL,
	`excerpt_id` integer NOT NULL,
	`location_type` text NOT NULL,
	`location_name` text NOT NULL,
	`animal` text NOT NULL,
	`weapon_type` text NOT NULL,
	`start_date` text,
	`end_date` text,
	`lines_json` text NOT NULL,
	FOREIGN KEY (`excerpt_id`) REFERENCES `booklet_excerpts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `booklet_links_name_idx` ON `booklet_links` (`season_start_year`,`location_name`);--> statement-breakpoint
CREATE INDEX `booklet_links_excerpt_idx` ON `booklet_links` (`excerpt_id`);--> statement-breakpoint
CREATE TABLE `booklet_sources` (
	`season_start_year` integer PRIMARY KEY NOT NULL,
	`file` text NOT NULL,
	`sha256` text NOT NULL,
	`seed_sha256` text,
	`loaded_at` text NOT NULL
);
