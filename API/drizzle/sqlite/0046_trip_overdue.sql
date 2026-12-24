CREATE TABLE `outbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`channel` text NOT NULL,
	`kind` text NOT NULL,
	`trip_id` integer NOT NULL,
	`about_id` text,
	`to_id` text NOT NULL,
	`event_id` integer,
	`nonce` text,
	`created_at` text NOT NULL,
	`deliver_after` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`outcome` text,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`about_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `trip_events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_key_idx` ON `outbox` (`key`);--> statement-breakpoint
CREATE INDEX `outbox_deliver_idx` ON `outbox` (`deliver_after`) WHERE "outbox"."deliver_after" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `outbox_trip_idx` ON `outbox` (`trip_id`,`nonce`);--> statement-breakpoint
CREATE INDEX `outbox_about_idx` ON `outbox` (`about_id`);--> statement-breakpoint
CREATE INDEX `outbox_to_idx` ON `outbox` (`to_id`);--> statement-breakpoint
CREATE INDEX `outbox_event_idx` ON `outbox` (`event_id`);--> statement-breakpoint
CREATE TABLE `trip_due` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`what` text NOT NULL,
	`due_at` text,
	`set_at` text NOT NULL,
	`step` integer DEFAULT 0 NOT NULL,
	`next_at` text,
	`nonce` text NOT NULL,
	`asked_at` text,
	`overdue_at` text,
	`told_at` text,
	`failures` integer DEFAULT 0 NOT NULL,
	`before` text,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trip_due_person_idx` ON `trip_due` (`trip_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `trip_due_next_idx` ON `trip_due` (`next_at`) WHERE "trip_due"."next_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `trip_contact` text;--> statement-breakpoint
ALTER TABLE `trip_members` ADD `phone` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `trip_members` ADD `vehicle` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `trip_members` ADD `tag` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `trip_phone_places` ADD `county` text;