CREATE TABLE `county_areas` (
	`county_id` integer PRIMARY KEY NOT NULL,
	`area_sq_mi` real NOT NULL,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE cascade
);
