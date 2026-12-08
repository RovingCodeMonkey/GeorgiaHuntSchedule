CREATE TABLE `hunt_hog_sources` (
	`hunt_id` integer NOT NULL,
	`source_hunt_id` integer NOT NULL,
	PRIMARY KEY(`hunt_id`, `source_hunt_id`),
	FOREIGN KEY (`hunt_id`) REFERENCES `hunts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_hunt_id`) REFERENCES `hunts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `hunt_hog_sources_source_idx` ON `hunt_hog_sources` (`source_hunt_id`);--> statement-breakpoint
CREATE TABLE `land_feral_hogs` (
	`public_land_id` integer NOT NULL,
	`location_name` text NOT NULL,
	`status` text NOT NULL,
	`note` text,
	`updated_at` text NOT NULL,
	`updated_by` text,
	PRIMARY KEY(`public_land_id`, `location_name`),
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
