CREATE TABLE `animals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `animals_name_unique` ON `animals` (`name`);--> statement-breakpoint
CREATE TABLE `counties` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `counties_name_unique` ON `counties` (`name`);--> statement-breakpoint
CREATE TABLE `hunt_counties` (
	`hunt_id` integer NOT NULL,
	`county_id` integer NOT NULL,
	PRIMARY KEY(`hunt_id`, `county_id`),
	FOREIGN KEY (`hunt_id`) REFERENCES `hunts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `hunt_specifications` (
	`hunt_id` integer NOT NULL,
	`specification_id` integer NOT NULL,
	PRIMARY KEY(`hunt_id`, `specification_id`),
	FOREIGN KEY (`hunt_id`) REFERENCES `hunts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`specification_id`) REFERENCES `specifications`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `hunts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`import_id` integer NOT NULL,
	`season_start_year` integer NOT NULL,
	`location_type` text NOT NULL,
	`location_name` text NOT NULL,
	`public_land_id` integer,
	`animal_id` integer NOT NULL,
	`weapon_type_id` integer NOT NULL,
	`start_date` text,
	`end_date` text,
	`specifications_text` text NOT NULL,
	`bag_limit_notes` text NOT NULL,
	`source_page` integer NOT NULL,
	`source_text` text NOT NULL,
	FOREIGN KEY (`import_id`) REFERENCES `imports`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`animal_id`) REFERENCES `animals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`weapon_type_id`) REFERENCES `weapon_types`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `hunts_match_idx` ON `hunts` (`season_start_year`,`location_type`,`location_name`,`animal_id`,`weapon_type_id`);--> statement-breakpoint
CREATE INDEX `hunts_public_land_idx` ON `hunts` (`public_land_id`);--> statement-breakpoint
CREATE TABLE `imports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`season_start_year` integer NOT NULL,
	`source_file` text NOT NULL,
	`file_sha256` text NOT NULL,
	`imported_at` text NOT NULL,
	`rows_inserted` integer DEFAULT 0 NOT NULL,
	`rows_replaced` integer DEFAULT 0 NOT NULL,
	`llm_calls` integer DEFAULT 0 NOT NULL,
	`warnings_json` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `public_land_animals` (
	`public_land_id` integer NOT NULL,
	`animal_id` integer NOT NULL,
	PRIMARY KEY(`public_land_id`, `animal_id`),
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`animal_id`) REFERENCES `animals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `public_land_counties` (
	`public_land_id` integer NOT NULL,
	`county_id` integer NOT NULL,
	PRIMARY KEY(`public_land_id`, `county_id`),
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `public_land_geometries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`public_land_id` integer NOT NULL,
	`kind` text NOT NULL,
	`geojson` text NOT NULL,
	`source` text NOT NULL,
	`min_lat` real NOT NULL,
	`max_lat` real NOT NULL,
	`min_lon` real NOT NULL,
	`max_lon` real NOT NULL,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `public_land_geometries_land_idx` ON `public_land_geometries` (`public_land_id`,`source`);--> statement-breakpoint
CREATE TABLE `public_land_zones` (
	`public_land_id` integer NOT NULL,
	`zone_id` integer NOT NULL,
	PRIMARY KEY(`public_land_id`, `zone_id`),
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `public_lands` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`location_type` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `public_lands_name_unique` ON `public_lands` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `public_lands_name_key_unique` ON `public_lands` (`name_key`);--> statement-breakpoint
CREATE TABLE `specifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `specifications_name_unique` ON `specifications` (`name`);--> statement-breakpoint
CREATE TABLE `weapon_types` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weapon_types_name_unique` ON `weapon_types` (`name`);--> statement-breakpoint
CREATE TABLE `zones` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `zones_name_unique` ON `zones` (`name`);