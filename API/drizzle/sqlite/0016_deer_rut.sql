CREATE TABLE `county_rut` (
	`source_id` integer NOT NULL,
	`county_id` integer NOT NULL,
	`peak_start` text NOT NULL,
	`low_sample` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`source_id`, `county_id`),
	FOREIGN KEY (`source_id`) REFERENCES `rut_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `county_rut_county_idx` ON `county_rut` (`county_id`);--> statement-breakpoint
CREATE TABLE `rut_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`source_json` text NOT NULL,
	`imported_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rut_sources_key_unique` ON `rut_sources` (`key`);