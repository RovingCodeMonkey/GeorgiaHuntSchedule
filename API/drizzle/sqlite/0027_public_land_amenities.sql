CREATE TABLE `public_land_amenities` (
	`public_land_id` integer PRIMARY KEY NOT NULL,
	`camping` integer NOT NULL,
	`ada` integer NOT NULL,
	`boat_ramp` integer NOT NULL,
	`dnr_url` text,
	`lodging_url` text,
	`updated_at` text NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
