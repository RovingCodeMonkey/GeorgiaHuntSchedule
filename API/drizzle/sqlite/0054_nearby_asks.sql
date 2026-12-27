ALTER TABLE `user_settings` ADD `allow_nearby_asks` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `receive_nearby_asks` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE `nearby_asks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`about_id` text NOT NULL,
	`due_nonce` text NOT NULL,
	`nonce` text NOT NULL,
	`requested_by` text,
	`requested_by_kind` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`public_land_id` integer,
	`area_name` text NOT NULL,
	`ref_lat` real NOT NULL,
	`ref_lon` real NOT NULL,
	`overdue_since` text NOT NULL,
	`last_heard_at` text,
	`vehicle_summary` text DEFAULT '' NOT NULL,
	`other_groups_count` integer DEFAULT 0 NOT NULL,
	`hunters_count` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`closed_at` text,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`about_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requested_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `nearby_asks_trip_about_idx` ON `nearby_asks` (`trip_id`,`about_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `nearby_asks_about_created_idx` ON `nearby_asks` (`about_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `nearby_asks_due_idx` ON `nearby_asks` (`trip_id`,`about_id`,`due_nonce`);--> statement-breakpoint
CREATE UNIQUE INDEX `nearby_asks_nonce_idx` ON `nearby_asks` (`nonce`);--> statement-breakpoint
CREATE TABLE `nearby_recipients` (
	`ask_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`ask_id`, `user_id`),
	FOREIGN KEY (`ask_id`) REFERENCES `nearby_asks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `nearby_recipients_user_created_idx` ON `nearby_recipients` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `nearby_answers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ask_id` integer NOT NULL,
	`user_id` text,
	`responder_first_name` text NOT NULL,
	`saw` text NOT NULL,
	`at` text NOT NULL,
	`lat` real,
	`lon` real,
	`place_words` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`event_id` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`ask_id`) REFERENCES `nearby_asks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`event_id`) REFERENCES `trip_events`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `nearby_answers_ask_user_idx` ON `nearby_answers` (`ask_id`,`user_id`) WHERE `user_id` IS NOT NULL;--> statement-breakpoint
CREATE INDEX `nearby_answers_ask_idx` ON `nearby_answers` (`ask_id`,`created_at`);
