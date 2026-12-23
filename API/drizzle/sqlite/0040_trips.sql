CREATE TABLE `trip_item_days` (
	`item_id` integer NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	PRIMARY KEY(`item_id`, `from_date`),
	FOREIGN KEY (`item_id`) REFERENCES `trip_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `trip_item_people` (
	`item_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`on` integer DEFAULT true NOT NULL,
	`added_at` text NOT NULL,
	PRIMARY KEY(`item_id`, `user_id`),
	FOREIGN KEY (`item_id`) REFERENCES `trip_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `trip_item_people_user_idx` ON `trip_item_people` (`user_id`);--> statement-breakpoint
CREATE TABLE `trip_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`added_by` text NOT NULL,
	`audience` text NOT NULL,
	`kind` text NOT NULL,
	`hunt_id` integer,
	`lat` real,
	`lon` real,
	`radius_m` integer,
	`name` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`public_land_id` integer,
	`county` text,
	`seen_by` text DEFAULT 'trip' NOT NULL,
	`rev` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`added_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hunt_id`) REFERENCES `hunts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "trip_items_hunt_or_spot" CHECK(("trip_items"."kind" = 'hunt' AND "trip_items"."hunt_id" IS NOT NULL AND "trip_items"."lat" IS NULL AND "trip_items"."lon" IS NULL) OR ("trip_items"."kind" <> 'hunt' AND "trip_items"."hunt_id" IS NULL AND "trip_items"."lat" IS NOT NULL AND "trip_items"."lon" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `trip_items_trip_idx` ON `trip_items` (`trip_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `trip_items_hunt_idx` ON `trip_items` (`trip_id`,`hunt_id`) WHERE "trip_items"."hunt_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `trip_items_hunt_id_idx` ON `trip_items` (`hunt_id`);--> statement-breakpoint
CREATE TABLE `trip_members` (
	`trip_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`status` text NOT NULL,
	`invited_by` text,
	`note` text DEFAULT '' NOT NULL,
	`from_date` text,
	`to_date` text,
	`stay` text DEFAULT 'camp' NOT NULL,
	`invited_at` text NOT NULL,
	`joined_at` text,
	PRIMARY KEY(`trip_id`, `user_id`),
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `trip_members_user_idx` ON `trip_members` (`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`ended_at` text,
	`rev` integer DEFAULT 1 NOT NULL,
	`plan_rev` integer DEFAULT 1 NOT NULL,
	`info_rev` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `trips_owner_idx` ON `trips` (`owner_id`,`to_date`);