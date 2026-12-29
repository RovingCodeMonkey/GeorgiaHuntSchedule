CREATE TABLE `nearby_ask_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ask_id` integer NOT NULL,
	`user_id` text,
	`reason` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`resolved_at` text,
	`resolved_by` text,
	FOREIGN KEY (`ask_id`) REFERENCES `nearby_asks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`resolved_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `nearby_ask_reports_ask_user_idx` ON `nearby_ask_reports` (`ask_id`,`user_id`) WHERE "nearby_ask_reports"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `nearby_ask_reports_status_idx` ON `nearby_ask_reports` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `nearby_ask_reports_user_idx` ON `nearby_ask_reports` (`user_id`);--> statement-breakpoint
CREATE INDEX `nearby_ask_reports_resolver_idx` ON `nearby_ask_reports` (`resolved_by`);--> statement-breakpoint
CREATE INDEX `nearby_answers_user_idx` ON `nearby_answers` (`user_id`);--> statement-breakpoint
CREATE INDEX `nearby_answers_event_idx` ON `nearby_answers` (`event_id`);--> statement-breakpoint
CREATE INDEX `nearby_asks_land_idx` ON `nearby_asks` (`public_land_id`);--> statement-breakpoint
CREATE INDEX `nearby_asks_requested_by_idx` ON `nearby_asks` (`requested_by`);--> statement-breakpoint
CREATE INDEX `trip_message_reports_reporter_idx` ON `trip_message_reports` (`reporter_id`);--> statement-breakpoint
CREATE INDEX `trip_message_reports_resolver_idx` ON `trip_message_reports` (`resolved_by`);