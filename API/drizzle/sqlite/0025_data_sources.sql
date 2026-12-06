CREATE TABLE `data_loads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_key` text NOT NULL,
	`season_start_year` integer,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`base_load_id` integer,
	`source_url` text,
	`file_name` text,
	`file_sha256` text,
	`input_sha256` text NOT NULL,
	`archive_keys_json` text DEFAULT '[]' NOT NULL,
	`input_json` text NOT NULL,
	`preview_json` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text,
	`created_by_label` text,
	`applied_at` text,
	`applied_by` text,
	`applied_by_label` text,
	`restored_from` integer
);
--> statement-breakpoint
CREATE INDEX `data_loads_source_idx` ON `data_loads` (`source_key`,`season_start_year`,`id`);--> statement-breakpoint
CREATE TABLE `place_aliases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_key` text NOT NULL,
	`source_name` text NOT NULL,
	`public_land_id` integer,
	`location_name` text,
	`ignore` integer DEFAULT false NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `place_aliases_source_key_unique` ON `place_aliases` (`source_key`);