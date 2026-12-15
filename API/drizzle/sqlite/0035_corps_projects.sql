CREATE TABLE `corps_projects` (
	`key` text PRIMARY KEY NOT NULL,
	`public_land_id` integer,
	`project_json` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `corps_projects_land_idx` ON `corps_projects` (`public_land_id`);