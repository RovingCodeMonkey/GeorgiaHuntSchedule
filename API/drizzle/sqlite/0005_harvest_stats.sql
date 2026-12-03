CREATE TABLE `harvest_stat_hunts` (
	`harvest_stat_id` integer NOT NULL,
	`hunt_id` integer NOT NULL,
	PRIMARY KEY(`harvest_stat_id`, `hunt_id`),
	FOREIGN KEY (`harvest_stat_id`) REFERENCES `harvest_stats`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hunt_id`) REFERENCES `hunts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `harvest_stat_hunts_hunt_idx` ON `harvest_stat_hunts` (`hunt_id`);--> statement-breakpoint
CREATE TABLE `harvest_stats` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`season_start_year` integer NOT NULL,
	`public_land_id` integer,
	`location_name` text,
	`animal_id` integer NOT NULL,
	`weapon_type_id` integer NOT NULL,
	`start_date` text,
	`end_date` text,
	`hunter_number` integer NOT NULL,
	`harvested_male` integer,
	`harvested_female` integer,
	`harvested_total` integer NOT NULL,
	`source_object_id` integer NOT NULL,
	`source_wma` text NOT NULL,
	`source_hunt` text NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`fetched_at` text NOT NULL,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`animal_id`) REFERENCES `animals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`weapon_type_id`) REFERENCES `weapon_types`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `harvest_stats_source_idx` ON `harvest_stats` (`source_object_id`,`animal_id`);--> statement-breakpoint
CREATE INDEX `harvest_stats_season_land_idx` ON `harvest_stats` (`season_start_year`,`public_land_id`);