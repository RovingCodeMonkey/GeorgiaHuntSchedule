CREATE TABLE `public_land_areas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`public_land_id` integer NOT NULL,
	`name` text,
	`designation` text NOT NULL,
	`geojson` text NOT NULL,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `public_land_areas_land_idx` ON `public_land_areas` (`public_land_id`);--> statement-breakpoint
CREATE TABLE `seeded_land_keys` (
	`key` text PRIMARY KEY NOT NULL,
	`seeded_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `public_lands` ADD `origin` text DEFAULT 'owner' NOT NULL;