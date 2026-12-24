CREATE TABLE `trip_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`about_id` text NOT NULL,
	`by_id` text,
	`kind` text NOT NULL,
	`place_kind` text,
	`item_id` integer,
	`place_name` text,
	`place_area` text,
	`place_seen_by` text DEFAULT 'trip' NOT NULL,
	`place_people` text,
	`note` text DEFAULT '' NOT NULL,
	`back_by` text,
	`at` text NOT NULL,
	`created_at` text NOT NULL,
	`client_id` text,
	`rev` integer NOT NULL,
	`removed_at` text,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`about_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`item_id`) REFERENCES `trip_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `trip_events_trip_idx` ON `trip_events` (`trip_id`,`rev`);--> statement-breakpoint
CREATE INDEX `trip_events_about_idx` ON `trip_events` (`trip_id`,`about_id`,`at`);--> statement-breakpoint
CREATE INDEX `trip_events_item_idx` ON `trip_events` (`item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `trip_events_client_idx` ON `trip_events` (`by_id`,`client_id`) WHERE "trip_events"."client_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `trip_phone_places` (
	`event_id` integer PRIMARY KEY NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`accuracy_m` integer,
	`at` text NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `trip_events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `trip_vehicles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`event_id` integer,
	`place_kind` text,
	`item_id` integer,
	`place_name` text,
	`place_area` text,
	`place_seen_by` text DEFAULT 'trip' NOT NULL,
	`place_people` text,
	`lat` real,
	`lon` real,
	`note` text DEFAULT '' NOT NULL,
	`since` text NOT NULL,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `trip_events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `trip_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `trip_vehicles_user_idx` ON `trip_vehicles` (`trip_id`,`user_id`,`since`);--> statement-breakpoint
CREATE INDEX `trip_vehicles_event_idx` ON `trip_vehicles` (`event_id`);--> statement-breakpoint
CREATE INDEX `trip_vehicles_item_idx` ON `trip_vehicles` (`item_id`);--> statement-breakpoint
DROP INDEX `trip_items_hunt_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `trip_items_shared_hunt_idx` ON `trip_items` (`trip_id`,`hunt_id`) WHERE "trip_items"."hunt_id" IS NOT NULL AND "trip_items"."audience" = 'everyone';--> statement-breakpoint
CREATE UNIQUE INDEX `trip_items_own_hunt_idx` ON `trip_items` (`trip_id`,`hunt_id`,`added_by`) WHERE "trip_items"."hunt_id" IS NOT NULL AND "trip_items"."audience" <> 'everyone';--> statement-breakpoint
ALTER TABLE `trip_members` ADD `home_by` text;