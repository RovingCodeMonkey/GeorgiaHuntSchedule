CREATE TABLE `trip_followers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`friend_id` text,
	`label` text DEFAULT '' NOT NULL,
	`nonce` text NOT NULL,
	`email` text,
	`emails_stopped_at` text,
	`created_at` text NOT NULL,
	`last_opened_at` text,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`friend_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `trip_followers_user_idx` ON `trip_followers` (`trip_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `trip_followers_member_idx` ON `trip_followers` (`user_id`);--> statement-breakpoint
CREATE INDEX `trip_followers_friend_idx` ON `trip_followers` (`friend_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `trip_followers_friend_once_idx` ON `trip_followers` (`trip_id`,`user_id`,`friend_id`) WHERE "trip_followers"."friend_id" IS NOT NULL;--> statement-breakpoint
-- Drizzle Kit leaves ON DELETE out of an added column: written in by hand here and below.
ALTER TABLE `outbox` ADD `follower_id` integer REFERENCES trip_followers(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `outbox_follower_idx` ON `outbox` (`follower_id`);--> statement-breakpoint
ALTER TABLE `trip_events` ADD `from_follower` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `trip_events` ADD `follower_id` integer REFERENCES trip_followers(id) ON DELETE set null;--> statement-breakpoint
CREATE UNIQUE INDEX `trip_events_follower_idx` ON `trip_events` (`follower_id`,`client_id`) WHERE "trip_events"."follower_id" IS NOT NULL;