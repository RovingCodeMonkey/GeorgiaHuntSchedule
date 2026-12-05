CREATE TABLE `county_notices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`county_id` integer NOT NULL,
	`since` text,
	`source_url` text NOT NULL,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `county_notices_kind_county_idx` ON `county_notices` (`kind`,`county_id`);--> statement-breakpoint
CREATE INDEX `county_notices_county_idx` ON `county_notices` (`county_id`);