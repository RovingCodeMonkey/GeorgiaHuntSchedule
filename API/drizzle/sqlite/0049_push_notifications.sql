CREATE TABLE `devices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`kind` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `devices_user_idx` ON `devices` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_session_idx` ON `devices` (`session_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_endpoint_idx` ON `devices` (`endpoint`);--> statement-breakpoint
ALTER TABLE `user_settings` ADD `push_check_ins` integer DEFAULT true NOT NULL;--> statement-breakpoint
-- Drizzle Kit leaves ON DELETE out of an added column: written in by hand.
ALTER TABLE `outbox` ADD `device_id` integer REFERENCES devices(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `outbox_device_idx` ON `outbox` (`device_id`);