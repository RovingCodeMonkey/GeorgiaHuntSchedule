CREATE TABLE `mast_ratings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_id` integer NOT NULL,
	`season_start_year` integer NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`surveyed_on` text NOT NULL,
	`pdf_url` text NOT NULL,
	`white_oak` text,
	`red_oak` text,
	`chestnut_oak` text,
	`total_oak` text,
	`hickory` text,
	FOREIGN KEY (`source_id`) REFERENCES `harvest_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mast_ratings_season_kind_name` ON `mast_ratings` (`season_start_year`,`kind`,`name`);--> statement-breakpoint
CREATE TABLE `mast_route_lands` (
	`source_id` integer NOT NULL,
	`route` text NOT NULL,
	`public_land_id` integer NOT NULL,
	`relation` text NOT NULL,
	PRIMARY KEY(`route`, `public_land_id`),
	FOREIGN KEY (`source_id`) REFERENCES `harvest_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mast_route_lands_land` ON `mast_route_lands` (`public_land_id`);