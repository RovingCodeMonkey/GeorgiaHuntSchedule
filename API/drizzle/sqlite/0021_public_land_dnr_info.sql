CREATE TABLE `public_land_dnr_info` (
	`public_land_id` integer PRIMARY KEY NOT NULL,
	`source_id` integer NOT NULL,
	`camping` integer NOT NULL,
	`ada` integer NOT NULL,
	`boat_ramp` integer NOT NULL,
	`dnr_url` text,
	`lodging_url` text,
	`source_name` text NOT NULL,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `harvest_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
