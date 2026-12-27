CREATE TABLE `trip_message_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`event_id` integer NOT NULL,
	`reporter_id` text,
	`reason` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`resolved_at` text,
	`resolved_by` text,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `trip_events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reporter_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`resolved_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trip_message_reports_open_idx` ON `trip_message_reports` (`event_id`,`reporter_id`) WHERE `status` = 'open' AND `reporter_id` IS NOT NULL;--> statement-breakpoint
CREATE INDEX `trip_message_reports_status_idx` ON `trip_message_reports` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `trip_message_reports_event_idx` ON `trip_message_reports` (`event_id`);--> statement-breakpoint
CREATE INDEX `trip_message_reports_trip_idx` ON `trip_message_reports` (`trip_id`);
