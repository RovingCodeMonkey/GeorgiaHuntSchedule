CREATE TABLE `land_ecoregions` (
	`public_land_id` integer PRIMARY KEY NOT NULL,
	`l3_code` text NOT NULL,
	`l4_code` text NOT NULL,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
