CREATE TABLE `public_land_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`public_land_id` integer NOT NULL,
	`season_start_year` integer NOT NULL,
	`kind` text NOT NULL,
	`acres_before` integer,
	`acres_after` integer,
	`note` text,
	`source_url` text,
	`origin` text NOT NULL,
	`dismissed_at` text,
	`dismissed_by` text,
	`reviewed_at` text,
	`created_at` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `public_land_changes_land_season_kind` ON `public_land_changes` (`public_land_id`,`season_start_year`,`kind`);--> statement-breakpoint
CREATE INDEX `public_land_changes_season_idx` ON `public_land_changes` (`season_start_year`);