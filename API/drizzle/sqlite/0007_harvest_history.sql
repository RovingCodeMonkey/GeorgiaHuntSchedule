CREATE TABLE `hunt_harvest_history` (
	`hunt_id` integer PRIMARY KEY NOT NULL,
	`last_season` integer NOT NULL,
	`last_stat_id` integer,
	`last_hunters` integer NOT NULL,
	`last_harvest` integer NOT NULL,
	`last_success` real,
	`avg_success` real,
	`avg_seasons` integer NOT NULL,
	`avg_first_season` integer,
	`computed_at` text NOT NULL,
	FOREIGN KEY (`hunt_id`) REFERENCES `hunts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_stat_id`) REFERENCES `harvest_stats`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `hunt_harvest_history_last_success_idx` ON `hunt_harvest_history` (`last_success`);--> statement-breakpoint
CREATE INDEX `hunt_harvest_history_avg_success_idx` ON `hunt_harvest_history` (`avg_success`);