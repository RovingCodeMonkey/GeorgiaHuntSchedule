CREATE TABLE `trip_photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`event_id` integer NOT NULL,
	`by_id` text,
	`position` integer NOT NULL,
	`storage_key` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`alt` text DEFAULT '' NOT NULL,
	`bytes` integer,
	`thumb_bytes` integer,
	`uploaded_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `trip_events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trip_photos_storage_key_unique` ON `trip_photos` (`storage_key`);--> statement-breakpoint
CREATE INDEX `trip_photos_event_idx` ON `trip_photos` (`event_id`,`position`);--> statement-breakpoint
CREATE INDEX `trip_photos_trip_idx` ON `trip_photos` (`trip_id`,`uploaded_at`);--> statement-breakpoint
CREATE INDEX `trip_photos_by_idx` ON `trip_photos` (`by_id`);--> statement-breakpoint
CREATE TABLE `photo_deletes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`storage_key` text NOT NULL,
	`created_at` text NOT NULL,
	`deliver_after` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `photo_deletes_storage_key_unique` ON `photo_deletes` (`storage_key`);--> statement-breakpoint
CREATE INDEX `photo_deletes_deliver_idx` ON `photo_deletes` (`deliver_after`);--> statement-breakpoint
CREATE TRIGGER `trip_photos_enqueue_delete`
AFTER DELETE ON `trip_photos`
BEGIN
	INSERT OR IGNORE INTO `photo_deletes` (`storage_key`, `created_at`, `deliver_after`, `attempts`)
	VALUES (OLD.`storage_key`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 0);
END;
