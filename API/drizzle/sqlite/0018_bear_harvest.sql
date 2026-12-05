CREATE TABLE `county_harvest` (
	`source_id` integer NOT NULL,
	`county_id` integer NOT NULL,
	`season_start_year` integer NOT NULL,
	`animal` text NOT NULL,
	`harvested` integer NOT NULL,
	`male` integer,
	`female` integer,
	`adjusted` real,
	`public_land` integer,
	PRIMARY KEY(`source_id`, `county_id`, `season_start_year`, `animal`),
	FOREIGN KEY (`source_id`) REFERENCES `harvest_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `county_harvest_county_idx` ON `county_harvest` (`county_id`);--> statement-breakpoint
CREATE TABLE `harvest_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`source_json` text NOT NULL,
	`imported_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `harvest_sources_key_unique` ON `harvest_sources` (`key`);--> statement-breakpoint
CREATE TABLE `land_harvest` (
	`source_id` integer NOT NULL,
	`public_land_id` integer NOT NULL,
	`season_start_year` integer NOT NULL,
	`animal` text NOT NULL,
	`harvested` integer NOT NULL,
	`area_sq_mi` real,
	`source_name` text NOT NULL,
	PRIMARY KEY(`source_id`, `public_land_id`, `season_start_year`, `animal`),
	FOREIGN KEY (`source_id`) REFERENCES `harvest_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `region_harvest` (
	`source_id` integer NOT NULL,
	`region` text NOT NULL,
	`season_start_year` integer NOT NULL,
	`animal` text NOT NULL,
	`harvested` integer NOT NULL,
	PRIMARY KEY(`source_id`, `region`, `season_start_year`, `animal`),
	FOREIGN KEY (`source_id`) REFERENCES `harvest_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
