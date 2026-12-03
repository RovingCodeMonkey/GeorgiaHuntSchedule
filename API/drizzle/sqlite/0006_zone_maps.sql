CREATE TABLE `zone_map_counties` (
	`zone_id` integer NOT NULL,
	`county_id` integer NOT NULL,
	PRIMARY KEY(`zone_id`, `county_id`),
	FOREIGN KEY (`zone_id`) REFERENCES `zone_map_zones`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `zone_map_counties_county_idx` ON `zone_map_counties` (`county_id`);--> statement-breakpoint
CREATE TABLE `zone_map_zones` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`zone_map_id` integer NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`location_name` text NOT NULL,
	FOREIGN KEY (`zone_map_id`) REFERENCES `zone_maps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `zone_map_zones_name_idx` ON `zone_map_zones` (`zone_map_id`,`name`);--> statement-breakpoint
CREATE TABLE `zone_maps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`season_start_year` integer NOT NULL,
	`layer` text NOT NULL,
	`source_file` text NOT NULL,
	`source_page` integer NOT NULL,
	`imported_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `zone_maps_season_layer_idx` ON `zone_maps` (`season_start_year`,`layer`);