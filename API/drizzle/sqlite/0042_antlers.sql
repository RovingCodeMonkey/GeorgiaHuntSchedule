CREATE TABLE `county_antlers` (
	`county_id` integer PRIMARY KEY NOT NULL,
	`score_eighths` integer NOT NULL,
	`non_typical` integer DEFAULT false NOT NULL,
	`method` text,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `deer_registry` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`county_id` integer NOT NULL,
	`score_eighths` integer NOT NULL,
	`non_typical` integer,
	`method` text,
	`year` integer,
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `deer_registry_county_idx` ON `deer_registry` (`county_id`);--> statement-breakpoint
CREATE TABLE `land_antlers` (
	`public_land_id` integer NOT NULL,
	`origin` text NOT NULL,
	`kind` text NOT NULL,
	`score_eighths` integer NOT NULL,
	`non_typical` integer DEFAULT false NOT NULL,
	`method` text,
	`source_name` text,
	PRIMARY KEY(`public_land_id`, `origin`),
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `public_land_antlers` (
	`public_land_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`score_eighths` integer NOT NULL,
	`non_typical` integer DEFAULT false NOT NULL,
	`method` text,
	`reason` text NOT NULL,
	`base_kind` text,
	`base_score_eighths` integer,
	`base_non_typical` integer,
	`base_method` text,
	`updated_at` text NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `data_loads` ADD `choices_json` text;--> statement-breakpoint
ALTER TABLE `hunt_harvest_history` ADD `buck_last_season` integer;--> statement-breakpoint
ALTER TABLE `hunt_harvest_history` ADD `buck_last_hunters` integer;--> statement-breakpoint
ALTER TABLE `hunt_harvest_history` ADD `buck_last_harvest` integer;--> statement-breakpoint
ALTER TABLE `hunt_harvest_history` ADD `buck_avg_success` real;--> statement-breakpoint
ALTER TABLE `hunt_harvest_history` ADD `buck_avg_seasons` integer;--> statement-breakpoint
ALTER TABLE `hunt_harvest_history` ADD `buck_typical_success` real;